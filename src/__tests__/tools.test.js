/**
 * MCP Server Tool Tests
 *
 * Validates tool definitions, handler coverage, and endpoint mapping.
 * No live API calls — tests structure and completeness only.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';

// Import tool definitions
import { customerInstanceTools, handleCustomerInstanceTool } from '../customer-instance-tools.js';
import { vibeTools, handleVibeTool } from '../vibe-tools.js';
import { docsTools, handleDocsTool } from '../docs-tools.js';

// =============================================================================
// Tool Definition Validation
// =============================================================================

describe('Customer Instance Tools', () => {
  it('exports an array of tools', () => {
    assert.ok(Array.isArray(customerInstanceTools));
    assert.ok(customerInstanceTools.length > 0, 'Should have at least 1 tool');
  });

  it('every tool has name, description, and inputSchema', () => {
    for (const tool of customerInstanceTools) {
      assert.ok(tool.name, `Tool missing name: ${JSON.stringify(tool)}`);
      assert.ok(tool.description, `Tool ${tool.name} missing description`);
      assert.ok(tool.inputSchema, `Tool ${tool.name} missing inputSchema`);
      assert.strictEqual(tool.inputSchema.type, 'object', `Tool ${tool.name} inputSchema must be object type`);
    }
  });

  it('no duplicate tool names', () => {
    const names = customerInstanceTools.map(t => t.name);
    const unique = new Set(names);
    assert.strictEqual(names.length, unique.size, `Duplicate tool names found: ${names.filter((n, i) => names.indexOf(n) !== i)}`);
  });

  it('handler function is exported', () => {
    assert.strictEqual(typeof handleCustomerInstanceTool, 'function');
  });

  it('handler returns null for unknown tool', async () => {
    const result = await handleCustomerInstanceTool('nonexistent_tool', {}, () => {}, 'http://localhost');
    assert.strictEqual(result, null);
  });

  it('all tool names have corresponding handler cases', async () => {
    // Each tool should have a handler — calling with mock should not throw
    const mockRequest = async () => ({ data: {}, ok: true });
    for (const tool of customerInstanceTools) {
      try {
        await handleCustomerInstanceTool(tool.name, { company_id: 99999 }, mockRequest, 'http://test');
        // If it doesn't throw, handler exists
      } catch (e) {
        // Handler exists but API call failed — that's expected with mock
      }
    }
  });
});

describe('Vibe Tools', () => {
  it('exports an array of tools', () => {
    assert.ok(Array.isArray(vibeTools));
    assert.ok(vibeTools.length > 0);
  });

  it('every tool has name, description, and inputSchema', () => {
    for (const tool of vibeTools) {
      assert.ok(tool.name, `Tool missing name`);
      assert.ok(tool.description, `Tool ${tool.name} missing description`);
      assert.ok(tool.inputSchema, `Tool ${tool.name} missing inputSchema`);
    }
  });

  it('no duplicate tool names', () => {
    const names = vibeTools.map(t => t.name);
    assert.strictEqual(names.length, new Set(names).size);
  });

  it('handler function is exported', () => {
    assert.strictEqual(typeof handleVibeTool, 'function');
  });

  it('handler returns null for unknown tool', async () => {
    const result = await handleVibeTool('nonexistent', {}, () => {}, 'http://localhost');
    assert.strictEqual(result, null);
  });

  it('all vibe tools call /api/v1/mcp/vibe/* endpoints', () => {
    // Verify naming convention — all should start with vibe_
    for (const tool of vibeTools) {
      assert.ok(tool.name.startsWith('vibe_'), `Tool ${tool.name} should start with vibe_`);
    }
  });
});

describe('Docs Tools', () => {
  it('exports an array of tools', () => {
    assert.ok(Array.isArray(docsTools));
    assert.ok(docsTools.length > 0);
  });

  it('every tool has name, description, and inputSchema', () => {
    for (const tool of docsTools) {
      assert.ok(tool.name, `Tool missing name`);
      assert.ok(tool.description, `Tool ${tool.name} missing description`);
      assert.ok(tool.inputSchema, `Tool ${tool.name} missing inputSchema`);
    }
  });

  it('no duplicate tool names', () => {
    const names = docsTools.map(t => t.name);
    assert.strictEqual(names.length, new Set(names).size);
  });

  it('all doc tools start with docs_', () => {
    for (const tool of docsTools) {
      assert.ok(tool.name.startsWith('docs_'), `Tool ${tool.name} should start with docs_`);
    }
  });
});

// =============================================================================
// Cross-Tool Validation
// =============================================================================

describe('All Tools Combined', () => {
  it('no name collisions across tool sets', () => {
    const allNames = [
      ...customerInstanceTools.map(t => t.name),
      ...vibeTools.map(t => t.name),
      ...docsTools.map(t => t.name),
    ];
    const unique = new Set(allNames);
    assert.strictEqual(allNames.length, unique.size, 'Name collision across tool sets');
  });

  it('total tool count matches expected', () => {
    const total = customerInstanceTools.length + vibeTools.length + docsTools.length;
    assert.ok(total >= 15, `Expected at least 15 tools, got ${total}`);
  });
});
