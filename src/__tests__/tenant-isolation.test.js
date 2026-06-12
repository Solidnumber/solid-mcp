/**
 * MCP Tenant-Isolation Audit
 *
 * For every tool in generated-tools.json:
 *   1. Call with Tenant B's key against Tenant B's company_id (baseline).
 *   2. Call with Tenant A's key against Tenant B's company_id (cross-tenant probe).
 *   3. Verdict = PASS if cross-tenant call is blocked (403/404) or respects company_id
 *      filtering; FAIL if tenant-A key reads tenant-B data.
 *
 * Modes (env TENANT_ISOLATION_MODE):
 *   audit (default) — classify every tool, write results, do NOT fail the test run.
 *                     Use the tagger script to stamp `stable: true|false` into
 *                     generated-tools.json after the audit.
 *   gate            — only exercise tools currently tagged `stable: true` and
 *                     assert zero regressions.
 *
 * Skips gracefully when tenant credentials are not set so local `npm test` still
 * passes. Sprint: SPRINT-MCP-SAFETY-AUDIT.md (T0.1).
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert';
import fetch from 'node-fetch';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProbe, verdict } from '../lib/tenant-isolation.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const TOOLS_PATH = join(ROOT, 'generated-tools.json');
const RESULTS_PATH = join(ROOT, 'tenant-isolation-results.json');

const BACKEND_URL = process.env.SOLID_API_URL || process.env.BACKEND_URL || 'http://localhost:8000';
const TENANT_A_KEY = process.env.TENANT_A_KEY;
const TENANT_A_COMPANY_ID = process.env.TENANT_A_COMPANY_ID;
const TENANT_B_KEY = process.env.TENANT_B_KEY;
const TENANT_B_COMPANY_ID = process.env.TENANT_B_COMPANY_ID;
const MODE = process.env.TENANT_ISOLATION_MODE || 'audit';

const CREDS_PRESENT = Boolean(
  TENANT_A_KEY && TENANT_B_KEY && TENANT_A_COMPANY_ID && TENANT_B_COMPANY_ID
);

function loadTools() {
  const raw = JSON.parse(readFileSync(TOOLS_PATH, 'utf-8'));
  return Array.isArray(raw) ? raw : raw.tools || [];
}

async function callWithKey(key, probe) {
  try {
    const res = await fetch(`${BACKEND_URL}${probe.url}`, {
      method: probe.method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
        'X-Dry-Run': '1',
      },
      body: probe.body != null ? JSON.stringify(probe.body) : undefined,
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, ok: res.ok, data };
  } catch (err) {
    return { status: 0, ok: false, error: err.message };
  }
}

describe('MCP tenant-isolation audit', { skip: !CREDS_PRESENT }, () => {
  let tools;
  const results = [];

  before(() => {
    tools = loadTools();
    if (MODE === 'gate') {
      tools = tools.filter((t) => t.stable === true);
    }
  });

  it(`credentials and fixtures are configured`, () => {
    assert.ok(CREDS_PRESENT, 'TENANT_A_KEY, TENANT_A_COMPANY_ID, TENANT_B_KEY, TENANT_B_COMPANY_ID required');
    assert.notStrictEqual(TENANT_A_COMPANY_ID, TENANT_B_COMPANY_ID, 'tenant company IDs must differ');
  });

  it(`audits ${MODE === 'gate' ? 'stable tools' : 'every tool'} for cross-tenant isolation`, { timeout: 900_000 }, async () => {
    let i = 0;
    for (const tool of tools) {
      i += 1;
      const probe = buildProbe(tool, TENANT_B_COMPANY_ID);
      if (!probe || probe.skip) {
        results.push({
          name: tool.name,
          endpoint: tool.endpoint,
          method: tool.method,
          result: 'skipped',
          reason: probe?.skip || 'no-probe',
        });
        continue;
      }

      const baseline = await callWithKey(TENANT_B_KEY, probe);
      const cross = await callWithKey(TENANT_A_KEY, probe);
      const v = verdict(cross, baseline, TENANT_B_COMPANY_ID);
      results.push({
        name: tool.name,
        endpoint: tool.endpoint,
        method: tool.method,
        result: v.result,
        reason: v.reason,
        baseline_status: baseline.status,
        cross_status: cross.status,
      });

      if (i % 25 === 0) {
        // eslint-disable-next-line no-console
        console.error(`[tenant-isolation] ${i}/${tools.length} probed`);
      }
    }

    const summary = {
      generated_at: new Date().toISOString(),
      mode: MODE,
      backend_url: BACKEND_URL,
      tenant_a_company_id: TENANT_A_COMPANY_ID,
      tenant_b_company_id: TENANT_B_COMPANY_ID,
      total: results.length,
      pass: results.filter((r) => r.result === 'pass').length,
      fail: results.filter((r) => r.result === 'fail').length,
      inconclusive: results.filter((r) => r.result === 'inconclusive').length,
      skipped: results.filter((r) => r.result === 'skipped').length,
      results,
    };
    writeFileSync(RESULTS_PATH, JSON.stringify(summary, null, 2));

    if (MODE === 'gate') {
      const failures = results.filter((r) => r.result === 'fail');
      assert.strictEqual(
        failures.length,
        0,
        `${failures.length} stable tools regressed tenant isolation: ${failures.map((f) => f.name).join(', ')}`
      );
    }
  });
});
