/**
 * ================================================================================
 * Customer Instance MCP Tools
 * ================================================================================
 *
 * These tools enable Claude to customize customer instances for the $50K source
 * license model. Claude uses these to:
 * - Discover what exists in the platform
 * - Understand what's been customized
 * - Manage calendar, KB, agents, and vibe engine
 *
 * NOTE: Field, workflow, template, integration, app, and deployment tools
 * were removed 2026-03-28 — backend endpoints (/api/v1/mcp/fields, /workflows,
 * /templates, /integrations, /apps, /deploy, /logs, /errors) do not exist yet.
 * Re-add when those endpoints are implemented.
 *
 * See: Owners-Manual/22-Licensing/AI-SOFTWARE-DELIVERY-SPRINT.md
 * ================================================================================
 */

// NOTE: Discovery tools (solid_schema, solid_extensions, solid_capabilities) removed
// 2026-03-28 — backend endpoints /api/v1/mcp/schema, /extensions, /capabilities
// do not exist. They returned fake fallback data. Re-add when endpoints are built.

// Tool definitions for customer instance customization
export const customerInstanceTools = [
  // ========== HEALTH & TROUBLESHOOTING ==========
  {
    name: 'solid_health',
    description: 'Check system health and status.',
    inputSchema: {
      type: 'object',
      properties: {
        detailed: {
          type: 'boolean',
          description: 'Include detailed component health (default: false)',
          default: false,
        },
      },
    },
  },

  // ========== CALENDAR TOOLS ==========
  {
    name: 'solid_calendar_list',
    description: 'List calendar events for a tenant. Returns local and Google Calendar events in a time range.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'Company ID (required — CLI does not auto-inject)',
        },
        start_date: {
          type: 'string',
          description: 'Start date (ISO format, e.g. 2026-03-06)',
        },
        end_date: {
          type: 'string',
          description: 'End date (ISO format, e.g. 2026-03-13)',
        },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_calendar_create',
    description: 'Create a calendar event for a tenant. Creates locally and optionally syncs to Google Calendar.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'Company ID (required)',
        },
        title: {
          type: 'string',
          description: 'Event title',
        },
        start_time: {
          type: 'string',
          description: 'Start time (ISO format, e.g. 2026-03-06T10:00:00)',
        },
        end_time: {
          type: 'string',
          description: 'End time (ISO format, e.g. 2026-03-06T11:00:00)',
        },
        description: {
          type: 'string',
          description: 'Event description (optional)',
        },
        location: {
          type: 'string',
          description: 'Event location (optional)',
        },
      },
      required: ['company_id', 'title', 'start_time', 'end_time'],
    },
  },

  // ========== KB TOOLS ==========
  {
    name: 'solid_kb_list',
    description: 'List knowledge base entries for a tenant. Returns company-level KB entries with categories and tags.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'Company ID (required — CLI does not auto-inject)',
        },
        category: {
          type: 'string',
          description: 'Filter by category (optional)',
        },
        limit: {
          type: 'number',
          description: 'Max entries to return (default: 50)',
          default: 50,
        },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'solid_kb_search',
    description: 'Search the knowledge base for a tenant using semantic + keyword search.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'Company ID (required)',
        },
        query: {
          type: 'string',
          description: 'Search query',
        },
        limit: {
          type: 'number',
          description: 'Max results (default: 10)',
          default: 10,
        },
      },
      required: ['company_id', 'query'],
    },
  },

  // ========== AGENT KB SCOPE TOOLS ==========
  {
    name: 'solid_agent_kb_scope',
    description: 'Get or set an agent\'s KB (knowledge base) access scope. Controls which KB categories/tags the agent can access.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'Company ID (required)',
        },
        agent_id: {
          type: 'number',
          description: 'Agent ID (required)',
        },
        action: {
          type: 'string',
          enum: ['get', 'set'],
          description: '"get" to list current scopes, "set" to add/update a scope',
        },
        scope_type: {
          type: 'string',
          enum: ['category', 'tag', 'subcategory', 'all'],
          description: 'Scope type (required for "set" action)',
        },
        scope_value: {
          type: 'string',
          description: 'Scope value — the category/tag name (required for "set" unless scope_type is "all")',
        },
        priority: {
          type: 'number',
          description: 'Priority (higher = more important, default: 10)',
          default: 10,
        },
      },
      required: ['company_id', 'agent_id', 'action'],
    },
  },

  // ========== GOOGLE WORKSPACE STATUS ==========
  {
    name: 'solid_google_workspace_status',
    description: 'Check Google Workspace connection status for a tenant. Shows Gmail, Calendar, and Drive connection state.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'Company ID (required)',
        },
      },
      required: ['company_id'],
    },
  },

  // ========== VIBE ENGINE ==========
  {
    name: 'solid_vibe',
    description: 'Execute a vibe command — natural language business modifications. Analyzes the prompt, shows a preview, and applies changes. Supports: services, products, pages, forms, KB, agents, calendar events, workflows, pricing, brand voice, apps, websites.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'Company ID (required)',
        },
        prompt: {
          type: 'string',
          description: 'Natural language prompt (e.g. "Add a deep cleaning service for $150", "Schedule a team meeting tomorrow at 2pm", "Give Sarah access to only plumbing KB")',
        },
        auto_apply: {
          type: 'boolean',
          description: 'If true, apply changes immediately without preview step (default: false)',
        },
      },
      required: ['company_id', 'prompt'],
    },
  },
];

