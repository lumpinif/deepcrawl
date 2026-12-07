import { getErrorDetails } from '@/utils/error-details';
import { logError } from '@/utils/loggers';

export type RecordedFailure = 'activity-log' | 'response-storage';

// Longer than the hour between two health checks, so none is missed.
const RECORD_TTL_SECONDS = 2 * 60 * 60;

const getKey = (failure: RecordedFailure) => `health|failure|${failure}`;

/** Alerts are off until a recipient is set. */
export const areAlertsEnabled = (env: CloudflareBindings) =>
  Boolean(env.ALERT_EMAIL_TO?.trim());

/**
 * Remember a failure for the next health check. Kept in KV because D1 is what
 * usually failed. Never throws.
 */
export async function recordFailure(
  env: CloudflareBindings,
  failure: RecordedFailure,
): Promise<void> {
  if (!areAlertsEnabled(env)) {
    return;
  }
  try {
    await env.DEEPCRAWL_V0_READ_STORE.put(
      getKey(failure),
      new Date().toISOString(),
      { expirationTtl: RECORD_TTL_SECONDS },
    );
  } catch (error) {
    // KV allows one write per second to a key. During an outage another
    // request has then just recorded the same failure.
    logError('[HealthCheck] Could not record a failure', {
      failure,
      ...getErrorDetails(error),
    });
  }
}

/** When the failure last happened, or null if it did not happen recently. */
export const readFailure = (
  env: CloudflareBindings,
  failure: RecordedFailure,
): Promise<string | null> => env.DEEPCRAWL_V0_READ_STORE.get(getKey(failure));
