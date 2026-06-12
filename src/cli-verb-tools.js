/**
 * ================================================================================
 * Solid# CLI-as-MCP Tools (T11.4 — Agency-AI Mode)
 * ================================================================================
 *
 * Exposes the most-used `solid` CLI verbs as MCP tools so Claude Code,
 * Cursor, or any MCP client can operate on a single company WITHOUT
 * shelling out to the CLI process.
 *
 * Naming: `solid_*` (matches the CLI verb family). Payloads require
 * an explicit `company_id` so MCP clients that manage multiple tenants
 * (agencies) can switch per-call.
 *
 * Auth: every call sends `Authorization: Bearer ${MCP_API_KEY}` — the
 * key should be an agency-scoped CLI API key with the relevant scopes.
 * Multi-tenant isolation is enforced server-side by the key's
 * company_id claim + the require_cli_scope() / agency_lock()
 * middleware on the underlying routes.
 *
 * A thin layer over the REST API — all the hard work (T10 locks,
 * T12 drafts, T7 custom scripts, T11.5 approval queue) lives in the
 * backend controllers. These tools are the MCP-shaped wrappers.
 * ================================================================================
 */

/**
 * Response formatter with H7 error taxonomy.
 *
 * Every backend failure is mapped to a named class + a one-line hint
 * so Claude Code (and any other MCP consumer) can branch on the shape
 * without regex-matching text. All errors still set `isError: true`.
 *
 * Classes:
 *   network_error     — transport / DNS / timeout — retry later
 *   auth_error        — 401 — bad / missing / expired API key
 *   forbidden         — 403 from any source (scope / tier / agency-lock)
 *   agency_lock       — 403 with detail.error === "agency_lock" (T10)
 *   approval_required — 202 pending_approval (T11.5 first-attempt)
 *   approval_rejected — 403 with detail.error === "approval_rejected"
 *   approval_expired  — 410 with detail.error === "approval_expired"
 *   approval_mismatch — 409 with detail.error === "approval_mismatch"
 *   not_found         — 404
 *   conflict          — 409 not covered above
 *   validation_error  — 400 / 422
 *   rate_limited      — 429
 *   server_error      — 5xx
 *   http_error        — any other >=400
 *
 * Branching example (Claude Code):
 *   "If the response says agency_lock, call solid_company_lock_status
 *    to show the user what's locked and stop; don't retry."
 */
function classifyError(result) {
  if (!result.ok && result.error && result.status === 0) {
    return { error_class: 'network_error', hint: 'Backend unreachable or timed out — retry with backoff.' };
  }
  const s = result.status || 0;
  const detail = result?.data?.detail;
  const detailObj = detail && typeof detail === 'object' ? detail : null;
  const detailErr = detailObj?.error;

  // T11.5 — pending-approval (HTTP 202 but semantically actionable)
  if (s === 202 && result?.data?.status === 'pending_approval') {
    return {
      error_class: 'approval_required',
      hint: `An agency reviewer must approve approval_id=${result.data.approval_id}. ` +
        `Retry with header X-Approval-Token: ${result.data.approval_id} after approval.`,
    };
  }
  if (s === 401) return { error_class: 'auth_error', hint: 'Check the API key: revoked, expired, or has the wrong scopes.' };
  if (s === 403) {
    if (detailErr === 'agency_lock') {
      return {
        error_class: 'agency_lock',
        hint: `T10 — the '${detailObj.area}' area is locked on company ${detailObj.company_id}. ` +
          `Call solid_company_lock_status to see all lock state; ask the agency to unlock before retrying.`,
      };
    }
    if (detailErr === 'approval_rejected') {
      return { error_class: 'approval_rejected', hint: 'The human reviewer rejected this op. Do not retry with a new approval — accept the outcome.' };
    }
    return { error_class: 'forbidden', hint: 'Scope / tier gate. Check tool manifest + current tier via solid_context.' };
  }
  if (s === 404) return { error_class: 'not_found', hint: 'Resource missing — verify ids via a list endpoint first.' };
  if (s === 409) {
    if (detailErr === 'approval_mismatch') return { error_class: 'approval_mismatch', hint: 'Approval token was minted for a different method+path. Get a fresh approval.' };
    if (detailErr === 'approval_already_used') return { error_class: 'conflict', hint: 'Approval was already consumed by a prior retry.' };
    return { error_class: 'conflict', hint: 'State conflict — re-read and retry.' };
  }
  if (s === 410 && detailErr === 'approval_expired') {
    return { error_class: 'approval_expired', hint: 'Approval TTL elapsed. Start over: submit the op to queue a new approval.' };
  }
  if (s === 422 || s === 400) return { error_class: 'validation_error', hint: 'Payload failed schema validation. Inspect detail for field errors.' };
  if (s === 429) return { error_class: 'rate_limited', hint: 'Slow down. Retry after the Retry-After header.' };
  if (s >= 500) return { error_class: 'server_error', hint: 'Backend error — retry with exponential backoff; if persistent, stop and ask a human.' };
  return { error_class: 'http_error', hint: `Unexpected HTTP ${s}.` };
}

