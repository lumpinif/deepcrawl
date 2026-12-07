import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'jsonc-parser';
import { patchV0WranglerConfigForDeployment } from '../steps/patch-v0-wrangler.js';

async function createProjectFixture(): Promise<string> {
  const projectDir = await mkdtemp(join(tmpdir(), 'patch-v0-wrangler-'));
  const targetPath = join(
    projectDir,
    'apps',
    'workers',
    'v0',
    'wrangler.jsonc',
  );
  const sourcePath = new URL(
    '../../../../apps/workers/v0/wrangler.jsonc',
    import.meta.url,
  );

  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, await readFile(sourcePath, 'utf8'), 'utf8');

  return projectDir;
}

test('patchV0WranglerConfigForDeployment rebuilds production vars from allowlist', async () => {
  const projectDir = await createProjectFixture();

  await patchV0WranglerConfigForDeployment({
    projectDir,
    projectName: 'my-deepcrawl',
    authMode: 'jwt',
    enableActivityLogs: true,
    jwtIssuer: 'issuer-1',
    jwtAudience: 'audience-1',
  });

  const next = await readFile(
    join(projectDir, 'apps', 'workers', 'v0', 'wrangler.jsonc'),
    'utf8',
  );
  const data = parse(next) as {
    triggers?: { crons?: string[] };
    vars?: Record<string, string | boolean | number>;
    env?: {
      production?: {
        vars?: Record<string, string | boolean | number>;
      };
    };
  };

  // The retention cleanup cron must survive patching.
  assert.equal(data.triggers?.crons?.length, 1);
  assert.deepEqual(data.env?.production?.vars, {
    AUTH_MODE: 'jwt',
    ENABLE_ACTIVITY_LOGS: true,
    RESPONSE_RETENTION_DAYS: 0,
    WORKER_NODE_ENV: 'production',
    JWT_ISSUER: 'issuer-1',
    JWT_AUDIENCE: 'audience-1',
    ENABLE_API_RATE_LIMIT: false,
  });
  assert.deepEqual(data.vars, {
    AUTH_MODE: 'jwt',
    ENABLE_ACTIVITY_LOGS: true,
    RESPONSE_RETENTION_DAYS: 0,
    API_URL: 'http://localhost:8080',
    WORKER_NODE_ENV: 'development',
    JWT_ISSUER: 'issuer-1',
    JWT_AUDIENCE: 'audience-1',
    ENABLE_API_RATE_LIMIT: false,
  });
  assert.notDeepEqual(data.vars, data.env?.production?.vars);
});

test('patchV0WranglerConfigForDeployment keeps optional jwt vars discoverable when auth is none', async () => {
  const projectDir = await createProjectFixture();

  await patchV0WranglerConfigForDeployment({
    projectDir,
    projectName: 'my-deepcrawl',
    authMode: 'none',
    enableActivityLogs: false,
  });

  const next = await readFile(
    join(projectDir, 'apps', 'workers', 'v0', 'wrangler.jsonc'),
    'utf8',
  );
  const data = parse(next) as {
    vars?: Record<string, string | boolean | number>;
    env?: {
      production?: {
        vars?: Record<string, string | boolean | number>;
      };
    };
  };

  assert.deepEqual(data.env?.production?.vars, {
    AUTH_MODE: 'none',
    ENABLE_ACTIVITY_LOGS: false,
    RESPONSE_RETENTION_DAYS: 0,
    WORKER_NODE_ENV: 'production',
    JWT_ISSUER: '',
    JWT_AUDIENCE: '',
    ENABLE_API_RATE_LIMIT: false,
  });
  assert.deepEqual(data.vars, {
    AUTH_MODE: 'none',
    ENABLE_ACTIVITY_LOGS: false,
    RESPONSE_RETENTION_DAYS: 0,
    API_URL: 'http://localhost:8080',
    WORKER_NODE_ENV: 'development',
    JWT_ISSUER: '',
    JWT_AUDIENCE: '',
    ENABLE_API_RATE_LIMIT: false,
  });
  assert.notDeepEqual(data.vars, data.env?.production?.vars);
});
