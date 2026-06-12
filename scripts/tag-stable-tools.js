#!/usr/bin/env node
/**
 * tag-stable-tools.js
 *
 * Reads tenant-isolation-results.json (produced by tenant-isolation.test.js in
 * audit mode) and stamps `stable: true|false` onto each tool in
 * generated-tools.json. Sprint: SPRINT-MCP-SAFETY-AUDIT.md (T0.1).
 *
 * Classification rules live in src/lib/tenant-isolation.js (classifyTools).
 * This script is just I/O around that pure function.
 *
 * Usage:
 *   node scripts/tag-stable-tools.js                  # apply
 *   node scripts/tag-stable-tools.js --dry-run        # report only
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTools } from '../src/lib/tenant-isolation.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const TOOLS_PATH = join(ROOT, 'generated-tools.json');
const RESULTS_PATH = join(ROOT, 'tenant-isolation-results.json');

const dryRun = process.argv.includes('--dry-run');

function load(path) {
  return JSON.parse(readFileSync(path, 'utf-8'));
}

function main() {
  let results;
  try {
    results = load(RESULTS_PATH);
  } catch (err) {
    console.error(`error: ${RESULTS_PATH} not found — run the tenant-isolation audit first`);
    console.error(err.message);
    process.exit(1);
  }

  const verdictByName = new Map();
  for (const row of results.results || []) {
    verdictByName.set(row.name, row.result);
  }

  const raw = load(TOOLS_PATH);
  const list = Array.isArray(raw) ? raw : raw.tools;
  const { tools: tagged, stable, unstable, unaudited } = classifyTools(list, verdictByName);

  console.log(`tools total:       ${tagged.length}`);
  console.log(`stable (pass):     ${stable}`);
  console.log(`unstable:          ${unstable}`);
  console.log(`unaudited:         ${unaudited}`);

  if (dryRun) {
    console.log('\n--dry-run: no changes written');
    return;
  }

  const output = Array.isArray(raw) ? tagged : { ...raw, tools: tagged };
  writeFileSync(TOOLS_PATH, JSON.stringify(output, null, 2) + '\n');
  console.log(`\nwrote ${TOOLS_PATH}`);
}

main();
