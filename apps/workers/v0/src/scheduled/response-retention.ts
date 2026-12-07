import { createDBD1, inArray, lt, responseRecord, sql } from '@deepcrawl/db-d1';
import { getErrorDetails } from '@/utils/error-details';
import { logError } from '@/utils/loggers';

const DAY_MS = 24 * 60 * 60 * 1000;

// One run deletes at most BATCH_SIZE * MAX_BATCHES_PER_RUN rows. The number of
// batches also stays below the 50 D1 queries per invocation of the Free plan.
const BATCH_SIZE = 200;
const MAX_BATCHES_PER_RUN = 25;

// Deleting a response sets activity_log.response_hash to null through the
// foreign key. Without this index every deleted row scans all of activity_log.
const REQUIRED_INDEX = 'idx_activity_response_hash';

/**
 * Parse RESPONSE_RETENTION_DAYS. Returns null (cleanup off) unless the value is
 * a whole number of at least 1, so a typo can never delete data.
 */
export function resolveRetentionDays(
  value: string | number | undefined,
): number | null {
  const raw = String(value ?? '').trim();
  if (raw === '' || raw === '0') {
    return null;
  }
  if (!/^[1-9]\d{0,4}$/.test(raw)) {
    logError('[ResponseRetention] Invalid RESPONSE_RETENTION_DAYS, skipped', {
      value: raw,
    });
    return null;
  }
  return Number(raw);
}

/**
 * Delete stored responses that no request has produced for the retention
 * period. Activity log rows are kept.
 */
export async function cleanUpResponseRecords(
  env: CloudflareBindings,
  now: number,
): Promise<void> {
  const retentionDays = resolveRetentionDays(env.RESPONSE_RETENTION_DAYS);
  if (retentionDays === null) {
    return;
  }

  // updated_at holds both "YYYY-MM-DD HH:MM:SS" and ISO strings. A date-only
  // cutoff compares correctly with both.
  const cutoff = new Date(now - retentionDays * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const db = createDBD1(env.DB_V0);
  let deleted = 0;

  try {
    const indexes = await db.all(
      sql`SELECT name FROM sqlite_master WHERE type = 'index' AND name = ${REQUIRED_INDEX}`,
    );
    if (indexes.length === 0) {
      logError(
        `[ResponseRetention] Skipped: index ${REQUIRED_INDEX} is missing, apply the D1 migrations first`,
      );
      return;
    }

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      const expired = db
        .select({ responseHash: responseRecord.responseHash })
        .from(responseRecord)
        .where(lt(responseRecord.updatedAt, cutoff))
        .orderBy(responseRecord.updatedAt)
        .limit(BATCH_SIZE);

      // RETURNING gives the exact count: meta.changes may include other writes.
      const rows = await db
        .delete(responseRecord)
        .where(inArray(responseRecord.responseHash, expired))
        .returning({ responseHash: responseRecord.responseHash });

      deleted += rows.length;
      if (rows.length < BATCH_SIZE) {
        break;
      }
    }

    console.info('[ResponseRetention] Finished', {
      retentionDays,
      cutoff,
      deleted,
    });
  } catch (error) {
    logError('[ResponseRetention] Failed', {
      retentionDays,
      cutoff,
      deleted,
      ...getErrorDetails(error),
    });
    // Rethrow so the cron run is recorded as failed. The next run continues.
    throw error;
  }
}