function formatResponse(result) {
  // Transport/DNS/timeout failure
  if (!result.ok && result.error && result.status === 0) {
    const cls = classifyError(result);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          error: cls.error_class,
          hint: cls.hint,
          detail: result.error,
        }, null, 2),
      }],
      isError: true,
    };
  }
  // 202 pending_approval is semantically an error for the agent —
  // it means "stop and wait for a human." isError signals that.
  if (result.status === 202 && result?.data?.status === 'pending_approval') {
    const cls = classifyError(result);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ ...result.data, error_class: cls.error_class, hint: cls.hint }, null, 2),
      }],
      isError: true,
    };
  }
  if (result.status >= 400) {
    const cls = classifyError(result);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          error: cls.error_class,
          hint: cls.hint,
          http_status: result.status,
          backend_response: result.data,
        }, null, 2),
      }],
      isError: true,
    };
  }
  return {
    content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }],
  };
}

// ─── Tool definitions ─────────────────────────────────────────────
export const cliVerbTools = [
  // Context — always call this first.
  {
    name: 'solid_context',
    description:
      'Get the full AI context package for a Solid# company in ONE round-trip. Returns company identity, T10 agency lock state, all pages (with T12 draft flags), KB entries, services, products, agents, chains, webhooks, custom modules, custom domains, tier feature flags, last-24h audit summary, and the full CLI tool manifest. ALWAYS CALL THIS FIRST to understand what you can do on this company.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number', description: 'The target company id' },
        section: {
          type: 'string',
          enum: ['company', 'content', 'operations', 'capabilities', 'history', 'tooling'],
          description: 'Optional: fetch only one section for a cheap refresh.',
        },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_context_tools',
    description:
      'Get the full CLI tool manifest — every `solid` verb MCP-callable today, with the API-key scope needed + mutates flag. Useful when you need to check "can I do X with this key?" before trying.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number', description: 'The target company id' },
      },
      required: ['company_id'],
    },
  },
  // Pages + T12 drafts
  {
    name: 'solid_pages_list',
    description: 'List all CMS pages for a company with draft + custom_head flags.',
    inputSchema: {
      type: 'object',
      properties: { company_id: { type: 'number' } },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_pages_update',
    description:
      'Update a CMS page. On a PUBLISHED page this ALWAYS routes to the T12 draft (draft_layout_json / draft_meta), never instant-live. Pass `publish: true` to opt-out of drafts and write live directly. Respects T10 agency_lock — returns 403 if the pages area is locked.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        page_id: { type: 'number' },
        title: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
        layout_json: { type: 'object', description: 'Full page layout JSON' },
        custom_head: { type: 'string', description: 'T7 — injected into <head>. Professional+ tier only.' },
        custom_body_start: { type: 'string' },
        custom_body_end: { type: 'string' },
        publish: { type: 'boolean', description: 'Skip drafts, go instant-live (default false)' },
        is_published: { type: 'boolean' },
      },
      required: ['company_id', 'page_id'],
    },
  },
  {
    name: 'solid_drafts_list',
    description: 'T12 — list every page with a pending draft on this company.',
    inputSchema: {
      type: 'object',
      properties: { company_id: { type: 'number' } },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_drafts_preview',
    description:
      'T12 — mint a signed, no-auth preview URL for a page draft. Served at `/cms/preview/<token>` with a green "Preview mode" banner. Returns the token + full URL with configurable TTL (1-168 hours).',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        page_id: { type: 'number' },
        ttl_hours: { type: 'number', default: 24, description: '1..168' },
      },
      required: ['company_id', 'page_id'],
    },
  },
  {
    name: 'solid_drafts_discard',
    description: 'T12 — throw away the pending draft on a page. Live content untouched.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        page_id: { type: 'number' },
      },
      required: ['company_id', 'page_id'],
    },
  },
  {
    name: 'solid_publish',
    description:
      'T12 — promote a draft to live. Copies `draft_layout_json` → `layout_json`, applies draft meta, clears draft columns, flips `is_published=true`. Pass `all=true` to batch-promote every pending draft.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        page_id: { type: 'number', description: 'Required unless all=true' },
        all: { type: 'boolean', default: false },
      },
      required: ['company_id'],
    },
  },
  // KB
  {
    name: 'solid_kb_search',
    description: 'Search the company knowledge base. Returns ranked hits with content previews.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        query: { type: 'string' },
        limit: { type: 'number', default: 10 },
      },
      required: ['company_id', 'query'],
    },
  },
  {
    name: 'solid_kb_add',
    description: 'Create a new KB entry. Content is markdown; category is free-form (e.g. "services", "faq").',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        title: { type: 'string' },
        content: { type: 'string' },
        category: { type: 'string' },
      },
      required: ['company_id', 'title', 'content'],
    },
  },
  // Brand (T4)
  {
    name: 'solid_brand_get',
    description: 'Get brand tokens (logo URL, colors, fonts, tone). Respects T10 brand lock on read? No — reads are always open.',
    inputSchema: {
      type: 'object',
      properties: { company_id: { type: 'number' } },
      required: ['company_id'],
    },
  },
  // Company / T10 agency lock
  {
    name: 'solid_company_lock_status',
    description: 'T10 — read the agency_lock map on a company. Tells you BEFORE you attempt a mutation whether it will 403.',
    inputSchema: {
      type: 'object',
      properties: { company_id: { type: 'number' } },
      required: ['company_id'],
    },
  },
  // T11.6 — audit-by-key
  {
    name: 'solid_audit_by_key',
    description:
      'T11.6 — "What did this API key do?". Returns audit events filtered by key id and time window. Scope to `since` shorthand (15m, 1h, 24h, 7d) or ISO 8601.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        api_key_id: { type: 'number' },
        since: { type: 'string', description: 'e.g. "1h", "24h", "7d", or ISO 8601' },
        method: { type: 'string', description: 'GET | POST | PUT | PATCH | DELETE' },
        status_code: { type: 'number' },
        limit: { type: 'number', default: 100 },
      },
      required: ['company_id', 'api_key_id'],
    },
  },
  // T11.5 — approvals
  {
    name: 'solid_approvals_list',
    description:
      'T11.5 — list pending destructive-op approvals queued by keys with require_approval=true. Default filter: status=pending.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        status: {
          type: 'string',
          enum: ['pending', 'approved', 'rejected', 'executed', 'expired'],
          default: 'pending',
        },
        api_key_id: { type: 'number' },
        limit: { type: 'number', default: 50 },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_approvals_approve',
    description:
      'T11.5 — approve a pending destructive op so the agent can retry with X-Approval-Token header.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        approval_id: { type: 'number' },
        note: { type: 'string', description: 'Optional reviewer note' },
      },
      required: ['company_id', 'approval_id'],
    },
  },
  {
    name: 'solid_approvals_reject',
    description: 'T11.5 — reject a pending destructive op.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        approval_id: { type: 'number' },
        note: { type: 'string' },
      },
      required: ['company_id', 'approval_id'],
    },
  },
  // ─── Nest (SPRINT-NEST-DESTINATION-WIRING P4) ──────────────────────
  // Exposes Nest as an agent-callable surface so vertically-trained external
  // agents (dentistry-vertical, contractor, etc.) can ship landing pages +
  // checkout forms programmatically. Same AntService pipeline as the CLI/UI.
  {
    name: 'solid_nest_drop',
    description:
      'Nest a design/page/url into Solid# with full destination control. Accepts a URL (fetched + classified) OR raw code. Destination controls where it lands: page_type (home/landing/email_landing/blog/product/component), site_id, subdomain, custom_domain, mode=sandbox|place_now (default sandbox), plus campaign_id/conversion_goal for outcome tracking. Sandbox lands on a per-company staging Site for iteration; place_now attaches to a real site as a draft (publish remains explicit). Single-shot: does import → execute back-to-back.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number', description: 'The target company id' },
        url: {
          type: 'string',
          description: 'URL to fetch + nest (mutually exclusive with `code`).',
        },
        code: {
          type: 'string',
          description: 'Raw HTML/JSX/CSS code to nest (mutually exclusive with `url`).',
        },
        format_hint: {
          type: 'string',
          description: 'Format hint for `code` (html, jsx, react, vue, svelte).',
        },
        page_type: {
          type: 'string',
          enum: ['home', 'website', 'landing', 'email_landing', 'blog', 'product', 'booking', 'component'],
          description: 'What kind of page/artifact this is. Drives routing + is_landing_page flag.',
        },
        mode: {
          type: 'string',
          enum: ['sandbox', 'place_now'],
          default: 'sandbox',
          description: 'sandbox (default): save to Design Library. place_now: attach to site as draft.',
        },
        site_id: {
          type: 'number',
          description: 'Destination Site id (for place_now). Falls back to company default when unset.',
        },
        subdomain: {
          type: 'string',
          description: 'Subdomain hint (e.g. "promo" → promo.solidnumber.com). Does not auto-create DNS in v1.',
        },
        custom_domain: {
          type: 'string',
          description: 'Custom domain (e.g. anglebuild.com). Enterprise tier.',
        },
        campaign_id: {
          type: 'string',
          description: 'Campaign grouping for outcome tracking. Free-form tag.',
        },
        conversion_goal: {
          type: 'string',
          enum: ['form_submit', 'checkout', 'booking', 'chat_start', 'click'],
          description: 'What conversion event to attribute to this drop.',
        },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_nest_list',
    description:
      'List recent Nest drops for a company (the Design Library contents). Returns import_id, page_type, mode, status, destination_site_id/subdomain/custom_domain, campaign_id, and timestamps. Filter by status to find only sandbox drops awaiting placement.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        status: {
          type: 'string',
          description: 'Filter: received, parsing, classified, wired, preview, executing, completed, failed, rolled_back',
        },
        limit: { type: 'number', default: 20 },
        offset: { type: 'number', default: 0 },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_nest_get',
    description:
      'Get full details of a single Nest drop: classifications, wiring_plan, created_entities, destination, tracking. Use after `solid_nest_drop` to inspect what was wired or to fetch history.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        import_id: { type: 'string', description: 'The ant_xxxx id returned by solid_nest_drop.' },
      },
      required: ['company_id', 'import_id'],
    },
  },
  {
    name: 'solid_nest_classify',
    description:
      'Analyze code/HTML without creating an AntImport record. Returns detected hive_codes, asset_type, component structure — useful for agents that want to pre-check "is this a landing page or a full app?" before committing.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        code: { type: 'string', description: 'Raw code to classify.' },
        format_hint: { type: 'string' },
      },
      required: ['company_id', 'code'],
    },
  },
  {
    name: 'solid_nest_promote',
    description:
      'Promote a sandbox Nest drop to a real destination. Moves the page off the per-company staging Site onto a chosen Site with optional subdomain / custom_domain. Requires the import to be in status=completed. Page stays a draft — publishing is a separate explicit step (Vibe rule). Use after `solid_nest_list` to pick a winning sandbox and ship it live.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        import_id: { type: 'string', description: 'The ant_xxxx id to promote.' },
        site_id: {
          type: 'number',
          description: 'Destination Site id. Omit to fall back to the company default site.',
        },
        subdomain: {
          type: 'string',
          description: 'Subdomain hint (e.g. "promo"). Recorded as intent; no DNS auto-creation in v1.',
        },
        custom_domain: {
          type: 'string',
          description: 'Custom domain (e.g. anglebuild.com). Sets use_custom_domain=True.',
        },
      },
      required: ['company_id', 'import_id'],
    },
  },
  {
    name: 'solid_nest_outcomes',
    description:
      'Query outcomes for Nest drops — the "which of my drops converted" feedback surface. Returns drops joined to created pages with traffic signal (page_views today; conversions when the event pipeline lands), grouped by campaign_id. Sales-agent iteration surface: rank by page_views to pick winning variants, then `solid_nest_drop` a refined version.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: { type: 'number' },
        campaign_id: {
          type: 'string',
          description: 'Filter to a single campaign (exact match).',
        },
        since: {
          type: 'string',
          description: 'ISO datetime; only return drops created on/after this.',
        },
        limit: { type: 'number', default: 50, description: '1..500' },
      },
      required: ['company_id'],
    },
  },
];

