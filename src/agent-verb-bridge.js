/**
 * ================================================================================
 * Solid# :: MCP Server — Agent-Verb Bridge (v1.1.0 — 78-Public-MCP-Server)
 * ================================================================================
 *
 * The Phase-5 unifier (services/agent_verb_registry.py) auto-bridges every
 * VerbRecord in UNIFIED_VERB_REGISTRY to four sibling transports:
 *   CLI · MCP stdio · WebMCP · UCP
 *
 * This module is the MCP-stdio bridge. It:
 *   1. Fetches  GET /api/v1/agent/verbs?surface=mcp_stdio  on demand.
 *   2. Caches the response for 5 minutes — new verbs land within 5 min of
 *      shipping in the backend manifest. No npm republish required.
 *   3. Converts each VerbRecord to an MCP tool definition
 *      (dot→double-underscore: customer.full_context ↔ customer__full_context).
 *   4. Routes tools/call invocations back to /api/v1/agent/{namespace}/{verb}.
 *
 * Sibling-parity contract (Owners-Manual/78-Public-MCP-Server/03-SIBLING-PARITY.md):
 *   A verb is visible to this bridge if and only if "mcp_stdio" is in
 *   the verb's `surfaces` frozenset. The backend's ?surface= filter
 *   enforces this.
 *
 * Audience: AI agent runtimes (Claude Desktop, Cursor, Cline, Codex,
 * Windsurf). The verbs are the product — this file is the projection.
 * ================================================================================
 */
import fetch from 'node-fetch';
import { buildOutboundHeaders } from './lib/outbound-headers.js';

const TTL_MS = 5 * 60 * 1000;

let _cache = { fetched_at: 0, manifest: null };
let _failureCount = 0;
const MAX_STALE_FAILURES = 3;


// ── Name conversion (dot ↔ double-underscore) ─────────────────────────
//
// MCP tool names can't contain dots in some clients. Use double-underscore
// as the namespace separator so customer.full_context round-trips losslessly
// to customer__full_context (and the underscores inside `full_context`
// survive).

export function verbNameToMcpName(verb) {
  return verb.replace('.', '__');
}

export function mcpNameToVerbName(mcpName) {
  return mcpName.replace('__', '.');
}

export function isAgentVerbToolName(mcpName) {
  // Agent-attraction verb tool names always contain `__` (double-underscore
  // separator) and never start with `solid_` (the legacy CLI-bridge family).
  return typeof mcpName === 'string'
    && mcpName.includes('__')
    && !mcpName.startsWith('solid_');
}


// ── Manifest cache ────────────────────────────────────────────────────

export async function getVerbManifest({ backendUrl, apiKey } = {}) {
  const now = Date.now();
  if (_cache.manifest && (now - _cache.fetched_at) < TTL_MS) {
    return _cache.manifest;
  }
  try {
    const res = await fetch(`${backendUrl}/api/v1/agent/verbs?surface=mcp_stdio`, {
      headers: buildOutboundHeaders({ apiKey, extraHeaders: { 'X-MCP-Bridge': '1' } }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    _cache = { fetched_at: now, manifest: data };
    _failureCount = 0;
    return data;
  } catch (err) {
    _failureCount++;
    if (_failureCount >= MAX_STALE_FAILURES) {
      _cache.manifest = null;
    }
    if (_cache.manifest) return _cache.manifest;
    return { verbs: [] };
  }
}

export function clearVerbManifestCache() {
  _cache = { fetched_at: 0, manifest: null };
}


// ── tools/list — list all agent-attraction verbs as MCP tool defs ────

export async function listAgentVerbTools({ backendUrl, apiKey } = {}) {
  const { verbs } = await getVerbManifest({ backendUrl, apiKey });
  return (verbs || []).map((v) => ({
    name: verbNameToMcpName(v.name),
    description: _buildDescription(v),
    inputSchema: v.input_schema || { type: 'object', properties: {} },
  }));
}

function _buildDescription(v) {
  // Append a one-line shape badge so MCP clients that group by shape can.
  // e.g. "Aggregate customer + orders + interactions + lifecycle + tickets
  //       in one call.  [shape=aggregate, side_effects=read]"
  const base = v.description || v.name;
  const parts = [];
  if (v.shape) parts.push(`shape=${v.shape}`);
  if (v.side_effects) parts.push(`side_effects=${v.side_effects}`);
  if (v.requires_consent) parts.push('requires_consent');
  return parts.length ? `${base}  [${parts.join(', ')}]` : base;
}


// ── tools/call — route invocation back to /api/v1/agent/{ns}/{verb} ──

export async function callAgentVerbTool(mcpName, args, { backendUrl, apiKey } = {}) {
  const { verbs } = await getVerbManifest({ backendUrl, apiKey });
  const verb = (verbs || []).find((v) => verbNameToMcpName(v.name) === mcpName);
  if (!verb) {
    return _errorEnvelope('verb_not_found', { verb: mcpName });
  }
  const method = (verb.http_method || 'GET').toUpperCase();
  const url = `${backendUrl}${verb.http_endpoint}`;
  const opts = {
    method,
    headers: buildOutboundHeaders({ apiKey, extraHeaders: { 'X-MCP-Bridge': '1' } }),
  };
  if (method === 'GET') {
    const qs = new URLSearchParams(_stringifyParams(args || {})).toString();
    return _doFetch(qs ? `${url}?${qs}` : url, opts, verb);
  }
  opts.body = JSON.stringify(args || {});
  opts.headers['Content-Type'] = 'application/json';
  return _doFetch(url, opts, verb);
}

function _stringifyParams(args) {
  // URLSearchParams chokes on nested objects + non-string values. Stringify
  // numbers + booleans, JSON-encode objects/arrays.
  const out = {};
  for (const [k, v] of Object.entries(args)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'object') {
      out[k] = JSON.stringify(v);
    } else {
      out[k] = String(v);
    }
  }
  return out;
}

async function _doFetch(url, opts, verb) {
  let res;
  try {
    res = await fetch(url, opts);
  } catch (err) {
    return _errorEnvelope('network_error', { verb: verb.name, detail: String(err) });
  }
  const text = await res.text();
  if (!res.ok) {
    return _errorEnvelope(_classifyError(res.status), {
      status: res.status,
      verb: verb.name,
      body: _tryJson(text),
    });
  }
  return { content: [{ type: 'text', text }] };
}

function _classifyError(status) {
  if (status === 401) return 'auth_error';
  if (status === 403) return 'forbidden';
  if (status === 202) return 'approval_required';
  if (status === 404) return 'verb_not_found';
  if (status === 410) return 'approval_expired';
  if (status >= 500) return 'server_error';
  return 'client_error';
}

function _tryJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function _errorEnvelope(code, extra = {}) {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ code, ...extra }),
      },
    ],
  };
}
