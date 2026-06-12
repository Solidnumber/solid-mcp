/**
 * Pure header builder for MCP outbound HTTP calls.
 *
 * Every outbound request to the Solid# backend carries:
 *   - Content-Type: application/json       (unless caller overrides)
 *   - Authorization: Bearer <API_KEY>      (when apiKey is truthy)
 *   - X-Audit-Source: mcp                  (Sprint 0 T0.3 — provenance)
 *   - X-Request-ID: <32-char hex>          (fresh per call unless caller provides)
 *
 * Extracted so we can unit-test header composition without spinning up
 * a fetch or MCP server. Sprint: SPRINT-MCP-SAFETY-AUDIT.md (T0.3).
 */

/**
 * Generate a 32-char hex request id (matches the backend's
 * CorrelationIdMiddleware format: uuid4().hex).
 * @returns {string}
 */
export function newRequestId() {
  // Prefer crypto.randomUUID when available (Node 16+); fallback to
  // Math.random for exotic runtimes. Strip dashes to match backend format.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  // Non-cryptographic fallback — only used if crypto.randomUUID is missing.
  let out = '';
  for (let i = 0; i < 32; i += 1) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

/**
 * Compose the full headers object for an outbound MCP request.
 *
 * @param {object} opts
 * @param {string|null|undefined} [opts.apiKey]   Solid API key (Bearer)
 * @param {object} [opts.extraHeaders]             Caller-supplied headers (win ties)
 * @param {string} [opts.requestId]                Pre-generated request id; new one if absent
 * @param {string} [opts.source]                   Audit source, defaults to 'mcp'
 * @returns {object} headers ready for fetch()
 */
export function buildOutboundHeaders({
  apiKey = null,
  extraHeaders = {},
  requestId = null,
  source = 'mcp',
} = {}) {
  const id = requestId || newRequestId();
  const base = {
    'Content-Type': 'application/json',
    'X-Audit-Source': source,
    'X-Request-ID': id,
  };
  if (apiKey) {
    base['Authorization'] = `Bearer ${apiKey}`;
  }
  // Caller's extraHeaders take precedence — they may set X-Company-Id,
  // X-Dry-Run, etc. We deliberately let callers override even the base
  // headers (e.g. a test might pin a specific request id).
  return { ...base, ...(extraHeaders || {}) };
}
