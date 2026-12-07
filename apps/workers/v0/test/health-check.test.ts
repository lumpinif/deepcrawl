import {
  createExecutionContext,
  createScheduledController,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '@/index';
import {
  callWorker,
  consoleError,
  failInserts,
  htmlResponse,
  mockFetch,
  PAGE_URL,
  readLogs,
  readStoredResponses,
  testEnv,
} from './helpers';

const HOUR_MS = 60 * 60 * 1000;

const ALERTS = {
  ALERT_EMAIL_TO: 'owner@example.com',
  ALERT_EMAIL_FROM: 'alerts@example.com',
  RESEND_API_KEY: 'test-key',
};

interface Email {
  from: string;
  to: string;
  subject: string;
  text: string;
}

/** Outbound requests of a healthy system. Tests break one part at a time. */
function mockServices(broken: Partial<Record<string, () => Response>> = {}) {
  const emails: Email[] = [];
  const hosts: string[] = [];
  mockFetch(async (request) => {
    const { host } = new URL(request.url);
    hosts.push(host);
    if (broken[host]) {
      return broken[host]();
    }
    if (host === 'api.resend.com') {
      expect(request.headers.get('authorization')).toBe('Bearer test-key');
      emails.push(await request.json<Email>());
      return Response.json({ id: 'email_1' });
    }
    return host === 'auth.test' ? Response.json({ ok: true }) : htmlResponse();
  });
  return { emails, hosts };
}

async function runCron(overrides: Record<string, unknown> = ALERTS) {
  const ctx = createExecutionContext();
  await worker.scheduled(createScheduledController(), testEnv(overrides), ctx);
  await waitOnExecutionContext(ctx);
}

/** Local D1 is small, so report another size. */
const d1WithSize = (size: number) => ({
  prepare: () => ({ run: async () => ({ meta: { size_after: size } }) }),
});

const subjects = (emails: Email[]) =>
  emails.map(({ subject }) => subject.replace(/^.* API alert: /, ''));

describe('health check', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does nothing and stores nothing while alerts are not configured', async () => {
    const { hosts } = mockServices();
    await failInserts('activity_log');

    await callWorker(`/read?url=${PAGE_URL}`);
    hosts.length = 0;
    await runCron({});

    expect(hosts).toEqual([]);
    const { keys } = await env.DEEPCRAWL_V0_READ_STORE.list({
      prefix: 'health|',
    });
    expect(keys).toEqual([]);
  });

  it('sends nothing when all is well, and leaves no logs behind', async () => {
    const { emails, hosts } = mockServices();

    await runCron();

    expect(emails).toEqual([]);
    expect(hosts.sort()).toEqual(['auth.test', 'example.com']);
    expect(await readLogs()).toEqual([]);
    expect(await readStoredResponses()).toEqual([]);
  });

  it('reports a failing API', async () => {
    const { emails } = mockServices({
      'example.com': () => htmlResponse('', { status: 403 }),
    });

    await runCron();

    expect(emails).toMatchObject([
      { from: 'alerts@example.com', to: 'owner@example.com' },
    ]);
    expect(subjects(emails)).toEqual(['api']);
    expect(emails[0].text).toContain('HTTP status 403');
  });

  it('reports a failing auth service, over the binding when there is one', async () => {
    const { emails, hosts } = mockServices();
    const AUTH_WORKER = {
      fetch: vi.fn(async () => new Response(null, { status: 500 })),
    };

    await runCron({ ...ALERTS, AUTH_WORKER });

    expect(AUTH_WORKER.fetch).toHaveBeenCalledTimes(1);
    expect(hosts).not.toContain('auth.test');
    expect(subjects(emails)).toEqual(['auth']);
  });

  it.each([
    ['activity_log', 'activity-log'],
    ['response_record', 'response-storage'],
  ] as const)('reports failed writes to %s', async (table, problem) => {
    const { emails } = mockServices();
    await failInserts(table);

    await callWorker(
      `/read?url=${PAGE_URL}`,
      {},
      { ...ALERTS, AUTH_MODE: 'none' },
    );
    await runCron();

    expect(subjects(emails)).toEqual([problem]);
  });

  it('reports a failed cleanup and still fails the cron run', async () => {
    const { emails } = mockServices();
    await env.DB_V0.batch([
      env.DB_V0.prepare(
        `INSERT INTO response_record (response_hash, path, options_hash, updated_at)
         VALUES ('old', 'read-getMarkdown', 'options', '2020-01-01 00:00:00')`,
      ),
      env.DB_V0.prepare(
        `CREATE TRIGGER fail_delete BEFORE DELETE ON response_record
         BEGIN SELECT RAISE(ABORT, 'storage timeout'); END`,
      ),
    ]);

    await expect(
      runCron({ ...ALERTS, RESPONSE_RETENTION_DAYS: 30 }),
    ).rejects.toThrow();

    expect(subjects(emails)).toEqual(['cleanup']);
  });

  it.each([
    [8_999_999_999, []],
    [9_000_000_000, ['d1-size']],
  ])('with a D1 size of %i bytes it reports %j', async (size, expected) => {
    const { emails } = mockServices();

    await runCron({ ...ALERTS, DB_V0: d1WithSize(size) });

    expect(subjects(emails)).toEqual(expected);
  });

  it('reports D1 when it does not answer', async () => {
    const { emails } = mockServices();
    const DB_V0 = {
      prepare: () => ({
        run: () => Promise.reject(new Error('D1 DB is overloaded')),
      }),
    };

    await runCron({ ...ALERTS, DB_V0 });

    expect(subjects(emails)).toEqual(['d1-size']);
    expect(emails[0].text).toContain('D1 DB is overloaded');
  });

  it('reports a lasting problem once a day, and a returning one at once', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    const broken = { ...ALERTS, DB_V0: d1WithSize(9.5e9) };
    const { emails } = mockServices();
    const runAt = async (hours: number, overrides: Record<string, unknown>) => {
      vi.setSystemTime(start + hours * HOUR_MS);
      await runCron(overrides);
      return emails.length;
    };

    expect(await runAt(0, broken)).toBe(1);
    expect(await runAt(1, broken)).toBe(1);
    expect(await runAt(23, broken)).toBe(1);
    expect(await runAt(24, broken)).toBe(2);
    expect(await runAt(25, ALERTS)).toBe(2);
    expect(await runAt(26, broken)).toBe(3);
  });

  it('reports only the new problem while another one lasts', async () => {
    const { emails } = mockServices();
    const DB_V0 = d1WithSize(9.5e9);
    const AUTH_WORKER = {
      fetch: async () => new Response(null, { status: 500 }),
    };

    await runCron({ ...ALERTS, DB_V0 });
    await runCron({ ...ALERTS, DB_V0, AUTH_WORKER });

    expect(subjects(emails)).toEqual(['d1-size', 'auth']);
  });

  it('fails the cron run and tries again when the email is not accepted', async () => {
    const DB_V0 = d1WithSize(9.5e9);
    mockServices({
      'api.resend.com': () => new Response('bad key', { status: 401 }),
    });
    await expect(runCron({ ...ALERTS, DB_V0 })).rejects.toThrow('status 401');
    expect(consoleError).toHaveBeenCalledWith(
      '[HealthCheck] Could not send the alert',
      expect.anything(),
    );

    const { emails } = mockServices();
    await runCron({ ...ALERTS, DB_V0 });
    expect(subjects(emails)).toEqual(['d1-size']);
  });
});
