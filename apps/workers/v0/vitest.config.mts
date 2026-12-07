import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cloudflareTest,
  readD1Migrations,
} from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));
const fromRoot = (path: string) => join(root, path);

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      // Do not point this at wrangler.jsonc. Its D1 and KV bindings are remote
      // and hold production data, and it loads the secrets in .dev.vars.
      main: './src/index.ts',
      miniflare: {
        compatibilityDate: '2026-02-05',
        compatibilityFlags: ['nodejs_compat'],
        d1Databases: ['DB_V0'],
        kvNamespaces: ['DEEPCRAWL_V0_READ_STORE', 'DEEPCRAWL_V0_LINKS_STORE'],
        bindings: {
          AUTH_MODE: 'better-auth',
          API_URL: 'https://api.test',
          BETTER_AUTH_URL: 'https://auth.test',
          NEXT_PUBLIC_APP_URL: 'https://app.test',
          WORKER_NODE_ENV: 'test',
          ENABLE_ACTIVITY_LOGS: true,
          ENABLE_API_RATE_LIMIT: false,
          RESPONSE_RETENTION_DAYS: 0,
          TEST_MIGRATIONS: await readD1Migrations(
            fromRoot('../../../packages/db/db-d1/drizzle'),
          ),
        },
        // Second guard behind the fetch mock in test/setup.ts.
        outboundService: () =>
          new Response('Tests have no network access', { status: 599 }),
      },
    }),
  ],
  resolve: {
    // Same as "paths" in tsconfig.json, which Wrangler applies when bundling.
    alias: [
      { find: /^@\//, replacement: fromRoot('./src/') },
      {
        find: /^@deepcrawl\/(auth|types)\//,
        replacement: fromRoot('../../../packages/$1/src/'),
      },
    ],
  },
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
    restoreMocks: true,
    // workerd reports oRPC's 401 as unhandled just before oRPC turns it into
    // the response. The auth tests assert on that response.
    onUnhandledError: (error: object) =>
      !('code' in error && error.code === 'UNAUTHORIZED'),
    deps: {
      optimizer: {
        // Pre-bundle: workerd cannot resolve the extensionless imports of
        // css-what, which these packages depend on.
        ssr: { enabled: true, include: ['cheerio', 'node-html-markdown'] },
      },
    },
  },
}));
