import {
  createExecutionContext,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { activityLog, createDBD1, responseRecord } from '@deepcrawl/db-d1';
import { vi } from 'vitest';
import app from '@/app';

export const PAGE_URL = 'https://example.com/article';

export const PAGE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>Test article</title>
    <meta name="description" content="A page for worker tests">
  </head>
  <body>
    <main>
      <h1>Test article</h1>
      <p>This paragraph has more than enough meaningful words for the markdown
      converter to treat the page content as a real article.</p>
      <p><a href="/about">About</a> <a href="https://other.example/">Other</a></p>
    </main>
  </body>
</html>`;

/**
 * Receives everything the worker logs with console.error. Assert on this and
 * not on console.error: workerd's console hides the spy set in setup.ts.
 */
export const consoleError = vi.fn();

type EnvOverrides = Record<string, unknown>;

export function testEnv(overrides: EnvOverrides = {}): CloudflareBindings {
  return { ...env, ...overrides } as unknown as CloudflareBindings;
}

/** Call the worker and wait for its background work (cache, logs). */
export async function callWorker(
  path: string,
  init: RequestInit = {},
  overrides: EnvOverrides = { AUTH_MODE: 'none' },
): Promise<Response> {
  const ctx = createExecutionContext();
  const response = await app.fetch(
    new Request(`https://api.test${path}`, init),
    testEnv(overrides),
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

export function postJson(body: unknown, headers: HeadersInit = {}) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  } satisfies RequestInit;
}

export function htmlResponse(html = PAGE_HTML, init: ResponseInit = {}) {
  return new Response(html, {
    ...init,
    headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers },
  });
}

/** Replace outbound fetch. The handler gets every request the worker sends. */
export function mockFetch(
  handler: (request: Request) => Response | Promise<Response>,
) {
  return vi
    .mocked(globalThis.fetch)
    .mockImplementation(async (input, init) =>
      handler(new Request(input, init)),
    );
}

export const readLogs = () => createDBD1(env.DB_V0).select().from(activityLog);

export const readStoredResponses = () =>
  createDBD1(env.DB_V0).select().from(responseRecord);

/** Make every insert into a table fail, as a full D1 database does. */
export async function failInserts(table: 'activity_log' | 'response_record') {
  await env.DB_V0.prepare(
    `CREATE TRIGGER fail_${table} BEFORE INSERT ON ${table}
     BEGIN SELECT RAISE(ABORT, 'Exceeded maximum DB size'); END`,
  ).run();
}
