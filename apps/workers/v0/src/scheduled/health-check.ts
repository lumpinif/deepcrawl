import { resolveBetterAuthApiBaseUrl } from '@deepcrawl/auth/utils/better-auth-url';
import { resolveBrandConfigFromEnv } from '@deepcrawl/runtime';
import app from '@/app';
import { resolveAuthMode } from '@/utils/auth-mode';
import { getErrorDetails } from '@/utils/error-details';
import { logError } from '@/utils/loggers';
import {
  areAlertsEnabled,
  type RecordedFailure,
  readFailure,
} from './failure-records';

// D1 rejects writes at 10 GB, and the limit cannot be raised.
const D1_SIZE_ALERT_BYTES = 9_000_000_000;
const CHECK_PAGE_URL = 'https://example.com';
const REQUEST_TIMEOUT_MS = 10_000;

const ALERTED_KEY = 'health|alerted';
const REMINDER_MS = 24 * 60 * 60 * 1000;

/** When the last email about each current problem was sent, in Unix ms. */
type AlertedAt = Record<string, number>;

interface Problem {
  id: string;
  message: string;
}

/** Each check returns a description of the problem, or null if all is well. */
type Check = () => Promise<string | null>;

/** Read a page through the real API code, without auth, cache or logging. */
async function checkRead(
  env: CloudflareBindings,
  ctx: ExecutionContext,
): Promise<string | null> {
  const response = await app.fetch(
    new Request('https://health-check.internal/read', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: CHECK_PAGE_URL,
        cacheOptions: { enabled: false },
      }),
    }),
    {
      ...env,
      AUTH_MODE: 'none',
      ENABLE_ACTIVITY_LOGS: false,
      ENABLE_API_RATE_LIMIT: false,
    } as unknown as CloudflareBindings,
    ctx,
  );
  if (response.ok) {
    return null;
  }
  const body = (await response.text()).slice(0, 1000);
  return `Reading ${CHECK_PAGE_URL} through the API failed with status ${response.status}: ${body}`;
}

async function checkAuth(env: CloudflareBindings): Promise<string | null> {
  if (resolveAuthMode(env.AUTH_MODE) !== 'better-auth') {
    return null;
  }
  // The binding is missing when the dashboard hosts Better Auth.
  const authWorker = env.AUTH_WORKER as Fetcher | undefined;
  const request = new Request(
    `${resolveBetterAuthApiBaseUrl(env.BETTER_AUTH_URL)}/ok`,
    { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
  );
  const response = await (authWorker
    ? authWorker.fetch(request)
    : fetch(request));
  await response.body?.cancel();
  return response.ok
    ? null
    : `The auth service answered with status ${response.status}, so API keys are probably rejected.`;
}

async function checkD1Size(env: CloudflareBindings): Promise<string | null> {
  const { meta } = await env.DB_V0.prepare('SELECT 1').run();
  return meta.size_after < D1_SIZE_ALERT_BYTES
    ? null
    : `The D1 database is ${(meta.size_after / 1e9).toFixed(2)} GB. At 10 GB it rejects new logs and responses.`;
}

async function checkRecordedFailure(
  env: CloudflareBindings,
  failure: RecordedFailure,
  description: string,
): Promise<string | null> {
  const failedAt = await readFailure(env, failure);
  return failedAt ? `${description} Last failure: ${failedAt}.` : null;
}

async function findProblems(checks: Record<string, Check>): Promise<Problem[]> {
  const results = await Promise.all(
    Object.entries(checks).map(async ([id, check]) => {
      try {
        return { id, message: await check() };
      } catch (error) {
        const { error: message, causes } = getErrorDetails(error);
        return {
          id,
          message: `The "${id}" check failed: ${[message, ...causes].join(' / ')}`,
        };
      }
    }),
  );
  return results.filter((result): result is Problem => result.message !== null);
}

async function sendAlert(
  env: CloudflareBindings,
  problems: Problem[],
): Promise<void> {
  if (!(env.RESEND_API_KEY && env.ALERT_EMAIL_FROM)) {
    throw new Error(
      'ALERT_EMAIL_TO is set, but RESEND_API_KEY or ALERT_EMAIL_FROM is missing',
    );
  }
  const { name } = resolveBrandConfigFromEnv(env);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: env.ALERT_EMAIL_FROM,
      to: env.ALERT_EMAIL_TO,
      subject: `${name} API alert: ${problems.map(({ id }) => id).join(', ')}`,
      text: [
        ...problems.map(({ id, message }) => `${id}\n${message}`),
        'Details are in Workers Logs of the v0 worker. You get a reminder every 24 hours while a problem lasts.',
      ].join('\n\n'),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(
      `Resend answered with status ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  }
  await response.body?.cancel();
}

async function readAlertedAt(env: CloudflareBindings): Promise<AlertedAt> {
  try {
    return (
      (await env.DEEPCRAWL_V0_READ_STORE.get<AlertedAt>(ALERTED_KEY, 'json')) ??
      {}
    );
  } catch (error) {
    // Better one email too many than none.
    logError('[HealthCheck] Could not read the alert state', {
      ...getErrorDetails(error),
    });
    return {};
  }
}

/**
 * Look for problems and email the ones that are new, or that were last
 * reported a day ago. Does nothing while ALERT_EMAIL_TO is empty.
 */
export async function runHealthCheck(
  env: CloudflareBindings,
  ctx: ExecutionContext,
  { hasCleanupFailed }: { hasCleanupFailed: boolean },
): Promise<void> {
  if (!areAlertsEnabled(env)) {
    return;
  }

  const problems = await findProblems({
    api: () => checkRead(env, ctx),
    auth: () => checkAuth(env),
    'd1-size': () => checkD1Size(env),
    'activity-log': () =>
      checkRecordedFailure(
        env,
        'activity-log',
        'Activity logs could not be written.',
      ),
    'response-storage': () =>
      checkRecordedFailure(
        env,
        'response-storage',
        'Responses could not be stored.',
      ),
    cleanup: async () =>
      hasCleanupFailed ? 'The cleanup of old responses failed.' : null,
  });

  for (const problem of problems) {
    logError('[HealthCheck] Problem', problem);
  }

  const now = Date.now();
  const alertedAt = await readAlertedAt(env);
  // Allow for a cron run that starts slightly early.
  const isDue = ({ id }: Problem) =>
    now - (alertedAt[id] ?? 0) > REMINDER_MS - 5 * 60 * 1000;
  const due = problems.filter(isDue);

  if (due.length > 0) {
    try {
      await sendAlert(env, due);
    } catch (error) {
      logError('[HealthCheck] Could not send the alert', {
        ...getErrorDetails(error),
      });
      // Not saved as reported, so the next run tries again.
      throw error;
    }
  }

  // Solved problems are dropped, so they are reported at once if they return.
  if (due.length > 0 || Object.keys(alertedAt).length > problems.length) {
    const next: AlertedAt = Object.fromEntries(
      problems.map((problem) => [
        problem.id,
        isDue(problem) ? now : alertedAt[problem.id],
      ]),
    );
    await env.DEEPCRAWL_V0_READ_STORE.put(ALERTED_KEY, JSON.stringify(next));
  }
}
