/**
 * Unit tests for src/lib/outbound-headers.js (Sprint 0 — T0.3).
 * Covers newRequestId format + buildOutboundHeaders composition/overrides.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert';

import { buildOutboundHeaders, newRequestId } from '../lib/outbound-headers.js';

// =============================================================================
// newRequestId
// =============================================================================

describe('newRequestId', () => {
  it('returns a 32-char hex string', () => {
    const id = newRequestId();
    assert.match(id, /^[0-9a-f]{32}$/);
  });

  it('is unique across many calls', () => {
    const seen = new Set();
    for (let i = 0; i < 1000; i += 1) {
      seen.add(newRequestId());
    }
    assert.strictEqual(seen.size, 1000, 'expected 1000 distinct ids');
  });
});

// =============================================================================
// buildOutboundHeaders
// =============================================================================

describe('buildOutboundHeaders', () => {
  it('includes the default base headers', () => {
    const h = buildOutboundHeaders();
    assert.strictEqual(h['Content-Type'], 'application/json');
    assert.strictEqual(h['X-Audit-Source'], 'mcp');
    assert.match(h['X-Request-ID'], /^[0-9a-f]{32}$/);
  });

  it('omits Authorization when apiKey is falsy', () => {
    assert.strictEqual(buildOutboundHeaders({ apiKey: null }).Authorization, undefined);
    assert.strictEqual(buildOutboundHeaders({ apiKey: '' }).Authorization, undefined);
    assert.strictEqual(buildOutboundHeaders({ apiKey: undefined }).Authorization, undefined);
  });

  it('adds Bearer Authorization when apiKey is set', () => {
    const h = buildOutboundHeaders({ apiKey: 'sk_live_abc' });
    assert.strictEqual(h.Authorization, 'Bearer sk_live_abc');
  });

  it('accepts a pre-generated requestId', () => {
    const h = buildOutboundHeaders({ requestId: 'my-explicit-id' });
    assert.strictEqual(h['X-Request-ID'], 'my-explicit-id');
  });

  it('allows custom audit source', () => {
    const h = buildOutboundHeaders({ source: 'agent' });
    assert.strictEqual(h['X-Audit-Source'], 'agent');
  });

  it('extraHeaders override base headers (caller wins)', () => {
    const h = buildOutboundHeaders({
      apiKey: 'k',
      extraHeaders: {
        'X-Audit-Source': 'cli',
        'X-Company-ID': '42',
        Authorization: 'Bearer override',
      },
    });
    assert.strictEqual(h['X-Audit-Source'], 'cli');
    assert.strictEqual(h['X-Company-ID'], '42');
    assert.strictEqual(h.Authorization, 'Bearer override');
  });

  it('extraHeaders merge non-conflicting keys', () => {
    const h = buildOutboundHeaders({
      extraHeaders: { 'X-Dry-Run': '1', 'X-Company-ID': '7' },
    });
    assert.strictEqual(h['X-Dry-Run'], '1');
    assert.strictEqual(h['X-Company-ID'], '7');
    // Base headers still present
    assert.strictEqual(h['Content-Type'], 'application/json');
    assert.strictEqual(h['X-Audit-Source'], 'mcp');
  });

  it('undefined/empty extraHeaders are handled', () => {
    const h1 = buildOutboundHeaders({ extraHeaders: undefined });
    const h2 = buildOutboundHeaders({ extraHeaders: null });
    const h3 = buildOutboundHeaders({ extraHeaders: {} });
    for (const h of [h1, h2, h3]) {
      assert.strictEqual(h['Content-Type'], 'application/json');
      assert.strictEqual(h['X-Audit-Source'], 'mcp');
    }
  });

  it('each call generates a fresh requestId when none supplied', () => {
    const a = buildOutboundHeaders();
    const b = buildOutboundHeaders();
    assert.notStrictEqual(a['X-Request-ID'], b['X-Request-ID']);
  });
});
