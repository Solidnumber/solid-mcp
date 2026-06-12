/**
 * MCP Nest tool tests — SPRINT-NEST-DESTINATION-WIRING P4.
 *
 * Validates:
 * - Every Nest tool has a definition + handler
 * - solid_nest_drop correctly shapes destination payload for AntService
 * - solid_nest_drop chains import → execute in one call
 * - URL vs code paths dispatch to the right endpoints
 * - Refuses when neither url nor code is supplied
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

import { cliVerbTools, handleCliVerbTool } from '../cli-verb-tools.js';

const NEST_TOOL_NAMES = [
  'solid_nest_drop',
  'solid_nest_list',
  'solid_nest_get',
  'solid_nest_classify',
  'solid_nest_outcomes',
  'solid_nest_promote',
];

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

describe('Nest MCP tool definitions', () => {
  it('all four Nest tools are registered in cliVerbTools', () => {
    const names = cliVerbTools.map((t) => t.name);
    for (const expected of NEST_TOOL_NAMES) {
      assert.ok(names.includes(expected), `Missing tool: ${expected}`);
    }
  });

  it('each Nest tool has name, description, inputSchema', () => {
    for (const name of NEST_TOOL_NAMES) {
      const tool = cliVerbTools.find((t) => t.name === name);
      assert.ok(tool, `Tool not found: ${name}`);
      assert.ok(tool.description && tool.description.length > 20, `Tool ${name} needs a real description`);
      assert.strictEqual(tool.inputSchema.type, 'object');
      assert.ok(tool.inputSchema.properties.company_id, `Tool ${name} must require company_id`);
      assert.ok(tool.inputSchema.required.includes('company_id'), `Tool ${name} company_id must be required`);
    }
  });

  it('solid_nest_drop offers every destination field agents need', () => {
    const tool = cliVerbTools.find((t) => t.name === 'solid_nest_drop');
    const props = tool.inputSchema.properties;
    for (const field of [
      'url',
      'code',
      'page_type',
      'mode',
      'site_id',
      'subdomain',
      'custom_domain',
      'campaign_id',
      'conversion_goal',
    ]) {
      assert.ok(props[field], `solid_nest_drop missing destination field: ${field}`);
    }
  });

  it('solid_nest_drop mode enum is sandbox + place_now only', () => {
    const tool = cliVerbTools.find((t) => t.name === 'solid_nest_drop');
    assert.deepStrictEqual(tool.inputSchema.properties.mode.enum, ['sandbox', 'place_now']);
    assert.strictEqual(tool.inputSchema.properties.mode.default, 'sandbox');
  });

  it('solid_nest_drop page_type enum includes email_landing (the sales-agent use case)', () => {
    const tool = cliVerbTools.find((t) => t.name === 'solid_nest_drop');
    const pageTypes = tool.inputSchema.properties.page_type.enum;
    assert.ok(pageTypes.includes('email_landing'));
    assert.ok(pageTypes.includes('landing'));
    assert.ok(pageTypes.includes('home'));
    assert.ok(pageTypes.includes('component'));
  });
});

// ---------------------------------------------------------------------------
// Handler behavior
// ---------------------------------------------------------------------------

function makeRecorder() {
  const calls = [];
  async function makeRequest(url, opts = {}) {
    calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    // Simulate the minimum successful envelope for each endpoint
    if (url.includes('/ant/import-url') || url.includes('/ant/import')) {
      return { ok: true, status: 200, data: { import_id: 'ant_abc12345', status: 'preview' } };
    }
    if (url.includes('/ant/execute')) {
      return { ok: true, status: 200, data: { import_id: 'ant_abc12345', status: 'completed', created: { page: { id: 42 } } } };
    }
    if (url.includes('/ant/imports/')) {
      return { ok: true, status: 200, data: { import_id: 'ant_abc12345', status: 'completed' } };
    }
    if (url.includes('/ant/imports')) {
      return { ok: true, status: 200, data: { imports: [], total: 0 } };
    }
    if (url.includes('/ant/analyze')) {
      return { ok: true, status: 200, data: { classifications: [], asset_type: 'landing_page' } };
    }
    if (url.includes('/ant/outcomes')) {
      return { ok: true, status: 200, data: { outcomes: [], by_campaign: [], total: 0 } };
    }
    if (url.includes('/promote')) {
      return { ok: true, status: 200, data: { import_id: 'ant_abc12345', page_id: 42, mode: 'place_now' } };
    }
    return { ok: true, status: 200, data: {} };
  }
  return { calls, makeRequest };
}

describe('solid_nest_drop handler', () => {
  it('chains import-url → execute with destination for URL drops', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_drop',
      {
        company_id: 42,
        url: 'https://anglebuild.com',
        page_type: 'landing',
        mode: 'place_now',
        site_id: 5,
        subdomain: 'angle',
        campaign_id: 'q2-launch',
        conversion_goal: 'form_submit',
      },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 2, 'should make two calls: import-url + execute');
    assert.ok(calls[0].url.endsWith('/api/v1/cli/ant/import-url'));
    assert.deepStrictEqual(calls[0].body, { url: 'https://anglebuild.com' });

    assert.ok(calls[1].url.endsWith('/api/v1/cli/ant/execute'));
    assert.strictEqual(calls[1].body.import_id, 'ant_abc12345');
    assert.deepStrictEqual(calls[1].body.modifications.destination, {
      page_type: 'landing',
      mode: 'place_now',
      site_id: 5,
      subdomain: 'angle',
      campaign_id: 'q2-launch',
      conversion_goal: 'form_submit',
    });
  });

  it('chains import → execute for code drops', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_drop',
      { company_id: 42, code: '<div>hi</div>', format_hint: 'html' },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 2);
    assert.ok(calls[0].url.endsWith('/api/v1/cli/ant/import'));
    assert.strictEqual(calls[0].body.code, '<div>hi</div>');
    assert.strictEqual(calls[0].body.format_hint, 'html');
    assert.strictEqual(calls[0].body.source_hint, 'mcp');
  });

  it('defaults mode to sandbox when not specified', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_drop',
      { company_id: 42, code: '<div/>' },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls[1].body.modifications.destination.mode, 'sandbox');
  });

  it('refuses when neither url nor code is given', async () => {
    const { calls, makeRequest } = makeRecorder();
    const result = await handleCliVerbTool(
      'solid_nest_drop',
      { company_id: 42 },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(result.isError, true);
    assert.strictEqual(calls.length, 0, 'should not call backend when inputs invalid');
  });

  it('omits empty destination fields (backend treats them as unset)', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_drop',
      { company_id: 42, code: '<div/>' },
      makeRequest,
      'http://test',
    );
    const dest = calls[1].body.modifications.destination;
    assert.ok(!('site_id' in dest));
    assert.ok(!('subdomain' in dest));
    assert.ok(!('custom_domain' in dest));
    assert.ok(!('campaign_id' in dest));
    assert.ok(!('conversion_goal' in dest));
    assert.ok(!('page_type' in dest));
  });
});

describe('solid_nest_list / solid_nest_get / solid_nest_classify', () => {
  it('nest_list forwards filters as query params', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_list',
      { company_id: 42, status: 'preview', limit: 50 },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.includes('/api/v1/cli/ant/imports?'));
    assert.ok(calls[0].url.includes('status=preview'));
    assert.ok(calls[0].url.includes('limit=50'));
  });

  it('nest_get targets the imports/{id} endpoint', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_get',
      { company_id: 42, import_id: 'ant_abc12345' },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/api/v1/cli/ant/imports/ant_abc12345'));
  });

  it('nest_classify hits /analyze and does not create a record', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_classify',
      { company_id: 42, code: '<button>Buy</button>' },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/api/v1/cli/ant/analyze'));
    assert.strictEqual(calls[0].method, 'POST');
  });

  it('nest_promote posts destination to the right endpoint', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_promote',
      {
        company_id: 42,
        import_id: 'ant_abc12345',
        site_id: 5,
        subdomain: 'angle',
        custom_domain: 'anglebuild.com',
      },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].method, 'POST');
    assert.ok(calls[0].url.endsWith('/api/v1/cli/ant/imports/ant_abc12345/promote'));
    assert.deepStrictEqual(calls[0].body.destination, {
      site_id: 5,
      subdomain: 'angle',
      custom_domain: 'anglebuild.com',
    });
  });

  it('nest_promote allows empty destination (company default fallback)', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_promote',
      { company_id: 42, import_id: 'ant_abc12345' },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(calls[0].body.destination, {});
  });

  it('nest_outcomes forwards campaign_id + since + limit as query params', async () => {
    const { calls, makeRequest } = makeRecorder();
    await handleCliVerbTool(
      'solid_nest_outcomes',
      {
        company_id: 42,
        campaign_id: 'q2-invisalign',
        since: '2026-04-01T00:00:00Z',
        limit: 100,
      },
      makeRequest,
      'http://test',
    );
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].url.includes('/api/v1/cli/ant/outcomes?'));
    assert.ok(calls[0].url.includes('campaign_id=q2-invisalign'));
    assert.ok(calls[0].url.includes('since='));
    assert.ok(calls[0].url.includes('limit=100'));
    assert.strictEqual(calls[0].method, 'GET');
  });
});

// ---------------------------------------------------------------------------
// End-to-end scenario: "Sales agent ships a promo landing"
// ---------------------------------------------------------------------------

describe('End-to-end: sales agent ships a tracked landing', () => {
  it('vertically-trained dentistry agent creates an Invisalign promo', async () => {
    const { calls, makeRequest } = makeRecorder();
    // Dentistry agent: "I want more sales" → autonomously call nest_drop
    const result = await handleCliVerbTool(
      'solid_nest_drop',
      {
        company_id: 42,
        url: 'https://inspo-dental.example.com/invisalign',
        page_type: 'landing',
        mode: 'place_now',
        site_id: 5,
        subdomain: 'invisalign',
        campaign_id: 'q2-invisalign',
        conversion_goal: 'form_submit',
      },
      makeRequest,
      'http://test',
    );

    // Not an error — both calls succeeded
    assert.ok(!result.isError, `Expected success, got error: ${JSON.stringify(result)}`);

    // Backend received a fully-shaped destination on execute
    const destSent = calls[1].body.modifications.destination;
    assert.strictEqual(destSent.page_type, 'landing');
    assert.strictEqual(destSent.mode, 'place_now');
    assert.strictEqual(destSent.site_id, 5);
    assert.strictEqual(destSent.subdomain, 'invisalign');
    assert.strictEqual(destSent.campaign_id, 'q2-invisalign');
    assert.strictEqual(destSent.conversion_goal, 'form_submit');
  });
});