// ─── Handler ──────────────────────────────────────────────────────
export async function handleCliVerbTool(name, args, makeRequest, BACKEND_URL) {
  const { company_id } = args;
  // Every backend call expects the X-Company-ID header — we synthesize it
  // here so tool consumers don't need to pass auth details per call.
  const companyHeaders = { 'X-Company-ID': String(company_id) };

  switch (name) {
    // Context
    case 'solid_context': {
      const qs = args.section ? `?format=json&section=${encodeURIComponent(args.section)}` : '?format=json';
      const result = await makeRequest(`${BACKEND_URL}/api/v1/cli/context${qs}`, { headers: companyHeaders });
      return formatResponse(result);
    }
    case 'solid_context_tools': {
      const result = await makeRequest(`${BACKEND_URL}/api/v1/cli/context/tools`, { headers: companyHeaders });
      return formatResponse(result);
    }
    // Pages
    case 'solid_pages_list': {
      const result = await makeRequest(`${BACKEND_URL}/api/v1/cms/pages?company_id=${company_id}`, { headers: companyHeaders });
      return formatResponse(result);
    }
    case 'solid_pages_update': {
      const { page_id, ...body } = args;
      delete body.company_id;
      const result = await makeRequest(`${BACKEND_URL}/api/v1/cms/pages/${page_id}`, {
        method: 'PATCH',
        headers: companyHeaders,
        body: JSON.stringify(body),
      });
      return formatResponse(result);
    }
    // Drafts
    case 'solid_drafts_list': {
      const result = await makeRequest(`${BACKEND_URL}/api/v1/cms/pages/drafts/list`, { headers: companyHeaders });
      return formatResponse(result);
    }
    case 'solid_drafts_preview': {
      const ttl = args.ttl_hours ?? 24;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cms/pages/${args.page_id}/preview-link?ttl_hours=${ttl}`,
        { method: 'POST', headers: companyHeaders },
      );
      return formatResponse(result);
    }
    case 'solid_drafts_discard': {
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cms/pages/${args.page_id}/discard-draft`,
        { method: 'POST', headers: companyHeaders },
      );
      return formatResponse(result);
    }
    case 'solid_publish': {
      if (args.all) {
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/cms/pages/drafts/publish-all`,
          { method: 'POST', headers: companyHeaders },
        );
        return formatResponse(result);
      }
      if (!args.page_id) {
        return {
          content: [{ type: 'text', text: 'Error: either `page_id` or `all: true` is required.' }],
          isError: true,
        };
      }
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cms/pages/${args.page_id}/publish`,
        { method: 'POST', headers: companyHeaders, body: JSON.stringify({}) },
      );
      return formatResponse(result);
    }
    // KB
    case 'solid_kb_search': {
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/kb/company/search?q=${encodeURIComponent(args.query)}&limit=${args.limit ?? 10}`,
        { headers: companyHeaders },
      );
      return formatResponse(result);
    }
    case 'solid_kb_add': {
      const result = await makeRequest(`${BACKEND_URL}/api/v1/kb/company`, {
        method: 'POST',
        headers: companyHeaders,
        body: JSON.stringify({
          title: args.title,
          content: args.content,
          category: args.category,
        }),
      });
      return formatResponse(result);
    }
    // Brand
    case 'solid_brand_get': {
      const result = await makeRequest(`${BACKEND_URL}/api/v1/cli/brand`, { headers: companyHeaders });
      return formatResponse(result);
    }
    // T10
    case 'solid_company_lock_status': {
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/companies/${company_id}/lock-status`,
        { headers: companyHeaders },
      );
      return formatResponse(result);
    }
    // T11.6 audit
    case 'solid_audit_by_key': {
      const qs = new URLSearchParams();
      if (args.since) qs.set('since', args.since);
      if (args.method) qs.set('method', args.method);
      if (args.status_code !== undefined) qs.set('status_code', String(args.status_code));
      qs.set('limit', String(args.limit ?? 100));
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/api-keys/${args.api_key_id}/audit?${qs.toString()}`,
        { headers: companyHeaders },
      );
      return formatResponse(result);
    }
    // T11.5 approvals
    case 'solid_approvals_list': {
      const qs = new URLSearchParams();
      qs.set('status', args.status ?? 'pending');
      if (args.api_key_id) qs.set('api_key_id', String(args.api_key_id));
      qs.set('limit', String(args.limit ?? 50));
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/approvals?${qs.toString()}`,
        { headers: companyHeaders },
      );
      return formatResponse(result);
    }
    case 'solid_approvals_approve': {
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/approvals/${args.approval_id}/approve`,
        {
          method: 'POST',
          headers: companyHeaders,
          body: JSON.stringify({ note: args.note || null }),
        },
      );
      return formatResponse(result);
    }
    case 'solid_approvals_reject': {
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/approvals/${args.approval_id}/reject`,
        {
          method: 'POST',
          headers: companyHeaders,
          body: JSON.stringify({ note: args.note || null }),
        },
      );
      return formatResponse(result);
    }
    // ─── Nest (SPRINT-NEST-DESTINATION-WIRING P4) ──────────────────
    case 'solid_nest_drop': {
      // Shape destination from flat args → nested object matching AntService contract.
      const destination = {};
      if (args.page_type) destination.page_type = args.page_type;
      destination.mode = args.mode ?? 'sandbox';
      if (args.site_id) destination.site_id = args.site_id;
      if (args.subdomain) destination.subdomain = args.subdomain;
      if (args.custom_domain) destination.custom_domain = args.custom_domain;
      if (args.campaign_id) destination.campaign_id = args.campaign_id;
      if (args.conversion_goal) destination.conversion_goal = args.conversion_goal;

      if (!args.url && !args.code) {
        return {
          content: [{ type: 'text', text: 'Error: provide either `url` or `code`.' }],
          isError: true,
        };
      }

      // Step 1: import (creates preview with import_id)
      const importResult = args.url
        ? await makeRequest(`${BACKEND_URL}/api/v1/cli/ant/import-url`, {
            method: 'POST',
            headers: companyHeaders,
            body: JSON.stringify({ url: args.url }),
          })
        : await makeRequest(`${BACKEND_URL}/api/v1/cli/ant/import`, {
            method: 'POST',
            headers: companyHeaders,
            body: JSON.stringify({
              code: args.code,
              ...(args.format_hint ? { format_hint: args.format_hint } : {}),
              source_hint: 'mcp',
            }),
          });
      if (!importResult.ok) return formatResponse(importResult);

      const importId = importResult.data?.import_id || importResult.data?.id;
      if (!importId) {
        return {
          content: [
            { type: 'text', text: `Nest intake succeeded but no import_id returned: ${JSON.stringify(importResult.data)}` },
          ],
          isError: true,
        };
      }

      // Step 2: execute (late-binds destination via modifications)
      const executeResult = await makeRequest(`${BACKEND_URL}/api/v1/cli/ant/execute`, {
        method: 'POST',
        headers: companyHeaders,
        body: JSON.stringify({
          import_id: importId,
          modifications: { destination },
        }),
      });
      return formatResponse(executeResult);
    }
    case 'solid_nest_list': {
      const qs = new URLSearchParams();
      if (args.status) qs.set('status', args.status);
      qs.set('limit', String(args.limit ?? 20));
      qs.set('offset', String(args.offset ?? 0));
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/ant/imports?${qs.toString()}`,
        { headers: companyHeaders },
      );
      return formatResponse(result);
    }
    case 'solid_nest_get': {
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/ant/imports/${encodeURIComponent(args.import_id)}`,
        { headers: companyHeaders },
      );
      return formatResponse(result);
    }
    case 'solid_nest_classify': {
      const result = await makeRequest(`${BACKEND_URL}/api/v1/cli/ant/analyze`, {
        method: 'POST',
        headers: companyHeaders,
        body: JSON.stringify({
          code: args.code,
          ...(args.format_hint ? { format_hint: args.format_hint } : {}),
        }),
      });
      return formatResponse(result);
    }
    case 'solid_nest_promote': {
      const destination = {};
      if (args.site_id) destination.site_id = args.site_id;
      if (args.subdomain) destination.subdomain = args.subdomain;
      if (args.custom_domain) destination.custom_domain = args.custom_domain;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/ant/imports/${encodeURIComponent(args.import_id)}/promote`,
        {
          method: 'POST',
          headers: companyHeaders,
          body: JSON.stringify({ destination }),
        },
      );
      return formatResponse(result);
    }
    case 'solid_nest_outcomes': {
      const qs = new URLSearchParams();
      if (args.campaign_id) qs.set('campaign_id', args.campaign_id);
      if (args.since) qs.set('since', args.since);
      qs.set('limit', String(args.limit ?? 50));
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/cli/ant/outcomes?${qs.toString()}`,
        { headers: companyHeaders },
      );
      return formatResponse(result);
    }
    default:
      return {
        content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        isError: true,
      };
  }
}
