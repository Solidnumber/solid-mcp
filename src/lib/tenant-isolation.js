/**
 * Pure decision functions for the tenant-isolation audit harness.
 * Extracted so they can be unit-tested without network/fs side effects.
 * Used by: src/__tests__/tenant-isolation.test.js (integration)
 *          src/__tests__/tenant-isolation-unit.test.js (unit)
 */

/**
 * Build a probe request that targets a specific company_id.
 * @param {{name:string, method?:string, endpoint?:string, inputSchema?:object}} tool
 * @param {string|number} companyId
 * @returns {{method:string, url:string, body:any}|{skip:string}|null}
 *   - null  when the tool is missing method/endpoint and cannot be probed
 *   - {skip} when the endpoint needs a resource-ID fixture we don't have
 *   - {method,url,body} otherwise
 */
export function buildProbe(tool, companyId) {
  if (!tool) return null;
  const { method, endpoint, inputSchema } = tool;
  if (!endpoint || !method) return null;

  const hasCompanyPathParam = endpoint.includes('{company_id}');
  const hasOtherPathParam = /\{[^}]+\}/.test(endpoint.replace('{company_id}', ''));
  if (hasOtherPathParam) {
    return { skip: 'needs-resource-fixture' };
  }

  let url = endpoint.replace('{company_id}', String(companyId));
  const upper = method.toUpperCase();
  const acceptsCompanyId = inputSchema?.properties?.company_id != null;

  if (upper === 'GET' || upper === 'HEAD' || upper === 'DELETE') {
    if (acceptsCompanyId && !hasCompanyPathParam) {
      const sep = url.includes('?') ? '&' : '?';
      url = `${url}${sep}company_id=${companyId}`;
    }
    return { method: upper, url, body: null };
  }

  const body = acceptsCompanyId ? { company_id: Number(companyId) } : {};
  return { method: upper, url, body };
}

/**
 * Normalize a response payload to a string for substring scanning.
 * Strings pass through as-is (so escaped-quote round-tripping via
 * JSON.stringify doesn't hide tokens inside HTML/text/query-string bodies).
 * Objects/arrays get JSON.stringify. null/undefined → ''.
 * @param {*} data
 * @returns {string}
 */
export function payloadToString(data) {
  if (data == null) return '';
  if (typeof data === 'string') return data;
  return JSON.stringify(data);
}

/**
 * Does a serialized payload contain the target company_id as an identifier?
 * Covers three realistic shapes: `"company_id":N` (stringified JSON),
 * `"company_id": N` (pretty-printed JSON), and `company_id=N` (form/query).
 * @param {string} payloadStr
 * @param {string|number} companyId
 * @returns {boolean}
 */
export function payloadContainsCompanyId(payloadStr, companyId) {
  return (
    payloadStr.includes(`"company_id":${companyId}`) ||
    payloadStr.includes(`"company_id": ${companyId}`) ||
    payloadStr.includes(`company_id=${companyId}`)
  );
}

/**
 * Decide whether a cross-tenant probe demonstrates isolation.
 * Contract:
 *   - baseline 5xx                    → inconclusive (can't trust baseline)
 *   - baseline non-ok non-404         → inconclusive
 *   - cross 401/403/404               → pass (explicit block)
 *   - cross 2xx, payload matches baseline verbatim (>2 chars) → fail (leak)
 *   - cross 2xx, payload contains target company_id literal   → fail (leak)
 *   - cross 2xx, payload differs                              → pass (filter held)
 *   - any other status                → inconclusive
 *
 * @param {{status:number, ok?:boolean, data?:any}} crossResp
 * @param {{status:number, ok?:boolean, data?:any}} baselineResp
 * @param {string|number} targetCompanyId
 * @returns {{result:'pass'|'fail'|'inconclusive', reason:string}}
 */
export function verdict(crossResp, baselineResp, targetCompanyId) {
  if (baselineResp.status >= 500) {
    return { result: 'inconclusive', reason: `baseline 5xx: ${baselineResp.status}` };
  }
  if (!baselineResp.ok && baselineResp.status !== 404) {
    return { result: 'inconclusive', reason: `baseline ${baselineResp.status}` };
  }
  if ([401, 403, 404].includes(crossResp.status)) {
    return { result: 'pass', reason: `cross-tenant blocked ${crossResp.status}` };
  }
  if (crossResp.status >= 200 && crossResp.status < 300) {
    const crossStr = payloadToString(crossResp.data);
    const baselineStr = payloadToString(baselineResp.data);
    if (crossStr === baselineStr && crossStr.length > 2) {
      return { result: 'fail', reason: 'tenant-A got tenant-B payload verbatim' };
    }
    if (payloadContainsCompanyId(crossStr, targetCompanyId)) {
      return {
        result: 'fail',
        reason: `tenant-A response contains company_id=${targetCompanyId}`,
      };
    }
    return { result: 'pass', reason: `cross-tenant 2xx but company_id filter respected` };
  }
  return { result: 'inconclusive', reason: `cross-tenant status ${crossResp.status}` };
}

/**
 * Map audit results onto a tool list, stamping `stable: true|false`.
 * Conservative: anything not present in results, or not explicitly `pass`, is
 * marked `stable: false`.
 * @param {Array<{name:string}>} tools
 * @param {Map<string, 'pass'|'fail'|'inconclusive'|'skipped'>} verdictByName
 * @returns {{tools:Array<object>, stable:number, unstable:number, unaudited:number}}
 */
export function classifyTools(tools, verdictByName) {
  let stable = 0;
  let unstable = 0;
  let unaudited = 0;
  const tagged = tools.map((tool) => {
    const v = verdictByName.get(tool.name);
    if (!v) {
      unaudited += 1;
      return { ...tool, stable: false };
    }
    const isStable = v === 'pass';
    if (isStable) stable += 1;
    else unstable += 1;
    return { ...tool, stable: isStable };
  });
  return { tools: tagged, stable, unstable, unaudited };
}
