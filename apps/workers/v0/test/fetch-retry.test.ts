import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrapeService } from '@/services/scrape/scrape.service';
import {
  callWorker,
  htmlResponse,
  mockFetch,
  PAGE_URL,
  postJson,
  readLogs,
} from './helpers';

const fail = (status: number, headers?: HeadersInit) =>
  htmlResponse('failed', { status, headers });

/** The error workerd throws when a connection is refused or lost. */
const networkError = () =>
  Object.assign(new Error('Network connection lost.'), { retryable: true });

/** Answer with each step in turn, and keep repeating the last one. */
function mockSteps(...steps: (() => Response)[]) {
  const sentAt: number[] = [];
  mockFetch(() => {
    const step = steps[Math.min(sentAt.length, steps.length - 1)];
    sentAt.push(Date.now());
    return step();
  });
  return sentAt;
}

/** Scrape with fake time. Returns the outcome and how long it took. */
async function scrape(signal?: AbortSignal) {
  const startedAt = Date.now();
  const result = new ScrapeService()
    .scrape({ url: PAGE_URL, fetchOptions: { signal } })
    .then(
      (data) => ({ title: data.title, error: null }),
      (error: Error) => ({ title: null, error: error.message }),
    )
    .then((outcome) => ({ ...outcome, tookMs: Date.now() - startedAt }));
  await vi.runAllTimersAsync();
  return result;
}

describe('page fetch retries', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([429, 502, 503, 504])('retries status %i', async (status) => {
    const sentAt = mockSteps(() => fail(status), htmlResponse);

    expect(await scrape()).toMatchObject({ title: 'Test article' });
    expect(sentAt).toHaveLength(2);
  });

  it('retries a lost connection', async () => {
    const sentAt = mockSteps(() => {
      throw networkError();
    }, htmlResponse);

    expect(await scrape()).toMatchObject({ title: 'Test article' });
    expect(sentAt).toHaveLength(2);
  });

  it.each([
    400, 401, 403, 404, 410, 500, 530,
  ])('does not retry status %i', async (status) => {
    const sentAt = mockSteps(() => fail(status));

    expect((await scrape()).error).toContain(`HTTP status ${status}`);
    expect(sentAt).toHaveLength(1);
  });

  it('does not retry permanent fetch errors', async () => {
    const sentAt = mockSteps(() => {
      throw new TypeError('Too many redirects.');
    });

    expect((await scrape()).error).toContain('Too many redirects');
    expect(sentAt).toHaveLength(1);
  });

  it('gives up after three attempts with growing delays', async () => {
    const sentAt = mockSteps(() => fail(503));

    const { error, tookMs } = await scrape();

    expect(error).toContain('HTTP status 503');
    expect(sentAt).toHaveLength(3);
    expect(sentAt[1] - sentAt[0]).toBeGreaterThanOrEqual(300);
    expect(sentAt[2] - sentAt[1]).toBeGreaterThanOrEqual(900);
    expect(tookMs).toBeLessThan(1500);
  });

  it('waits as long as Retry-After asks, in seconds or as a date', async () => {
    const now = Math.ceil(Date.now() / 1000) * 1000;
    vi.setSystemTime(now);
    const sentAt = mockSteps(
      () => fail(429, { 'retry-after': '2' }),
      () =>
        fail(503, { 'retry-after': new Date(Date.now() + 3000).toUTCString() }),
      htmlResponse,
    );

    expect(await scrape()).toMatchObject({ title: 'Test article' });
    expect(sentAt[1] - sentAt[0]).toBe(2000);
    expect(sentAt[2] - sentAt[1]).toBeGreaterThan(1990);
  });

  it('fails at once when Retry-After is above the cap', async () => {
    const sentAt = mockSteps(() => fail(429, { 'retry-after': '60' }));

    const { error, tookMs } = await scrape();

    expect(error).toContain('HTTP status 429');
    expect(sentAt).toHaveLength(1);
    expect(tookMs).toBe(0);
  });

  it('keeps all attempts within the 15 second timeout', async () => {
    // Each attempt is slow: 8 s + 8 s would exceed the limit.
    let attempts = 0;
    vi.mocked(globalThis.fetch).mockImplementation(
      (_input, init) =>
        new Promise((resolve, reject) => {
          attempts++;
          const id = setTimeout(() => resolve(fail(503)), 8000);
          init?.signal?.addEventListener('abort', () => {
            clearTimeout(id);
            // workerd turns the abort reason into a plain Error.
            reject(new Error(String(init.signal?.reason)));
          });
        }),
    );

    const { error, tookMs } = await scrape();

    expect(error).toContain('Request timeout');
    expect(attempts).toBe(2);
    expect(tookMs).toBe(15_000);
  });

  it('stops waiting when the caller cancels', async () => {
    const controller = new AbortController();
    const sentAt = mockSteps(() => fail(503, { 'retry-after': '3' }));
    setTimeout(() => controller.abort(), 1000);

    const { error, tookMs } = await scrape(controller.signal);

    expect(error).toContain('cancelled by user');
    expect(sentAt).toHaveLength(1);
    expect(tookMs).toBe(1000);
  });
});

it('a retried request looks like any other to the caller and the log', async () => {
  const sentAt = mockSteps(() => fail(503), htmlResponse);

  const response = await callWorker('/read', postJson({ url: PAGE_URL }));

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ success: true, cached: false });
  expect(sentAt).toHaveLength(2);
  expect(await readLogs()).toMatchObject([{ success: true }]);
});
