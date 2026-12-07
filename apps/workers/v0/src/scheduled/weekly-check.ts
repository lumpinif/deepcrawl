import { getErrorDetails } from '@/utils/error-details';

/** Must match the weekly cron in wrangler.jsonc exactly. */
export const WEEKLY_CHECK_CRON = '43 8 * * MON';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// D1 rejects writes at 10 GB, and the limit cannot be raised.
const D1_SIZE_ALERT_BYTES = 9_000_000_000;

// Newest rows first, so this stops after a few rows while the API is in use.
// It only scans the whole table when there is something to report.
const RECENT_SUCCESS_SQL = `SELECT 1 FROM activity_log
  WHERE success = 1 AND request_timestamp >= ?
  ORDER BY rowid DESC LIMIT 1`;

/** Optional, because self-hosted projects may not have the email binding. */
interface AlertEnv {
  ALERT_EMAIL?: SendEmail;
  ALERT_EMAIL_FROM?: string;
  ALERT_EMAIL_TO?: string;
}

async function findProblems(
  env: CloudflareBindings,
  now: number,
): Promise<string[]> {
  // Same rule as in post-processing: on unless it is set to something else.
  const hasLogs = /^\s*(1|true|yes|y|on)?\s*$/i.test(
    String(env.ENABLE_ACTIVITY_LOGS ?? ''),
  );
  const since = new Date(now - WEEK_MS).toISOString();
  const problems: string[] = [];

  try {
    const { results, meta } = await (hasLogs
      ? env.DB_V0.prepare(RECENT_SUCCESS_SQL).bind(since)
      : env.DB_V0.prepare('SELECT 1')
    ).all();

    if (results.length === 0) {
      problems.push(
        `No successful request was logged since ${since}. Either something is broken (the API, auth or logging), or nobody used the API this week.`,
      );
    }
    if (meta.size_after >= D1_SIZE_ALERT_BYTES) {
      problems.push(
        `The D1 database is ${(meta.size_after / 1e9).toFixed(2)} GB. At 10 GB it rejects new logs and responses.`,
      );
    }
  } catch (error) {
    const { error: message, causes } = getErrorDetails(error);
    problems.push(
      `The D1 database could not be queried: ${[message, ...causes].join(' / ')}`,
    );
  }
  return problems;
}

/**
 * Email the owner if the API had no successful request for a week or D1 is
 * almost full. Does nothing while the secret ALERT_EMAIL_TO is empty.
 */
export async function runWeeklyCheck(
  env: CloudflareBindings,
  now: number,
): Promise<void> {
  const { ALERT_EMAIL, ALERT_EMAIL_FROM, ALERT_EMAIL_TO }: AlertEnv = env;
  if (!ALERT_EMAIL_TO) {
    return;
  }
  // Throwing records this cron run as failed. The cleanup is a separate run.
  if (!(ALERT_EMAIL && ALERT_EMAIL_FROM)) {
    throw new Error(
      'ALERT_EMAIL_TO is set, but the ALERT_EMAIL binding or ALERT_EMAIL_FROM is missing',
    );
  }
  const problems = await findProblems(env, now);
  if (problems.length > 0) {
    await ALERT_EMAIL.send({
      from: ALERT_EMAIL_FROM,
      to: ALERT_EMAIL_TO,
      subject: 'Deepcrawl API: weekly check found a problem',
      text: problems.join('\n\n'),
    });
  }
}
