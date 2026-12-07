import type { BetterAuthRateLimitStorage } from 'better-auth';
import { logError } from './loggers';

const KEY_PREFIX = 'auth_rate_limit:';
/** Cloudflare KV rejects an expirationTtl below 60 seconds. */
const KV_MIN_TTL_SECONDS = 60;

interface RateLimitEntry {
  count: number;
  /** Unix ms of the last allowed request */
  lastRequest: number;
}

/**
 * Best-effort Better Auth rate limit storage on Cloudflare KV.
 *
 * KV is eventually consistent and has no atomic increment, so concurrent
 * requests can exceed the limit slightly. That is acceptable for rate limiting,
 * but not for sessions or single-use tokens, which is why KV is not used as
 * Better Auth's `secondaryStorage`.
 */
export function createKVRateLimitStorage(
  kv: KVNamespace,
): BetterAuthRateLimitStorage {
  return {
    consume: async (key, rule) => {
      const storageKey = `${KEY_PREFIX}${key}`;
      const windowMs = rule.window * 1000;
      const now = Date.now();

      const entry = await kv.get<RateLimitEntry>(storageKey, 'json');
      const isWithinWindow =
        entry !== null && now - entry.lastRequest < windowMs;

      if (isWithinWindow && entry.count >= rule.max) {
        return {
          allowed: false,
          retryAfter: Math.ceil((entry.lastRequest + windowMs - now) / 1000),
        };
      }

      const next: RateLimitEntry = {
        count: isWithinWindow ? entry.count + 1 : 1,
        lastRequest: now,
      };

      try {
        await kv.put(storageKey, JSON.stringify(next), {
          expirationTtl: Math.max(KV_MIN_TTL_SECONDS, rule.window),
        });
      } catch (error) {
        // KV allows one write per second per key. A rejected write must not
        // fail the auth request itself.
        logError('⚠️ Rate limit write failed:', error);
      }

      return { allowed: true, retryAfter: null };
    },
  };
}
