import { applyD1Migrations, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, vi } from 'vitest';
import { consoleError } from './helpers';

beforeEach(async () => {
  // Every test starts with empty KV namespaces and a freshly migrated D1.
  await reset();
  await applyD1Migrations(env.DB_V0, env.TEST_MIGRATIONS);

  // Tests that expect outbound requests replace this with mockFetch().
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    throw new Error(`Unexpected fetch: ${new Request(input).url}`);
  });

  consoleError.mockClear();
  vi.spyOn(console, 'error').mockImplementation(consoleError);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
