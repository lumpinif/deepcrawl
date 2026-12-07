import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { type ParseError, parse } from 'jsonc-parser';

test('prepareTemplateOutput removes only the internal create-deepcrawl package', async () => {
  const scriptUrl = new URL(
    '../../scripts/prepare-template-output.mjs',
    import.meta.url,
  );
  const { prepareTemplateOutput } = (await import(scriptUrl.href)) as {
    prepareTemplateOutput: (targetDir?: string) => Promise<void>;
  };
  const projectDir = await mkdtemp(join(tmpdir(), 'prepare-template-output-'));
  const internalCliDir = join(projectDir, 'packages', 'create-deepcrawl');
  const keepDir = join(projectDir, 'packages', 'ui');
  const keepFile = join(keepDir, 'index.ts');

  await mkdir(internalCliDir, { recursive: true });
  await mkdir(keepDir, { recursive: true });
  await writeFile(join(internalCliDir, 'README.md'), '# internal\n', 'utf8');
  await writeFile(keepFile, 'export {};\n', 'utf8');

  await prepareTemplateOutput(projectDir);

  assert.equal(existsSync(internalCliDir), false);
  assert.equal(existsSync(keepDir), true);
  assert.equal(existsSync(keepFile), true);
});

test('prepareTemplateOutput strips the weekly check, which needs Email Routing', async () => {
  const { prepareTemplateOutput } = (await import(
    new URL('../../scripts/prepare-template-output.mjs', import.meta.url).href
  )) as { prepareTemplateOutput: (targetDir?: string) => Promise<void> };
  const projectDir = await mkdtemp(join(tmpdir(), 'prepare-template-output-'));
  const workerDir = join(projectDir, 'apps', 'workers', 'v0');
  const source = await readFile(
    new URL('../../../../apps/workers/v0/wrangler.jsonc', import.meta.url),
    'utf8',
  );
  assert.match(source, /"send_email"/);
  // The worker compares the cron string, so it must be the configured one.
  const weeklyCheck = await readFile(
    new URL(
      '../../../../apps/workers/v0/src/scheduled/weekly-check.ts',
      import.meta.url,
    ),
    'utf8',
  );
  const cron = weeklyCheck.match(/WEEKLY_CHECK_CRON = '(.+)'/)?.[1];
  assert.deepEqual(parse(source).env.production.triggers.crons, [
    ...parse(source).triggers.crons,
    cron,
  ]);
  await mkdir(workerDir, { recursive: true });
  await writeFile(join(workerDir, 'wrangler.jsonc'), source, 'utf8');

  await prepareTemplateOutput(projectDir);

  const errors: ParseError[] = [];
  const config = parse(
    await readFile(join(workerDir, 'wrangler.jsonc'), 'utf8'),
    errors,
    { allowTrailingComma: false },
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(config.triggers, { crons: ['17 * * * *'] });
  assert.equal(config.env.production.triggers, undefined);
  assert.equal(config.env.production.send_email, undefined);
  assert.equal(config.env.production.d1_databases.length, 1);
});
