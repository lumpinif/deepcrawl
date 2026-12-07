#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** Lines from "// template:strip-start" to "// template:strip-end". */
const STRIP_BLOCK =
  /^[ \t]*\/\/ template:strip-start[\s\S]*?\/\/ template:strip-end[^\n]*\n/gm;

export async function prepareTemplateOutput(targetDir = process.cwd()) {
  const projectDir = resolve(targetDir);
  const wranglerPath = resolve(projectDir, 'apps/workers/v0/wrangler.jsonc');
  if (existsSync(wranglerPath)) {
    const source = await readFile(wranglerPath, 'utf8');
    await writeFile(wranglerPath, source.replace(STRIP_BLOCK, ''), 'utf8');
  }

  const internalCliDir = resolve(projectDir, 'packages', 'create-deepcrawl');

  if (!existsSync(internalCliDir)) {
    return;
  }

  await rm(internalCliDir, {
    force: true,
    recursive: true,
  });
}

const [, , targetDir] = process.argv;

prepareTemplateOutput(targetDir).catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`prepare-template-output failed: ${message}\n`);
  process.exit(1);
});