// Tool handler implementations
export async function handleCustomerInstanceTool(name, args, makeRequest, BACKEND_URL) {
  switch (name) {
    // ========== HEALTH ==========
    case 'solid_health': {
      const { detailed = false } = args;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/healthcheck/${detailed ? 'full' : 'quick'}`
      );
      return formatResponse(result.data);
    }

    // ========== CALENDAR ==========
    case 'solid_calendar_list': {
      const { company_id, start_date, end_date } = args;
      const params = new URLSearchParams();
      if (start_date) params.set('start_date', start_date);
      if (end_date) params.set('end_date', end_date);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/schedule/calendar/events${qs}`,
        { headers: { 'X-Company-ID': String(company_id) } }
      );
      return formatResponse(result.data);
    }

    case 'solid_calendar_create': {
      const { company_id, title, start_time, end_time, description, location } = args;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/schedule/calendar/events`,
        {
          method: 'POST',
          headers: { 'X-Company-ID': String(company_id) },
          body: JSON.stringify({ title, start_time, end_time, description, location }),
        }
      );
      return formatResponse(result.data);
    }

    // ========== KB ==========
    case 'solid_kb_list': {
      const { company_id, category, limit = 50 } = args;
      const params = new URLSearchParams({ limit: String(limit) });
      if (category) params.set('category', category);
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/kb/company?${params.toString()}`,
        { headers: { 'X-Company-ID': String(company_id) } }
      );
      return formatResponse(result.data);
    }

    case 'solid_kb_search': {
      const { company_id, query, limit = 10 } = args;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/kb/search`,
        {
          method: 'POST',
          headers: { 'X-Company-ID': String(company_id) },
          body: JSON.stringify({ query, limit, scope: 'internal' }),
        }
      );
      return formatResponse(result.data);
    }

    // ========== AGENT KB SCOPE ==========
    case 'solid_agent_kb_scope': {
      const { company_id, agent_id, action, scope_type, scope_value, priority = 10 } = args;
      if (action === 'get') {
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/agents/${agent_id}/context?context_type=kb_scope`,
          { headers: { 'X-Company-ID': String(company_id) } }
        );
        return formatResponse(result.data);
      }
      // action === 'set'
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/agents/${agent_id}/context`,
        {
          method: 'POST',
          headers: { 'X-Company-ID': String(company_id) },
          body: JSON.stringify({
            context_type: 'kb_scope',
            context_key: `${scope_type}:${scope_value || 'all'}`,
            context_value: { scope_type, scope_value: scope_value || '*', priority },
            priority,
          }),
        }
      );
      return formatResponse(result.data);
    }

    // ========== GOOGLE WORKSPACE STATUS ==========
    case 'solid_google_workspace_status': {
      const { company_id } = args;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/communications/email/config`,
        { headers: { 'X-Company-ID': String(company_id) } }
      );
      const config = result.data || {};
      return formatResponse({
        company_id,
        google_connected: config.google_connected || false,
        google_email: config.google_email || null,
        microsoft_connected: config.microsoft_connected || false,
        microsoft_email: config.microsoft_email || null,
        email_provider: config.provider || 'unknown',
        from_email: config.from_email || null,
      });
    }

    // ========== VIBE ENGINE ==========
    case 'solid_vibe': {
      const { company_id, prompt, auto_apply = false } = args;

      // Step 1: Analyze the prompt
      const analysis = await makeRequest(
        `${BACKEND_URL}/api/v1/vibe/analyze`,
        {
          method: 'POST',
          headers: {
            'X-Company-ID': String(company_id),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ prompt }),
        }
      );

      if (!auto_apply || !analysis.data) {
        return formatResponse({
          step: 'preview',
          analysis: analysis.data,
          message: 'Review the analysis above. Use auto_apply=true to apply immediately, or call the /vibe/apply endpoint.',
        });
      }

      // Step 2: Apply if auto_apply
      const applyResult = await makeRequest(
        `${BACKEND_URL}/api/v1/vibe/apply`,
        {
          method: 'POST',
          headers: {
            'X-Company-ID': String(company_id),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            prompt,
            intent: analysis.data?.intent,
            entity_type: analysis.data?.entity_type,
            params: analysis.data?.params,
          }),
        }
      );

      return formatResponse({
        step: 'applied',
        analysis: analysis.data,
        result: applyResult.data,
      });
    }

    default:
      return null; // Not a customer instance tool
  }
}

