import { z } from 'zod';
import { get, post, mcpRequestContext } from '../client.js';
import { ok, err } from '../schemas/common.js';

const verificationAddress = z.string().trim().min(1).max(320);
const force = z.boolean().optional().describe('Recheck even if a recent result is cached.');
const verificationBatch = {
  lead_ids: z.array(z.number().int().positive()).min(1).max(20000).optional(),
  emails: z.array(verificationAddress).min(1).max(20000).optional(),
  all_leads: z.boolean().optional(),
  force,
};
const verificationDescription = 'Queue a verification job for existing workspace leads. Choose exactly one of lead_ids, emails, or all_leads=true. Checks format, domain routing, suppression and recent delivery records without sending mail. Use email_verification_status with the returned id to read results.';

async function queueVerification({ lead_ids, emails, all_leads, force }) {
  if ([lead_ids !== undefined, emails !== undefined, all_leads === true].filter(Boolean).length !== 1) {
    return err('Choose exactly one of lead_ids, emails, or all_leads=true.');
  }
  try {
    const { data } = await post('/api/email/verification/jobs', { leadIds: lead_ids, emails, allLeads: all_leads, force });
    return ok(data);
  } catch (error) { return err(error.message); }
}

/** @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server */
export function registerSystemTools(server) {
  server.tool('verify_email', 'Queue a check for one existing workspace lead email without sending mail. Read the result with email_verification_status using the returned id.', {
    email: verificationAddress, force,
  }, ({ email, force }) => queueVerification({ emails: [email], force }));
  server.tool('verify_emails', verificationDescription, verificationBatch, queueVerification);
  server.tool('verify_email_addresses', verificationDescription, verificationBatch, queueVerification);
  server.tool('email_verification_status', 'Read recent verification jobs or one page of results using job_id. A mail route alone leaves the mailbox unconfirmed. Check the reason and workspace policy before sending.', {
    job_id: z.string().uuid().optional(), page: z.number().int().min(1).max(400).optional(),
  }, async ({ job_id, page = 1 }) => {
    try { const { data } = await get(job_id ? `/api/email/verification/jobs/${encodeURIComponent(job_id)}?page=${page}` : '/api/email/verification/jobs'); return ok(data); }
    catch (error) { return err(error.message); }
  });
  server.tool('email_accounts', 'List sending email account IDs and readiness without credentials.', {}, async () => {
    try {
      const { data } = await get('/api/email/accounts');
      return ok(data.map(a => ({ id: a.id, name: a.name, email: a.email, enabled: a.enabled,
        provider: a.provider, status: a.status, dailyLimit: a.dailyLimit, sentToday: a.sentToday,
        whatsappAccountId: a.whatsappAccountId })));
    } catch (e) { return err(e.message); }
  });

  // ── system_status ──
  server.tool(
    'system_status',
    'Get connected/enabled WhatsApp account counts and active dashboard connections.',
    {},
    async () => {
      try {
        const { data } = await get('/api/system/status');
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );

  // ── system_pause_resume ──
  server.tool(
    'system_pause_resume',
    'Pause or resume new automated outreach submissions. Incoming messages and manual replies remain available. In-flight submissions can finish.',
    {
      action: z.enum(['pause', 'resume']).describe('pause to stop sending, resume to restart'),
    },
    async ({ action }) => {
      try {
        const { data } = await post(`/api/system/${action}`);
        return ok({ sendingPaused: data.sendingPaused });
      } catch (e) { return err(e.message); }
    },
  );

  // ── whatsapp_accounts ──
  server.tool(
    'whatsapp_accounts',
    'List all WhatsApp accounts with connection status and daily send counts',
    {},
    async () => {
      try {
        const { data } = await get('/api/whatsapp/accounts');
        return ok(data.map(a => ({
          id: a.id,
          label: a.name || a.label || `WhatsApp #${a.id}`,
          status: a.status ?? null,
          provider: a.provider ?? null,
          phone: a.phone,
          enabled: a.enabled,
          isReady: a.isReady,
          dailyLimit: a.dailyLimit,
          messagesSentToday: a.messagesSentToday,
        })));
      } catch (e) { return err(e.message); }
    },
  );

  // ── whatsapp_templates ──
  server.tool(
    'whatsapp_templates',
    'List approved Meta WhatsApp templates for a sending account, including language, category and body variables. Use before creating a WhatsApp campaign.',
    { account_id: z.number().int().positive().describe('WhatsApp account ID from whatsapp_accounts') },
    async ({ account_id }) => {
      try {
        const { data } = await get(`/api/whatsapp/accounts/${account_id}/templates`);
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );

  // ── list_users ──
  server.tool(
    'list_users',
    'List workspace members. In legacy mode, memberKey identifies the exact provider-scoped target for lead_assign; local members also retain numeric IDs. Personal read-only connections list existing local users and cannot assign leads.',
    {},
    async () => {
      try {
        if (!mcpRequestContext.getStore()?.personalToken || mcpRequestContext.getStore()?.personalScope?.split(' ').includes('mcp:write')) {
          try {
            const { data } = await get('/api/workspace/members');
            if (!Array.isArray(data?.members)) throw new Error('The workspace member response was incomplete. Try again after checking the API version.');
            return ok(data.members.map(member => ({
              id: member.provider === 'local' ? Number(member.externalId) : member.externalId,
              memberKey: member.key, provider: member.provider, orgId: member.orgId,
              name: member.name, email: member.email, role: member.role,
            })));
          } catch (error) {
            // A staggered rollout may still run an API without the directory.
            // Permission or provider failures must not fall back to a different identity list.
            if (error.status !== 404) throw error;
          }
        }
        const { data } = await get('/api/users');
        // The API returns an array. Accept the older envelope as well so a
        // staggered API/MCP upgrade does not turn a successful read into an
        // invalid MCP response containing undefined text.
        const users = Array.isArray(data) ? data : data?.users;
        if (!Array.isArray(users)) throw new Error('The team response was incomplete. Try again after checking the API version.');
        return ok(users.filter(user => user.enabled !== false));
      } catch (e) { return err(e.message); }
    },
  );
}
