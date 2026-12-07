const MAX_ATTEMPTS = 3;

const BASE_DELAY_MS = 300;
const MAX_RETRY_AFTER_MS = 3000;
const TRANSIENT_STATUSES = new Set([429, 502, 503, 504]);

/** workerd sets `retryable` on lost connections, not on bad URLs or redirects. */
function isNetworkError(error: unknown): boolean {
  return (
    error instanceof Error && 'retryable' in error && error.retryable === true
  );
}

/** Parse a Retry-After header: seconds or an HTTP date. */
function parseRetryAfterMs(value: string | null): number | null {
  if (!value?.trim()) {
    return null;
  }
  if (/^\s*\d+\s*$/.test(value)) {
    return Number(value) * 1000;
  }
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

/** 300 ms, then 900 ms, plus up to 100 ms so that clients do not align. */
function getBackoffMs(attempt: number): number {
  return BASE_DELAY_MS * 3 ** (attempt - 1) + Math.random() * 100;
}

/**
 * How long to wait before retrying a response, or null if it must not be
 * retried: the status is not transient, or the site asks for a longer wait than
 * a caller should sit through.
 */
function getResponseRetryDelayMs(
  response: Response,
  attempt: number,
): number | null {
  if (!TRANSIENT_STATUSES.has(response.status)) {
    return null;
  }
  const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
  if (retryAfterMs === null) {
    return getBackoffMs(attempt);
  }
  return retryAfterMs > MAX_RETRY_AFTER_MS
    ? null
    : Math.max(retryAfterMs, getBackoffMs(attempt));
}

/** Wait, or reject with the abort reason as soon as the signal aborts. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timeoutId);
      reject(signal.reason);
    };
    const timeoutId = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Run a GET or HEAD request, and repeat it after transient failures: a lost
 * connection, 429, 502, 503 or 504. Gives up early, with the last response or
 * error, when the next attempt could not start before `deadline`.
 *
 * @param send - Sends the request. Must use `signal` itself.
 */
export async function fetchWithRetry(
  send: () => Promise<Response>,
  { deadline, signal }: { deadline: number; signal: AbortSignal },
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const canRetry = (delayMs: number | null): delayMs is number =>
      delayMs !== null &&
      attempt < MAX_ATTEMPTS &&
      Date.now() + delayMs < deadline;

    let delayMs: number | null;
    try {
      const response = await send();
      delayMs = getResponseRetryDelayMs(response, attempt);
      if (!canRetry(delayMs)) {
        return response;
      }
      // Free the connection. The body of a failed attempt is never used.
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      delayMs =
        isNetworkError(error) && !signal.aborted ? getBackoffMs(attempt) : null;
      if (!canRetry(delayMs)) {
        throw error;
      }
    }

    await sleep(delayMs, signal);
  }
}
