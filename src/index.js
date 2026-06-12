#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import fetch from 'node-fetch';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';
import { customerInstanceTools, handleCustomerInstanceTool } from './customer-instance-tools.js';
import { vibeTools, handleVibeTool } from './vibe-tools.js';
import { docsTools, handleDocsTool } from './docs-tools.js';
import { skbTools, handleSkbTool } from './skb-tools.js';
import { cliVerbTools, handleCliVerbTool } from './cli-verb-tools.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables from .env file
const envPath = join(__dirname, '..', '.env');
const envContent = readFileSync(envPath, 'utf-8');
const env = {};
envContent.split('\n').forEach(line => {
  const match = line.match(/^([^=# ]+)=(.*)$/);
  if (match) {
    env[match[1]] = match[2].trim();
  }
});

const BACKEND_URL = env.BACKEND_URL || 'http://localhost:8090';
const SUPER_ADMIN_URL = env.SUPER_ADMIN_URL || 'http://localhost:8080';
const AGENTS_URL = env.AGENTS_URL || 'http://localhost:8091';
const MCP_API_KEY = env.MCP_API_KEY || '';

// Helper function to make API calls
async function makeRequest(url, options = {}) {
  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(MCP_API_KEY && { 'X-API-Key': MCP_API_KEY }),
        ...options.headers,
      },
    });

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }

    return {
      status: response.status,
      ok: response.ok,
      data,
    };
  } catch (error) {
    return {
      status: 0,
      ok: false,
      error: error.message,
    };
  }
}

