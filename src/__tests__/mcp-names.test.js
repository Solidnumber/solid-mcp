import { describe, it } from 'node:test';
import assert from 'node:assert';

import { sanitizeMcpName, uniqueMcpName } from '../mcp-names.js';

describe('sanitizeMcpName', () => {
  it('passes through already-valid names unchanged', () => {
    assert.strictEqual(sanitizeMcpName('list_all_tenants'), 'list_all_tenants');
    assert.strictEqual(sanitizeMcpName('Payment-v2'), 'Payment-v2');
  });

  it('replaces disallowed characters with underscores', () => {
    assert.strictEqual(sanitizeMcpName('api/v1/users'), 'api_v1_users');
    assert.strictEqual(sanitizeMcpName('foo.bar.baz'), 'foo_bar_baz');
    assert.strictEqual(sanitizeMcpName('has spaces'), 'has_spaces');
  });

  it('strips leading and trailing underscores from the replacement', () => {
    assert.strictEqual(sanitizeMcpName('/api/users'), 'api_users');
    assert.strictEqual(sanitizeMcpName('...dot...'), 'dot');
  });

  it('falls back to "tool" when sanitization leaves nothing', () => {
    assert.strictEqual(sanitizeMcpName('.'), 'tool');
    assert.strictEqual(sanitizeMcpName(''), 'tool');
    assert.strictEqual(sanitizeMcpName('///'), 'tool');
    assert.strictEqual(sanitizeMcpName(null), 'tool');
    assert.strictEqual(sanitizeMcpName(undefined), 'tool');
  });

  it('truncates to 64 characters', () => {
    const long = 'a'.repeat(200);
    const out = sanitizeMcpName(long);
    assert.strictEqual(out.length, 64);
    assert.match(out, /^[a-zA-Z0-9_-]{1,64}$/);
  });

  it('always produces MCP-spec-compliant names', () => {
    const samples = [
      '.', 'api/v1/foo', 'bar:baz', '!!!', 'Über-Tool', '   spaces   ',
      'very-very-long-' + 'x'.repeat(200),
    ];
    for (const s of samples) {
      const result = sanitizeMcpName(s);
      assert.match(result, /^[a-zA-Z0-9_-]{1,64}$/, `"${s}" → "${result}" failed spec`);
    }
  });
});

describe('uniqueMcpName', () => {
  it('returns the sanitized name on first use', () => {
    const used = new Set();
    assert.strictEqual(uniqueMcpName('foo', used), 'foo');
    assert.ok(used.has('foo'));
  });

  it('appends numeric suffixes for collisions', () => {
    const used = new Set();
    assert.strictEqual(uniqueMcpName('foo', used), 'foo');
    assert.strictEqual(uniqueMcpName('foo', used), 'foo_2');
    assert.strictEqual(uniqueMcpName('foo', used), 'foo_3');
  });

  it('collides correctly across raw names that sanitize the same', () => {
    const used = new Set();
    assert.strictEqual(uniqueMcpName('api/users', used), 'api_users');
    assert.strictEqual(uniqueMcpName('api.users', used), 'api_users_2');
    assert.strictEqual(uniqueMcpName('api users', used), 'api_users_3');
  });

  it('handles the "." → "tool" fallback chain', () => {
    const used = new Set();
    assert.strictEqual(uniqueMcpName('.', used), 'tool');
    assert.strictEqual(uniqueMcpName('/', used), 'tool_2');
    assert.strictEqual(uniqueMcpName('', used), 'tool_3');
  });

  it('suffixed names themselves stay within 64 chars', () => {
    const used = new Set();
    const base = 'x'.repeat(64);
    assert.strictEqual(uniqueMcpName(base, used), base);
    const next = uniqueMcpName(base, used);
    assert.ok(next.length <= 64, `expected ≤64 chars, got ${next.length}: ${next}`);
    assert.notStrictEqual(next, base);
  });
});
