/**
 * MCP tool-name utilities.
 *
 * MCP spec requires tool names to match ^[a-zA-Z0-9_-]{1,64}$. Our backend's
 * generated registry contains names with slashes, dots, leading/trailing
 * whitespace, and duplicates — these helpers normalize them safely.
 */

export function sanitizeMcpName(raw) {
  const cleaned = String(raw ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'tool';
}

/**
 * Build a unique sanitized name given an already-used set. Mutates `used`.
 * Appends `_2`, `_3`, ... to the sanitized base if it collides.
 */
export function uniqueMcpName(raw, used) {
  const base = sanitizeMcpName(raw);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let n = 2;
  let candidate;
  do {
    const suffix = `_${n}`;
    // Reserve suffix bytes so the result stays ≤64 AND differs from `base`.
    const trimmed = base.slice(0, 64 - suffix.length);
    candidate = trimmed + suffix;
    n += 1;
  } while (used.has(candidate));
  used.add(candidate);
  return candidate;
}