// Create server instance
const server = new Server(
  {
    name: 'solid-devops-mcp',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      // ========== TENANT MANAGEMENT ==========
      {
        name: 'list_all_tenants',
        description: 'List all tenant companies in the system with stats (thousands of customers)',
        inputSchema: {
          type: 'object',
          properties: {
            limit: {
              type: 'number',
              description: 'Max number of tenants to return (default: 100)',
              default: 100,
            },
            offset: {
              type: 'number',
              description: 'Offset for pagination',
              default: 0,
            },
          },
        },
      },
      {
        name: 'get_tenant_details',
        description: 'Get detailed information about a specific tenant/company',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: {
              type: 'number',
              description: 'The company/tenant ID',
            },
          },
          required: ['company_id'],
        },
      },
      {
        name: 'get_platform_analytics',
        description: 'Get platform-wide analytics across all tenants',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },

      // ========== SYSTEM HEALTH ==========
      {
        name: 'check_all_services_health',
        description: 'Check health status of all Solid services (Backend, Agents, Docker)',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'check_docker_containers',
        description: 'Check status of all Docker containers (PostgreSQL, Redis, Backend)',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },

      // ========== TENANT-SPECIFIC MONITORING ==========
      {
        name: 'get_tenant_agents',
        description: 'Get all AI agents for a specific tenant with their status',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: {
              type: 'number',
              description: 'The company/tenant ID',
            },
          },
          required: ['company_id'],
        },
      },
      {
        name: 'get_tenant_agent_messages',
        description: 'Get inter-agent communication messages for a tenant',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: {
              type: 'number',
              description: 'The company/tenant ID',
            },
            limit: {
              type: 'number',
              description: 'Max messages to return',
              default: 50,
            },
          },
          required: ['company_id'],
        },
      },
      {
        name: 'get_tenant_products',
        description: 'Get products/inventory for a specific tenant',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: {
              type: 'number',
              description: 'The company/tenant ID',
            },
            limit: {
              type: 'number',
              description: 'Max products to return',
              default: 50,
            },
          },
          required: ['company_id'],
        },
      },
      {
        name: 'get_tenant_token_usage',
        description: 'Get AI token usage and billing for a specific tenant',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: {
              type: 'number',
              description: 'The company/tenant ID',
            },
          },
          required: ['company_id'],
        },
      },

      // ========== ERROR MONITORING ==========
      {
        name: 'list_recent_errors',
        description: 'List recent errors across all tenants or specific tenant',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: {
              type: 'number',
              description: 'Optional: Filter by specific tenant',
            },
            severity: {
              type: 'string',
              enum: ['critical', 'error', 'warning', 'info'],
              description: 'Filter by severity level',
            },
            limit: {
              type: 'number',
              description: 'Max errors to return',
              default: 50,
            },
          },
        },
      },
      {
        name: 'get_error_details',
        description: 'Get detailed information about a specific error',
        inputSchema: {
          type: 'object',
          properties: {
            error_id: {
              type: 'number',
              description: 'The error ID',
            },
          },
          required: ['error_id'],
        },
      },
      {
        name: 'resolve_error',
        description: 'Mark an error as resolved',
        inputSchema: {
          type: 'object',
          properties: {
            error_id: {
              type: 'number',
              description: 'The error ID',
            },
            resolution_notes: {
              type: 'string',
              description: 'Notes about how the error was resolved',
            },
          },
          required: ['error_id'],
        },
      },

      // NOTE: Performance monitoring tools removed 2026-03-28 — backend
      // endpoints /api/v1/performance/* do not exist yet.

      // ========== TENANT PROVISIONING ==========
      {
        name: 'provision_new_tenant',
        description: 'Provision a new tenant/company in the system',
        inputSchema: {
          type: 'object',
          properties: {
            company_name: {
              type: 'string',
              description: 'Company name',
            },
            owner_email: {
              type: 'string',
              description: 'Owner email address',
            },
            plan: {
              type: 'string',
              enum: ['starter', 'builder', 'professional', 'enterprise'],
              description: 'Subscription plan',
              default: 'starter',
            },
            demo_mode: {
              type: 'boolean',
              description: 'Enable demo mode with sample data',
              default: false,
            },
          },
          required: ['company_name', 'owner_email'],
        },
      },

      // ========== BULK OPERATIONS ==========
      {
        name: 'bulk_check_tenant_health',
        description: 'Check health of multiple tenants at once',
        inputSchema: {
          type: 'object',
          properties: {
            company_ids: {
              type: 'array',
              items: {
                type: 'number',
              },
              description: 'Array of company IDs to check',
            },
          },
          required: ['company_ids'],
        },
      },
      {
        name: 'search_tenants',
        description: 'Search for tenants by name, email, or other criteria',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query (company name, email, etc.)',
            },
            limit: {
              type: 'number',
              description: 'Max results to return',
              default: 50,
            },
          },
          required: ['query'],
        },
      },

      // ========== AI CONTEXT ==========
      {
        name: 'get_company_context',
        description: 'Get the full AI context package for a company — includes business details, KB, pages, services, products, agents, and CLI commands. Use this when you need to understand what a company is and how to work with it.',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: {
              type: 'number',
              description: 'The company/tenant ID to get context for',
            },
            format: {
              type: 'string',
              enum: ['markdown', 'json'],
              description: 'Output format (default: markdown)',
              default: 'markdown',
            },
            minimal: {
              type: 'boolean',
              description: 'If true, omits CLI command reference for a more compact output',
              default: false,
            },
          },
          required: ['company_id'],
        },
      },

      // ========== VOICE OPERATIONS ==========
      // Per-tenant voice health + diagnose + outbound dispatch. Matches
      // the verbs ADA herself can call (services/ada_tool_dispatcher.py)
      // and the CLI `solid voice ...` family. All bind company_id from
      // the MCP auth token, NOT from arguments — same rule as ADA.
      // See Owners-Manual/42-UVX-User-Voice-Experience/13-ADA-OUTBOUND-DISPATCH.md.
      {
        name: 'voice_health',
        description: 'Per-tenant voice readiness audit. Checks that the company has a phone number, a voice-capable agent, KB, consent flow, and no recent broken-session signatures. Use to diagnose "calls just don\'t work" reports.',
        inputSchema: {
          type: 'object',
          properties: {
            company_id: { type: 'number', description: 'Tenant company ID to audit.' },
          },
          required: ['company_id'],
        },
      },
      {
        name: 'voice_diagnose',
        description: 'Per-call event timeline + verdict (session config, response.done counts, barge-ins, cache hit rate, idle reason). Use when a single call sounded wrong.',
        inputSchema: {
          type: 'object',
          properties: {
            call_id: { type: 'number', description: 'voice_calls.id of the call to diagnose.' },
          },
          required: ['call_id'],
        },
      },
      {
        name: 'voice_outbound_call',
        description: 'Dispatch a Solid# agent (Sarah for customer service, Marcus for marketing, etc.) to place an outbound voice call to a CRM contact. Routes through the same ADA dispatch boundary — consent/DNC/time-window/role gates all run. `confirm` MUST be true (the MCP equivalent of clicking Confirm in the dashboard).',
        inputSchema: {
          type: 'object',
          properties: {
            contact_id: { type: 'number', description: 'CRM contact ID owned by this company.' },
            intent: { type: 'string', description: 'One-sentence purpose of the call.' },
            agent_type: { type: 'string', description: 'Which agent should make the call (default customer_service).', default: 'customer_service' },
            confirm: { type: 'boolean', description: 'Required: must be true to actually dispatch.', default: false },
          },
          required: ['contact_id', 'intent'],
        },
      },
      {
        name: 'voice_send_sms',
        description: 'Send an outbound SMS to a CRM contact. STOP language is auto-appended for TCPA. Same dispatch boundary as voice_outbound_call.',
        inputSchema: {
          type: 'object',
          properties: {
            contact_id: { type: 'number', description: 'CRM contact ID owned by this company.' },
            message: { type: 'string', description: 'SMS body. Max 1000 chars.' },
            intent: { type: 'string', description: 'Optional one-sentence reason for the message.' },
            confirm: { type: 'boolean', description: 'Required: must be true to actually send.', default: false },
          },
          required: ['contact_id', 'message'],
        },
      },

      // ========== KB WRITES ==========
      {
        name: 'kb_entry_create',
        description: 'Create a new KB article (FAQ / policy / procedure). status defaults to "draft". Requires confirm=true to actually save.',
        inputSchema: {
          type: 'object',
          properties: {
            title:       { type: 'string', description: 'Headline.' },
            content:     { type: 'string', description: 'Full body (markdown ok).' },
            category_id: { type: 'number', description: 'kb_categories.id.' },
            excerpt:     { type: 'string', description: 'Optional summary.' },
            status:      { type: 'string', enum: ['draft', 'published'], description: 'Default draft.' },
            confirm:     { type: 'boolean', description: 'Required: true to actually create.', default: false },
          },
          required: ['title', 'content', 'category_id'],
        },
      },
      {
        name: 'kb_entry_update',
        description: 'Update an existing KB article. Pass only the fields to change. status="archived" retires the entry. Requires confirm=true.',
        inputSchema: {
          type: 'object',
          properties: {
            article_id: { type: 'number' },
            title:      { type: 'string' },
            content:    { type: 'string' },
            excerpt:    { type: 'string' },
            status:     { type: 'string', enum: ['draft', 'published', 'archived'] },
            confirm:    { type: 'boolean', default: false },
          },
          required: ['article_id'],
        },
      },

      // ========== GOOGLE WORKSPACE ==========
      {
        name: 'google_calendar_event_create',
        description: 'Create an event on the user\'s primary Google Calendar. Times are ISO-8601 with timezone. Requires Google to be linked AND confirm=true.',
        inputSchema: {
          type: 'object',
          properties: {
            title:          { type: 'string' },
            start_time:     { type: 'string', description: 'ISO-8601 with tz.' },
            end_time:       { type: 'string', description: 'ISO-8601 with tz.' },
            description:    { type: 'string' },
            location:       { type: 'string' },
            attendees:      { type: 'array', items: { type: 'string' } },
            with_meet_link: { type: 'boolean', default: false },
            confirm:        { type: 'boolean', default: false },
          },
          required: ['title', 'start_time', 'end_time'],
        },
      },
      {
        name: 'google_gmail_send',
        description: 'Send plain-text email from the user\'s connected Gmail. For branded transactional mail use email_send instead. Requires confirm=true.',
        inputSchema: {
          type: 'object',
          properties: {
            to:      { type: 'string' },
            subject: { type: 'string' },
            body:    { type: 'string' },
            cc:      { type: 'string' },
            confirm: { type: 'boolean', default: false },
          },
          required: ['to', 'subject', 'body'],
        },
      },

      // ========== CRM WRITES ==========
      {
        name: 'crm_lead_promote',
        description: 'Promote a lead_submission to a CRM contact. Copies name/email/phone and back-links lead.contact_id. Requires confirm=true.',
        inputSchema: {
          type: 'object',
          properties: {
            lead_id: { type: 'number' },
            confirm: { type: 'boolean', default: false },
          },
          required: ['lead_id'],
        },
      },
      {
        name: 'crm_deal_create',
        description: 'Create a deal in the CRM pipeline. Requires confirm=true.',
        inputSchema: {
          type: 'object',
          properties: {
            title:        { type: 'string' },
            contact_id:   { type: 'number' },
            amount_cents: { type: 'number' },
            stage:        { type: 'string', enum: ['new', 'qualified', 'proposal_sent', 'negotiation', 'won', 'lost'] },
            notes:        { type: 'string' },
            confirm:      { type: 'boolean', default: false },
          },
          required: ['title', 'contact_id'],
        },
      },
      {
        name: 'crm_deal_advance',
        description: 'Move a deal forward one stage. Refuses to skip stages. Requires confirm=true.',
        inputSchema: {
          type: 'object',
          properties: {
            deal_id:  { type: 'number' },
            to_stage: { type: 'string', enum: ['new', 'qualified', 'proposal_sent', 'negotiation', 'won'] },
            confirm:  { type: 'boolean', default: false },
          },
          required: ['deal_id', 'to_stage'],
        },
      },

      // ========== APPOINTMENT (calendar) ==========
      {
        name: 'appointment_book',
        description: 'Book an appointment on the internal company calendar. Requires confirm=true.',
        inputSchema: {
          type: 'object',
          properties: {
            title:       { type: 'string' },
            start_time:  { type: 'string', description: 'ISO-8601.' },
            end_time:    { type: 'string', description: 'ISO-8601.' },
            customer_id: { type: 'number' },
            staff_id:    { type: 'number' },
            location:    { type: 'string' },
            description: { type: 'string' },
            confirm:     { type: 'boolean', default: false },
          },
          required: ['title', 'start_time', 'end_time'],
        },
      },

      // ========== EMAIL (transactional) ==========
      {
        name: 'email_send',
        description: 'Send a transactional email through the company\'s configured provider (SendGrid / Mailgun / Postmark). For Gmail-from-user use google_gmail_send.',
        inputSchema: {
          type: 'object',
          properties: {
            to:          { type: 'array', items: { type: 'string' }, description: 'Up to 5 recipients.' },
            subject:     { type: 'string' },
            body:        { type: 'string' },
            body_type:   { type: 'string', enum: ['html', 'text'], default: 'text' },
            sender_name: { type: 'string' },
            reply_to:    { type: 'string' },
            confirm:     { type: 'boolean', default: false },
          },
          required: ['to', 'subject', 'body'],
        },
      },

      // NOTE: execute_raw_query removed 2026-03-28 — was a stub (no backend endpoint).

      // ========== CUSTOMER INSTANCE TOOLS ==========
      // Tools for customizing customer instances ($50K source license model)
      ...customerInstanceTools,

      // ========== VIBE ENGINE TOOLS ==========
      // AI-powered business configuration via natural language
      ...vibeTools,

      // ========== DOCUMENTATION TOOLS ==========
      // Search and read Owners Manual docs via MCP
      ...docsTools,

      // ========== SKB (SOLID KNOWLEDGE BASE) TOOLS ==========
      // Internal coaching brain — tier × industry × feature-state
      ...skbTools,

      // ========== CLI VERBS (T11.4 — Agency-AI Mode) ==========
      // Every `solid` CLI verb an agency-AI agent is likely to need,
      // exposed as native MCP tools. `solid_context` should ALWAYS be
      // the first tool called for a new target company (returns the
      // T10 lock map + T12 draft state + tool manifest).
      ...cliVerbTools,
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      // ========== TENANT MANAGEMENT ==========
      case 'list_all_tenants': {
        const { limit = 100, offset = 0 } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/superadmin/companies?limit=${limit}&offset=${offset}`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                total_tenants: Array.isArray(result.data) ? result.data.length : 0,
                tenants: result.data,
              }, null, 2),
            },
          ],
        };
      }

      case 'get_tenant_details': {
        const { company_id } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/superadmin/companies/${company_id}`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      case 'get_platform_analytics': {
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/superadmin/analytics`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      // ========== SYSTEM HEALTH ==========
      case 'check_all_services_health': {
        const services = [
          { name: 'Backend', url: BACKEND_URL, healthPath: '/' },
          { name: 'Agents', url: AGENTS_URL, healthPath: '/health' },
        ];

        const results = await Promise.all(
          services.map(async (service) => {
            const result = await makeRequest(`${service.url}${service.healthPath}`);
            return {
              service: service.name,
              url: service.url,
              status: result.ok ? 'healthy' : 'unhealthy',
              statusCode: result.status,
              response: result.data,
            };
          })
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2),
            },
          ],
        };
      }

      case 'check_docker_containers': {
        const containers = ['solid-postgres', 'solid-redis', 'solid-backend'];
        const results = [];

        for (const container of containers) {
          try {
            const { execSync } = await import('child_process');
            const output = execSync(
              `docker inspect ${container} --format='{{.State.Status}} {{.State.Health.Status}}' 2>&1 || echo "not_found"`,
              { encoding: 'utf-8' }
            );
            results.push({
              container,
              status: output.trim(),
            });
          } catch (error) {
            results.push({
              container,
              status: 'error',
              error: error.message,
            });
          }
        }

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2),
            },
          ],
        };
      }

      // ========== TENANT-SPECIFIC MONITORING ==========
      case 'get_tenant_agents': {
        const { company_id } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/agents?company_id=${company_id}`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      case 'get_tenant_agent_messages': {
        const { company_id, limit = 50 } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/agents/messages?company_id=${company_id}&limit=${limit}`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      case 'get_tenant_products': {
        const { company_id, limit = 50 } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/products?company_id=${company_id}&limit=${limit}`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      case 'get_tenant_token_usage': {
        const { company_id } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/tokens/analytics?company_id=${company_id}&period=30d`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      // ========== ERROR MONITORING ==========
      case 'list_recent_errors': {
        const { company_id, severity, limit = 50 } = args;
        let url = `${BACKEND_URL}/api/v1/superadmin/errors?limit=${limit}`;
        if (company_id) url += `&company_id=${company_id}`;
        if (severity) url += `&severity=${severity}`;

        const result = await makeRequest(url);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      case 'get_error_details': {
        const { error_id } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/superadmin/errors/${error_id}`
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      case 'resolve_error': {
        const { error_id, resolution_notes } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/superadmin/errors/${error_id}/resolve`,
          {
            method: 'POST',
            body: JSON.stringify({ resolution_notes }),
          }
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      // ========== TENANT PROVISIONING ==========
      case 'provision_new_tenant': {
        const { company_name, owner_email, plan = 'starter', demo_mode = false } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/superadmin/provision`,
          {
            method: 'POST',
            body: JSON.stringify({
              company_name,
              owner_email,
              plan,
              demo_mode,
            }),
          }
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }

      // ========== BULK OPERATIONS ==========
      case 'bulk_check_tenant_health': {
        const { company_ids } = args;

        const results = await Promise.all(
          company_ids.map(async (company_id) => {
            const [agentsRes, productsRes, errorsRes] = await Promise.all([
              makeRequest(`${BACKEND_URL}/api/v1/agents?company_id=${company_id}`),
              makeRequest(`${BACKEND_URL}/api/v1/products?company_id=${company_id}&limit=1`),
              makeRequest(`${BACKEND_URL}/api/v1/superadmin/errors?company_id=${company_id}&limit=5`),
            ]);

            const agents = Array.isArray(agentsRes.data) ? agentsRes.data : [];
            const activeAgents = agents.filter(a => a.status === 'active').length;
            const errors = Array.isArray(errorsRes.data) ? errorsRes.data.length : 0;

            return {
              company_id,
              health_status: errors > 10 ? 'unhealthy' : errors > 3 ? 'warning' : 'healthy',
              active_agents: activeAgents,
              total_agents: agents.length,
              recent_errors: errors,
              has_products: productsRes.ok,
            };
          })
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(results, null, 2),
            },
          ],
        };
      }

      case 'search_tenants': {
        const { query, limit = 50 } = args;

        // Get all tenants and filter client-side for now
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/superadmin/companies?limit=${limit * 2}`
        );

        if (Array.isArray(result.data)) {
          const filtered = result.data.filter(company =>
            company.name?.toLowerCase().includes(query.toLowerCase()) ||
            company.slug?.toLowerCase().includes(query.toLowerCase()) ||
            company.id?.toString() === query
          ).slice(0, limit);

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  query,
                  results_count: filtered.length,
                  results: filtered,
                }, null, 2),
              },
            ],
          };
        }

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: 'Failed to search tenants', result: result.data }, null, 2),
            },
          ],
        };
      }

      // ========== VOICE OPERATIONS ==========
      case 'voice_health': {
        const { company_id } = args;
        const result = await makeRequest(`${BACKEND_URL}/api/v1/voice/health/${company_id}`);
        return { content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }] };
      }

      case 'voice_diagnose': {
        const { call_id } = args;
        const result = await makeRequest(`${BACKEND_URL}/api/v1/voice/diagnose/${call_id}`);
        return { content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }] };
      }

      case 'voice_outbound_call': {
        const { contact_id, intent, agent_type = 'customer_service', confirm = false } = args;
        if (!confirm) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                ok: false,
                error: { reason: 'confirmation_required', message: 'Pass confirm:true to actually place the call.' },
              }, null, 2),
            }],
          };
        }
        const result = await makeRequest(`${BACKEND_URL}/api/v1/ada/cli-dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            verb: 'voice_outbound_call',
            args: { contact_id, intent, agent_type },
            confirm: true,
          }),
        });
        return { content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }] };
      }

      case 'voice_send_sms': {
        const { contact_id, message, intent, confirm = false } = args;
        if (!confirm) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                ok: false,
                error: { reason: 'confirmation_required', message: 'Pass confirm:true to actually send the SMS.' },
              }, null, 2),
            }],
          };
        }
        const result = await makeRequest(`${BACKEND_URL}/api/v1/ada/cli-dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            verb: 'sms_send',
            args: { contact_id, message, intent },
            confirm: true,
          }),
        });
        return { content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }] };
      }

      // ========== Generic dispatch helper (used by KB / Google / CRM tools) ==========
      // Every write-side MCP tool below requires confirm=true and forwards
      // to /api/v1/ada/cli-dispatch with the right verb name. Reads share
      // the same shape (confirm has no effect but is harmless).
      case 'kb_entry_create':
      case 'kb_entry_update':
      case 'google_calendar_event_create':
      case 'google_gmail_send':
      case 'crm_lead_promote':
      case 'crm_deal_create':
      case 'crm_deal_advance':
      case 'appointment_book':
      case 'email_send': {
        const { confirm = false, ...rest } = args;
        if (!confirm) {
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                ok: false,
                error: {
                  reason: 'confirmation_required',
                  message: `Pass confirm:true to actually run ${name}.`,
                },
              }, null, 2),
            }],
          };
        }
        const result = await makeRequest(`${BACKEND_URL}/api/v1/ada/cli-dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            verb: name,        // tool name matches the verb name 1:1
            args: rest,
            confirm: true,
          }),
        });
        return { content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }] };
      }

      // ========== AI CONTEXT ==========
      case 'get_company_context': {
        const { company_id, format = 'markdown', minimal = false } = args;
        const result = await makeRequest(
          `${BACKEND_URL}/api/v1/cli/context?format=${format}&minimal=${minimal}`,
          {
            headers: {
              'X-Company-ID': String(company_id),
            },
          }
        );
        if (!result.ok) {
          return {
            content: [{ type: 'text', text: `Failed to get context for company ${company_id}: ${JSON.stringify(result.data)}` }],
          };
        }
        // For markdown format, extract the content field
        const output = format === 'json'
          ? JSON.stringify(result.data, null, 2)
          : (result.data.content || JSON.stringify(result.data, null, 2));
        return {
          content: [{ type: 'text', text: output }],
        };
      }

      default: {
        // Check if it's a customer instance tool
        const customerResult = await handleCustomerInstanceTool(name, args, makeRequest, BACKEND_URL);
        if (customerResult) {
          return customerResult;
        }

        // Check if it's a vibe engine tool
        const vibeResult = await handleVibeTool(name, args, makeRequest, BACKEND_URL);
        if (vibeResult) {
          return vibeResult;
        }

        // Check if it's a documentation tool
        const docsResult = await handleDocsTool(name, args);
        if (docsResult) {
          return docsResult;
        }

        // Check if it's an SKB tool
        if (name.startsWith('skb_')) {
          const skbResult = await handleSkbTool(name, args);
          return {
            content: [{ type: 'text', text: skbResult }],
          };
        }

        // T11.4 — every solid_* CLI verb tool.
        if (name.startsWith('solid_')) {
          return await handleCliVerbTool(name, args, makeRequest, BACKEND_URL);
        }

        throw new Error(`Unknown tool: ${name}`);
      }
    }
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: process.env.NODE_ENV === 'development'
            ? `Error: ${error.message}\nStack: ${error.stack}`
            : `Error: ${error.message}`,
        },
      ],
      isError: true,
    };
  }
});

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Solid Multi-Tenant DevOps MCP Server running on stdio');
  console.error(`Connected to: ${BACKEND_URL}`);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
