import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import worker from '@/index';
import { WEEKLY_CHECK_CRON } from '@/scheduled/weekly-check';
import { readStoredResponses, testEnv } from './helpers';

const NOW = Date.parse('2026-12-07T08:43:00.000Z');
const TO = 'owner@example.com';

async function runCron(
  overrides: Record<string, unknown> = {},
  cron = WEEKLY_CHECK_CRON,
) {
  const send = vi.fn(async (_email: { subject: string; text: string }) => ({
    messageId: '1',
  }));
  await worker.scheduled(
    createScheduledController({ cron, scheduledTime: new Date(NOW) }),
    testEnv({
      ALERT_EMAIL: { send },
      ALERT_EMAIL_FROM: 'noreply@example.com',
      ALERT_EMAIL_TO: TO,
      ...overrides,
    }),
  );
  return send.mock.calls.map(([email]) => email);
}

const addLog = (success: 0 | 1, requestTimestamp: string) =>
  env.DB_V0.prepare(
    `INSERT INTO activity_log (id, path, success, request_timestamp, request_url)
     VALUES (?, 'read-getMarkdown', ?, ?, 'https://example.com')`,
  )
    .bind(crypto.randomUUID(), success, requestTimestamp)
    .run();

/** Local D1 is small, so report another size. */
function d1WithSize(size: number) {
  const statement = {
    bind: () => statement,
    all: async () => ({ results: [{ 1: 1 }], meta: { size_after: size } }),
  };
  return { prepare: () => statement };
}

describe('weekly check', () => {
  it('sends nothing when a request succeeded this week', async () => {
    await addLog(1, '2026-11-30T08:43:00.000Z');
    await addLog(0, '2026-12-07T08:00:00.000Z');

    expect(await runCron()).toEqual([]);
  });

  it('reports a week without successful requests', async () => {
    await addLog(1, '2026-11-30T08:42:59.999Z');
    await addLog(0, '2026-12-07T08:00:00.000Z');

    const emails = await runCron();

    expect(emails).toMatchObject([{ from: 'noreply@example.com', to: TO }]);
    expect(emails[0].text).toContain('or nobody used the API this week');
  });

  it('does not expect logs when activity logs are off', async () => {
    expect(await runCron({ ENABLE_ACTIVITY_LOGS: false })).toEqual([]);
  });

  it('reports D1 from 9 GB', async () => {
    expect(await runCron({ DB_V0: d1WithSize(8_999_999_999) })).toEqual([]);

    const emails = await runCron({ DB_V0: d1WithSize(9_000_000_000) });
    expect(emails).toHaveLength(1);
    expect(emails[0].text).toContain('9.00 GB');
  });

  it('reports a failing query', async () => {
    await env.DB_V0.prepare('DROP TABLE activity_log').run();

    const emails = await runCron();

    expect(emails).toHaveLength(1);
    expect(emails[0].text).toContain('no such table: activity_log');
  });

  it('does nothing while ALERT_EMAIL_TO is empty', async () => {
    expect(await runCron({ ALERT_EMAIL_TO: '' })).toEqual([]);
    expect(await runCron({ ALERT_EMAIL_TO: undefined })).toEqual([]);
  });

  it('leaves the cleanup to the hourly cron', async () => {
    await env.DB_V0.prepare(
      `INSERT INTO response_record (response_hash, path, options_hash, updated_at)
       VALUES ('old', 'read-getMarkdown', 'options', '2020-01-01 00:00:00')`,
    ).run();
    const overrides = { RESPONSE_RETENTION_DAYS: 30 };

    expect(await runCron(overrides)).toHaveLength(1);
    expect(await readStoredResponses()).toHaveLength(1);

    expect(await runCron(overrides, '17 * * * *')).toEqual([]);
    expect(await readStoredResponses()).toHaveLength(0);
  });
});
