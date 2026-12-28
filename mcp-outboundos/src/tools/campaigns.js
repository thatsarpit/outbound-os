import { z } from 'zod';
import { get, post, patch, del } from '../client.js';
import { CampaignId, Page, Limit, VALID_CHANNELS, ok, err } from '../schemas/common.js';

/** @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server */
export function registerCampaignTools(server) {

  // ── list_campaigns ──
  server.tool(
    'list_campaigns',
    'List campaigns with optional status and search filters',
    {
      status: z.string().optional().describe('Filter by campaign status (draft, running, paused, completed)'),
      search: z.string().optional().describe('Search campaign name'),
      page:   Page.optional(),
      limit:  Limit.optional(),
    },
    async (params) => {
      try {
        const { data } = await get('/api/campaigns', params);
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );

  // ── get_campaign ──
  server.tool(
    'get_campaign',
    'Get full details of a campaign including lead counts and progress',
    { campaign_id: CampaignId },
    async ({ campaign_id }) => {
      try {
        const { data } = await get(`/api/campaigns/${campaign_id}`);
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );

  // ── create_campaign ──
  server.tool(
    'create_campaign',
    'Create a new outreach campaign. Starts in draft status. Use start_campaign to begin sending.',
    {
      name:              z.string().max(200).describe('Campaign name'),
      messageTemplate:   z.string().describe('Message template with {{name}}, {{product}} etc. placeholders'),
      description:       z.string().optional(),
      channel:           z.enum(VALID_CHANNELS).optional().describe('Choose the channel explicitly when specifying a sender. Otherwise the first enabled, connected campaign channel is used.'),
      emailSubject:      z.string().optional().describe('Required for email/both campaigns'),
      targetFilter:      z.record(z.any()).optional().describe('Lead filter criteria — e.g. {status:"new", tags:"trade_show_2026"}'),
      poolId: z.number().int().positive().optional().describe('Explicit accessible lead pool; use the same top-level poolId as the preview'),
      senderAccountId:   z.number().int().optional().describe('Email sender account ID'),
      emailSenderAccountId: z.number().int().positive().optional().describe('Explicit email sender ID from email_accounts'),
      whatsappSenderAccountId: z.number().int().positive().optional().describe('Explicit WhatsApp sender ID from whatsapp_accounts'),
      waCampaignName:    z.string().optional().describe(
        'Exact approved Meta WhatsApp template name. Set this for any WhatsApp audience '
        + 'that is not inside an open 24h conversation — cold or re-engagement leads — '
        + 'because WhatsApp rejects free text there. Template params sent are '
        + '[first name, country].'),
      variantBTemplate:  z.string().optional().describe('A/B test: variant B message template'),
      variantBSubject:   z.string().optional().describe('A/B test: variant B email subject'),
    },
    async (params) => {
      try {
        const { data } = await post('/api/campaigns', params);
        return ok({ created: true, id: data.id, name: data.name, status: data.status });
      } catch (e) { return err(e.message); }
    },
  );

  // ── update_campaign ──
  server.tool(
    'update_campaign',
    'Update a draft campaign. Only draft campaigns can be edited.',
    {
      campaign_id:       CampaignId,
      name:              z.string().max(200).optional(),
      description:       z.string().optional(),
      messageTemplate:   z.string().optional(),
      emailSubject:      z.string().optional(),
      channel:           z.enum(VALID_CHANNELS).optional(),
      targetFilter:      z.record(z.any()).optional(),
      senderAccountId:   z.number().int().optional(),
      emailSenderAccountId: z.number().int().positive().optional(),
      whatsappSenderAccountId: z.number().int().positive().optional(),
      waCampaignName: z.string().optional().describe('Exact approved Meta template name'),
      variantBTemplate:  z.string().optional(),
      variantBSubject:   z.string().optional(),
    },
    async ({ campaign_id, ...body }) => {
      try {
        const { data } = await patch(`/api/campaigns/${campaign_id}`, body);
        return ok({ updated: true, id: data.id });
      } catch (e) { return err(e.message); }
    },
  );

  // ── delete_campaign ──
  server.tool(
    'delete_campaign',
    'Permanently delete a campaign. Cannot delete running campaigns — pause first. THIS IS IRREVERSIBLE.',
    { campaign_id: CampaignId },
    {
      destructiveHint: true,
      title: 'Delete Campaign',
    },
    async ({ campaign_id }) => {
      try {
        const { data } = await del(`/api/campaigns/${campaign_id}`);
        return ok({ deleted: true, id: data.deleted });
      } catch (e) { return err(e.message); }
    },
  );

  server.tool('populate_campaign',
    'Populate a draft campaign with matching eligible leads. Does not send. Review get_campaign and campaign_leads before requesting launch approval.',
    { campaign_id: CampaignId }, async ({ campaign_id }) => {
      try { const { data } = await post(`/api/campaigns/${campaign_id}/populate`); return ok(data); }
      catch (e) { return err(e.message); }
    });
  server.tool('campaign_leads', 'Read the actual populated campaign audience and per-recipient progress.',
    { campaign_id: CampaignId, page: Page.optional(), limit: Limit.optional(), status: z.string().optional(),
      launchReview: z.literal(1).optional().describe('Request a launch review token for the unfiltered pending audience.') },
    async ({ campaign_id, ...query }) => {
      try { const { data } = await get(`/api/campaigns/${campaign_id}/leads`, query); return ok(data); }
      catch (e) { return err(e.message); }
    });

  server.tool('schedule_campaign',
    'Authorize a reviewed populated draft to send automatically at a future absolute time, inside workspace sending hours. Does not populate or expand the audience. Missed launches pause for review.',
    {
      campaign_id: CampaignId,
      scheduledAt: z.string().describe('Future ISO timestamp including Z or UTC offset'),
      timezone: z.string().describe('IANA time zone used to display the scheduled instant'),
      reviewToken: z.string().regex(/^[a-f0-9]{64}$/)
        .describe('Use launchReview.token from campaign_leads after the operator reviewed and approved the campaign.'),
    },
    async ({ campaign_id, ...body }) => {
      try { const { data } = await post(`/api/campaigns/${campaign_id}/schedule`, body); return ok(data); }
      catch (e) { return err(e.message); }
    });
  server.tool('cancel_campaign_schedule',
    'Cancel a scheduled campaign and return it to draft. If launch has already started, pause the running campaign instead.',
    { campaign_id: CampaignId }, async ({ campaign_id }) => {
      try { const { data } = await del(`/api/campaigns/${campaign_id}/schedule`); return ok(data); }
      catch (e) { return err(e.message); }
    });

  // ── start_campaign ──
  server.tool(
    'start_campaign',
    'Start a reviewed campaign after operator approval.',
    { campaign_id: CampaignId, reviewToken: z.string().regex(/^[a-f0-9]{64}$/)
      .describe('Use launchReview.token from campaign_leads after the operator approved the launch.') },
    async ({ campaign_id, reviewToken }) => {
      try {
        const { data } = await post(`/api/campaigns/${campaign_id}/start`, { reviewToken });
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );

  // ── pause_campaign ──
  server.tool(
    'pause_campaign',
    'Pause a running campaign — stops sending but preserves progress',
    { campaign_id: CampaignId },
    async ({ campaign_id }) => {
      try {
        const { data } = await post(`/api/campaigns/${campaign_id}/pause`);
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );

  // ── campaign_ab_results ──
  server.tool(
    'campaign_ab_results',
    'Get A/B test results for a campaign — compares variant A vs B reply rates',
    { campaign_id: CampaignId },
    async ({ campaign_id }) => {
      try {
        const { data } = await get(`/api/campaigns/${campaign_id}/ab-results`);
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );

  // ── campaign_preview_leads ──
  server.tool(
    'campaign_preview_leads',
    'Preview campaign eligibility with count, sample and exclusion reasons. Replies and pauses remain protected. poolId belongs at the top level, never inside filter.',
    {
      filter: z.record(z.any()).optional().describe('Lead filter criteria — e.g. {status:"new", country:"India"}'),
      channel: z.enum(VALID_CHANNELS).optional().describe('Preview eligibility for the selected channel or the first enabled, connected campaign channel'),
      poolId: z.number().int().positive().optional().describe('Explicit accessible lead pool, outside filter'),
      whatsappSenderAccountId: z.number().int().positive().optional().describe('Preview suppressions for the same WhatsApp sender used at launch'),
    },
    async ({ filter, channel, poolId, whatsappSenderAccountId }) => {
      try {
        const { data } = await post('/api/campaigns/preview-leads', { filter, channel, ...(poolId !== undefined ? { poolId } : {}), ...(whatsappSenderAccountId !== undefined ? { whatsappSenderAccountId } : {}) });
        return ok(data);
      } catch (e) { return err(e.message); }
    },
  );
}
