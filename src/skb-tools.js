/**
 * SKB (Solid Knowledge Base) MCP Tools
 *
 * Exposes SolidNumber's internal coaching brain to MCP-compatible clients
 * (Claude Code, Claude Desktop, other agents). Thin wrapper over the backend's
 * superadmin SKB API endpoints.
 *
 * Tools:
 *   - skb_list_folders       — list all SKB folders with entry counts
 *   - skb_search_entries     — search/filter entries by folder, stage, industry, audience, status
 *   - skb_get_entry          — get a single entry by ID
 *   - skb_trigger_scan       — manually fire the trigger engine for one or all companies
 *   - skb_get_pending_nudges — check what nudge tags are pending for a company
 *   - skb_reseed             — re-seed SKB from code files
 *
 * Auth: uses the same MCP_API_KEY + superadmin token as other tools.
 * See: Owners-Manual/66-Solid-KB-SKB/01-ARCHITECTURE.md
 */

import fetch from 'node-fetch';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:8090';
const MCP_API_KEY = process.env.MCP_API_KEY || '';
const SUPERADMIN_TOKEN = process.env.SUPERADMIN_TOKEN || '';

function headers() {
  return {
    'Content-Type': 'application/json',
    ...(MCP_API_KEY && { 'X-API-Key': MCP_API_KEY }),
    ...(SUPERADMIN_TOKEN && { Authorization: `Bearer ${SUPERADMIN_TOKEN}` }),
  };
}

async function apiGet(path) {
  const url = `${BACKEND_URL}${path}`;
  const res = await fetch(url, { headers: headers() });
  const text = await res.text();
  try { return { ok: res.ok, status: res.status, data: JSON.parse(text) }; }
  catch { return { ok: res.ok, status: res.status, data: text }; }
}

async function apiPost(path) {
  const url = `${BACKEND_URL}${path}`;
  const res = await fetch(url, { method: 'POST', headers: headers() });
  const text = await res.text();
  try { return { ok: res.ok, status: res.status, data: JSON.parse(text) }; }
  catch { return { ok: res.ok, status: res.status, data: text }; }
}

// ── Tool definitions ────────────────────────────────────────────────────────

export const skbTools = [
  {
    name: 'skb_list_folders',
    description: 'List all SKB folders with active/archived entry counts. Use this to see what coaching content exists.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'skb_search_entries',
    description: 'Search SKB entries with optional filters. Returns coaching content that ADA uses to coach customers based on their tier, industry, and feature-state.',
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: 'Filter by folder (e.g. "stage_coaching", "feature_setup_coaching")' },
        stage: { type: 'string', description: 'Filter by tier stage: free, starter, builder, professional, enterprise' },
        industry: { type: 'string', description: 'Filter by industry slug (e.g. "plumber", "dentist") or category (e.g. "medical", "service_trades")' },
        audience: { type: 'string', description: 'Filter by audience: ada, support, billing, csm, all' },
        status: { type: 'string', description: 'Filter by status: active (default), archived' },
        search: { type: 'string', description: 'Full-text search across title, content, and slug' },
        limit: { type: 'number', description: 'Max results (default 50, max 200)' },
      },
    },
  },
  {
    name: 'skb_get_entry',
    description: 'Get a single SKB entry by ID. Returns full content, metadata, version history.',
    inputSchema: {
      type: 'object',
      properties: {
        entry_id: { type: 'string', description: 'The UUID of the entry' },
      },
      required: ['entry_id'],
    },
  },
  {
    name: 'skb_trigger_scan',
    description: 'Manually fire the SKB trigger engine. Scans companies for runtime signals (days active, messages, feature setup state) and writes pending nudge tags to Redis. ADA picks these up on next chat.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number', description: 'Scan a specific company (omit for all active companies)' },
      },
    },
  },
  {
    name: 'skb_get_pending_nudges',
    description: 'Check what nudge tags are pending in Redis for a specific company. These tags influence what SKB entries ADA surfaces on the next chat.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number', description: 'The company ID to check' },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'skb_reseed',
    description: 'Re-seed SKB from the Python code files under skb/. Picks up any edits to .py files. Reports inserted/updated/unchanged/archived counts.',
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: 'Specific folder to reseed (omit for all)' },
      },
    },
  },
];

// ── Tool handler ────────────────────────────────────────────────────────────

export async function handleSkbTool(name, args) {
  switch (name) {
    case 'skb_list_folders': {
      const result = await apiGet('/api/v1/superadmin/skb/folders');
      return JSON.stringify(result.data, null, 2);
    }

    case 'skb_search_entries': {
      const params = new URLSearchParams();
      if (args.folder) params.set('folder', args.folder);
      if (args.stage) params.set('stage', args.stage);
      if (args.industry) params.set('industry', args.industry);
      if (args.audience) params.set('audience', args.audience);
      if (args.status) params.set('status', args.status);
      if (args.search) params.set('search', args.search);
      params.set('limit', String(args.limit || 50));

      const result = await apiGet(`/api/v1/superadmin/skb/entries?${params.toString()}`);
      if (!result.ok) return `Error ${result.status}: ${JSON.stringify(result.data)}`;

      const entries = result.data;
      const summary = entries.map(e => ({
        id: e.id,
        slug: e.slug,
        title: e.title,
        stage: e.stage,
        industry: e.industry,
        priority: e.priority,
        version: e.version,
        trigger_tags: e.trigger_tags,
        content_preview: e.content?.substring(0, 200) + (e.content?.length > 200 ? '...' : ''),
      }));
      return JSON.stringify({ count: entries.length, entries: summary }, null, 2);
    }

    case 'skb_get_entry': {
      const result = await apiGet(`/api/v1/superadmin/skb/entries/${args.entry_id}`);
      if (!result.ok) return `Error ${result.status}: ${JSON.stringify(result.data)}`;
      return JSON.stringify(result.data, null, 2);
    }

    case 'skb_trigger_scan': {
      const params = new URLSearchParams();
      if (args.company_id) params.set('company_id', String(args.company_id));
      const qs = params.toString();
      const result = await apiPost(`/api/v1/superadmin/skb/trigger-scan${qs ? `?${qs}` : ''}`);
      return JSON.stringify(result.data, null, 2);
    }

    case 'skb_get_pending_nudges': {
      const params = new URLSearchParams();
      params.set('company_id', String(args.company_id));
      const result = await apiPost(`/api/v1/superadmin/skb/trigger-scan?${params.toString()}`);
      if (!result.ok) return `Error ${result.status}: ${JSON.stringify(result.data)}`;
      return JSON.stringify({
        company_id: args.company_id,
        scan_result: result.data,
        note: 'Pending nudges are stored in Redis at ada_pending_nudges:{company_id}. The scan refreshes them.',
      }, null, 2);
    }

    case 'skb_reseed': {
      const params = new URLSearchParams();
      if (args.folder) params.set('folder', String(args.folder));
      const qs = params.toString();
      const result = await apiPost(`/api/v1/superadmin/skb/reseed${qs ? `?${qs}` : ''}`);
      return JSON.stringify(result.data, null, 2);
    }

    default:
      return `Unknown SKB tool: ${name}`;
  }
}
