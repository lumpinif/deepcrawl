import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import {
  cleanUpResponseRecords,
  resolveRetentionDays,
} from '@/scheduled/response-retention';
import {
  consoleError,
  readLogs,
  readStoredResponses,
  testEnv,
} from './helpers';

const NOW = Date.parse('2026-12-07T12:17:00.000Z');

const cleanUp = (days: number | string) =>
  cleanUpResponseRecords(testEnv({ RESPONSE_RETENTION_DAYS: days }), NOW);

async function addResponse(hash: string, updatedAt: string) {
  await env.DB_V0.batch([
    env.DB_V0.prepare(
      `INSERT INTO response_record
         (response_hash, path, options_hash, response_content, updated_at)
       VALUES (?, 'read-getMarkdown', 'options', '"content"', ?)`,
    ).bind(hash, updatedAt),
    env.DB_V0.prepare(
      `INSERT INTO activity_log
         (id, path, success, request_timestamp, request_url, response_hash)
       VALUES (?, 'read-getMarkdown', 1, ?, 'https://example.com', ?)`,
    ).bind(`log-${hash}`, updatedAt, hash),
  ]);
}

const storedHashes = async () =>
  (await readStoredResponses()).map((row) => row.responseHash).sort();

describe('resolveRetentionDays', () => {
  it.each([
    [30, 30],
    ['30', 30],
    [' 7 ', 7],
    [0, null],
    ['0', null],
    ['', null],
    [undefined, null],
    [-1, null],
    [1.5, null],
    ['30d', null],
    ['1e3', null],
  ])('%j gives %j', (value, expected) => {
    expect(resolveRetentionDays(value)).toBe(expected);
  });
});

describe('cleanUpResponseRecords', () => {
  it('deletes expired responses and keeps their activity logs', async () => {
    // D1's datetime('now') and toISOString() formats both occur in production.
    await addResponse('old-sqlite', '2026-11-06 23:59:59');
    await addResponse('old-iso', '2026-11-06T23:59:59.000Z');
    await addResponse('kept-sqlite', '2026-11-07 00:00:00');
    await addResponse('kept-iso', '2026-11-07T00:00:00.000Z');

    await cleanUp(30);

    expect(await storedHashes()).toEqual(['kept-iso', 'kept-sqlite']);
    const hashById = Object.fromEntries(
      (await readLogs()).map((log) => [log.id, log.responseHash]),
    );
    expect(hashById).toEqual({
      'log-old-sqlite': null,
      'log-old-iso': null,
      'log-kept-sqlite': 'kept-sqlite',
      'log-kept-iso': 'kept-iso',
    });
  });

  it.each([0, 'thirty'])('deletes nothing when set to %j', async (days) => {
    await addResponse('old', '2020-01-01 00:00:00');

    await cleanUp(days);

    expect(await storedHashes()).toEqual(['old']);
  });

  it('deletes at most 5,000 responses per run, then continues', async () => {
    await env.DB_V0.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5010)
       INSERT INTO response_record (response_hash, path, options_hash, updated_at)
       SELECT 'hash-' || i, 'read-getMarkdown', 'options', '2020-01-01 00:00:00' FROM n`,
    ).run();

    await cleanUp(30);
    expect(await readStoredResponses()).toHaveLength(10);

    await cleanUp(30);
    expect(await readStoredResponses()).toHaveLength(0);
  });

  it('skips the run when the foreign key index is missing', async () => {
    await addResponse('old', '2020-01-01 00:00:00');
    await env.DB_V0.prepare('DROP INDEX idx_activity_response_hash').run();

    await cleanUp(30);

    expect(await storedHashes()).toEqual(['old']);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('idx_activity_response_hash is missing'),
    );
  });

  it('fails the cron run when D1 fails', async () => {
    await addResponse('old', '2020-01-01 00:00:00');
    await env.DB_V0.prepare(
      `CREATE TRIGGER fail_delete BEFORE DELETE ON response_record
       BEGIN SELECT RAISE(ABORT, 'storage timeout'); END`,
    ).run();

    await expect(cleanUp(30)).rejects.toThrow();

    expect(consoleError).toHaveBeenCalledWith(
      '[ResponseRetention] Failed',
      expect.objectContaining({ deleted: 0 }),
    );
  });
});
