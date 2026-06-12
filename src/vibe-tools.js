/**
 * ================================================================================
 * Vibe Engine MCP Tools
 * ================================================================================
 *
 * These tools expose the Vibe Engine to external MCP clients (Cursor, Claude
 * Desktop, etc.) so customers can modify their business configuration through
 * natural language — without source code exposure.
 *
 * Flow: analyze prompt → preview changes → apply (or rollback)
 *
 * Uses `vibe_` prefix to separate from `solid_` customer instance tools.
 * See: Owners-Manual/22-Licensing/VIBE-CODING-ARCHITECTURE.md
 * ================================================================================
 */

// Tool definitions for vibe engine operations
export const vibeTools = [
  {
    name: 'vibe_capabilities',
    description: 'Discover what vibe can create or modify for a company. Returns supported entity types (services, products, pages, workflows, etc.), supported actions, and industry-specific examples. Call this first to understand what\'s possible.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'The company/tenant ID to check capabilities for',
        },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'vibe_analyze',
    description: 'Parse a natural language prompt into a structured intent with a preview. For example: "Add a deep cleaning service for $150" returns the detected action (create), entity type (service), parsed parameters, safety check results, and a preview_id to inspect or apply the change.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'The company/tenant ID to modify',
        },
        prompt: {
          type: 'string',
          description: 'Natural language description of the change (e.g., "Add a premium consultation service for $200 per hour")',
        },
      },
      required: ['company_id', 'prompt'],
    },
  },
  {
    name: 'vibe_preview',
    description: 'View the before/after diff for a pending change. Use the preview_id returned from vibe_analyze to see exactly what will be created or modified before committing.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'The company/tenant ID',
        },
        preview_id: {
          type: 'string',
          description: 'Preview ID returned from vibe_analyze',
        },
      },
      required: ['company_id', 'preview_id'],
    },
  },
  {
    name: 'vibe_apply',
    description: 'Apply a previewed change to the business. Requires the preview_id from vibe_analyze and explicit confirmation. All changes are logged and reversible via vibe_rollback.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'The company/tenant ID',
        },
        preview_id: {
          type: 'string',
          description: 'Preview ID to apply',
        },
      },
      required: ['company_id', 'preview_id'],
    },
  },
  {
    name: 'vibe_rollback',
    description: 'Undo a previous vibe action. Restores the entity to its state before the change was applied. Use vibe_history to find the history_id.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'The company/tenant ID',
        },
        history_id: {
          type: 'number',
          description: 'History entry ID to rollback (from vibe_history)',
        },
        reason: {
          type: 'string',
          description: 'Optional reason for the rollback',
        },
      },
      required: ['company_id', 'history_id'],
    },
  },
  {
    name: 'vibe_history',
    description: 'View the history of vibe actions for a company. Shows what was created, modified, or rolled back, with timestamps and user info.',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'The company/tenant ID',
        },
        limit: {
          type: 'number',
          description: 'Max entries to return (default: 50, max: 100)',
          default: 50,
        },
        entity_type: {
          type: 'string',
          description: 'Optional: filter by entity type (service, product, page, workflow, etc.)',
        },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'vibe_generate_website',
    description: 'Generate a complete multi-page website from the company\'s KB template. Creates 5-8 pages (home, services, about, contact, FAQ + industry-specific pages) using AI infrastructure. Pages are created in draft state. Supports 30+ industry templates (plumber, dentist, restaurant, salon, gym, law firm, etc.).',
    inputSchema: {
      type: 'object',
      properties: {
        company_id: {
          type: 'number',
          description: 'The company/tenant ID to generate website for',
        },
        site_id: {
          type: 'number',
          description: 'Optional: site ID to attach pages to (from sites table)',
        },
        industry: {
          type: 'string',
          description: 'Industry code (e.g., "plumber", "dentist", "restaurant", "hair_salon", "gym", "law_firm", "nonprofit", "ecommerce", "auto_repair", "construction", "hvac", "doctor", "real_estate_agent"). Auto-detected from company if omitted.',
        },
        style: {
          type: 'string',
          enum: ['modern', 'bold', 'minimal', 'classic', 'warm'],
          description: 'Design style for the website (default: "modern")',
          default: 'modern',
        },
        pages: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional: specific page slugs to generate (e.g., ["home", "services", "contact"]). Generates all template pages if omitted.',
        },
      },
      required: ['company_id'],
    },
  },
  {
    name: 'vibe_list_templates',
    description: 'List all available website templates with their industry names and page counts. Useful for discovering which industries have dedicated site templates.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

// Tool handler implementations
export async function handleVibeTool(name, args, makeRequest, BACKEND_URL) {
  switch (name) {
    case 'vibe_capabilities': {
      const { company_id } = args;
      const params = new URLSearchParams();
      params.set('company_id', String(company_id));
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/mcp/vibe/capabilities?${params.toString()}`
      );
      return formatResponse(result);
    }

    case 'vibe_analyze': {
      const { company_id, prompt } = args;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/mcp/vibe/analyze`,
        {
          method: 'POST',
          body: JSON.stringify({ company_id, prompt }),
        }
      );
      return formatResponse(result);
    }

    case 'vibe_preview': {
      const { company_id, preview_id } = args;
      const params = new URLSearchParams();
      params.set('company_id', String(company_id));
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/mcp/vibe/preview/${encodeURIComponent(String(preview_id))}?${params.toString()}`
      );
      return formatResponse(result);
    }

    case 'vibe_apply': {
      const { company_id, preview_id } = args;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/mcp/vibe/apply`,
        {
          method: 'POST',
          body: JSON.stringify({
            company_id,
            preview_id,
            confirm: true,
          }),
        }
      );
      return formatResponse(result);
    }

    case 'vibe_rollback': {
      const { company_id, history_id, reason } = args;
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/mcp/vibe/rollback/${history_id}`,
        {
          method: 'POST',
          body: JSON.stringify({ company_id, reason }),
        }
      );
      return formatResponse(result);
    }

    case 'vibe_history': {
      const { company_id, limit = 50, entity_type } = args;
      const params = new URLSearchParams();
      params.set('company_id', String(company_id));
      params.set('limit', String(limit));
      if (entity_type) params.set('entity_type', String(entity_type));

      const result = await makeRequest(`${BACKEND_URL}/api/v1/mcp/vibe/history?${params.toString()}`);
      return formatResponse(result);
    }

    case 'vibe_generate_website': {
      const { company_id, site_id, industry, style = 'modern', pages } = args;
      const body = { company_id };
      if (site_id) body.site_id = site_id;
      if (industry) body.industry = industry;
      if (style) body.style = style;
      if (pages) body.pages = pages;

      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/mcp/vibe/generate-website`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        }
      );
      return formatResponse(result);
    }

    case 'vibe_list_templates': {
      const result = await makeRequest(
        `${BACKEND_URL}/api/v1/mcp/vibe/website-templates`
      );
      return formatResponse(result);
    }

    default:
      return null; // Not a vibe tool
  }
}

// Helper function to format response
function formatResponse(result) {
  if (!result.ok && result.error) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error: true,
            status: result.status,
            message: result.error,
          }, null, 2),
        },
      ],
      isError: true,
    };
  }

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(result.data, null, 2),
      },
    ],
  };
}