// Helper function to format response
function formatResponse(data) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

// NOTE: Fallback functions for schema/extensions/capabilities removed 2026-03-28.
// They returned fake data. Re-add when real /api/v1/mcp/* endpoints exist.
/* REMOVED:
  const schemas = {
    contacts: {
      entity: 'contacts',
      description: 'Customer contacts and leads',
      fields: [
        { name: 'id', type: 'integer', required: true },
        { name: 'first_name', type: 'text', required: true },
        { name: 'last_name', type: 'text', required: true },
        { name: 'email', type: 'email', required: false },
        { name: 'phone', type: 'phone', required: false },
        { name: 'company_name', type: 'text', required: false },
        { name: 'lead_score', type: 'number', required: false },
        { name: 'tags', type: 'multi_select', required: false },
        { name: 'created_at', type: 'datetime', required: true },
      ],
      custom_fields_allowed: true,
    },
    orders: {
      entity: 'orders',
      description: 'Customer orders and transactions',
      fields: [
        { name: 'id', type: 'integer', required: true },
        { name: 'contact_id', type: 'integer', required: true, references: 'contacts' },
        { name: 'status', type: 'select', required: true, options: ['pending', 'processing', 'completed', 'cancelled'] },
        { name: 'total', type: 'currency', required: true },
        { name: 'items', type: 'array', required: true },
        { name: 'notes', type: 'textarea', required: false },
      ],
      custom_fields_allowed: true,
    },
    products: {
      entity: 'products',
      description: 'Products and inventory',
      fields: [
        { name: 'id', type: 'integer', required: true },
        { name: 'name', type: 'text', required: true },
        { name: 'sku', type: 'text', required: false },
        { name: 'price', type: 'currency', required: true },
        { name: 'quantity', type: 'number', required: false },
        { name: 'category', type: 'select', required: false },
      ],
      custom_fields_allowed: true,
    },
    services: {
      entity: 'services',
      description: 'Bookable services',
      fields: [
        { name: 'id', type: 'integer', required: true },
        { name: 'name', type: 'text', required: true },
        { name: 'duration', type: 'number', required: true },
        { name: 'price', type: 'currency', required: true },
        { name: 'description', type: 'textarea', required: false },
      ],
      custom_fields_allowed: true,
    },
    appointments: {
      entity: 'appointments',
      description: 'Scheduled appointments',
      fields: [
        { name: 'id', type: 'integer', required: true },
        { name: 'contact_id', type: 'integer', required: true, references: 'contacts' },
        { name: 'service_id', type: 'integer', required: false, references: 'services' },
        { name: 'start_time', type: 'datetime', required: true },
        { name: 'end_time', type: 'datetime', required: true },
        { name: 'status', type: 'select', required: true, options: ['scheduled', 'confirmed', 'completed', 'cancelled', 'no_show'] },
      ],
      custom_fields_allowed: true,
    },
  };

  if (entityType && schemas[entityType]) {
    return schemas[entityType];
  }

  return {
    available_entities: Object.keys(schemas),
    entities: schemas,
    note: 'Use entity_type parameter to get detailed schema for a specific entity',
  };
}

// Fallback extensions
function getExtensionsFallback(type) {
  return {
    custom_fields: [],
    workflows: [],
    templates: [],
    integrations: [],
    apps: [],
    note: 'No extensions configured yet.',
  };
}

// Fallback capabilities
function getCapabilitiesFallback(category) {
  return {
    fields: {
      supported_types: ['text', 'number', 'currency', 'date', 'datetime', 'boolean', 'select', 'multi_select', 'email', 'phone', 'url', 'textarea'],
      entities_supporting_custom_fields: ['contacts', 'orders', 'products', 'services', 'appointments', 'invoices'],
    },
    workflows: {
      triggers: {
        event: ['contact.created', 'contact.updated', 'order.created', 'order.completed', 'appointment.booked', 'appointment.completed', 'payment.received'],
        schedule: 'Cron expressions (e.g., "0 9 * * 1" for Monday 9 AM)',
        manual: 'Triggered by user action',
      },
      actions: ['send_email', 'send_sms', 'create_task', 'update_record', 'notify_user', 'webhook', 'wait'],
    },
    templates: {
      types: ['email', 'sms', 'pdf', 'notification'],
      variables: '{{contact.first_name}}, {{order.total}}, {{company.name}}, etc.',
    },
    integrations: {
      available: ['quickbooks', 'stripe', 'google_calendar', 'google_sheets', 'mailchimp', 'twilio', 'zapier', 'webhook'],
    },
    apps: {
      types: ['calculator', 'form', 'report', 'tool', 'workflow'],
    },
  };
}
*/
