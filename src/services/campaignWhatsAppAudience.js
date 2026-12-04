import { credentialState } from './whatsappProviders.js';
import { guidedWhatsAppSuppressionKeys, whatsappSuppressionKeys } from './whatsappSuppression.js';
import { campaignChannelEligibility } from '../utils/campaignAudience.js';
import { leadListOrder, leadListWhere, noRecordedOutreach } from './leadListFilters.js';
import {
  approvedCampaignTemplate, campaignContactKeys, campaignDigest, campaignSenderFingerprint, guidedWhatsAppConsentReason,
  templateMappings, templateRecipient,
} from './campaignWhatsAppTemplate.js';

const maximumAudience = 10000;
const batchSize = 250;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const activeMessage = { direction: 'outbound', channel: 'whatsapp', status: { in: ['queued', 'sending', 'pending'] } };
const activeCampaign = { status: { in: ['pending', 'sending'] }, campaign: { channel: { in: ['whatsapp', 'both'] }, status: { in: ['scheduled', 'running'] } } };

function audienceIds(value) {
  if (!Array.isArray(value) || value.length > maximumAudience || value.some(id => !Number.isSafeInteger(id) || id < 1)) {
    throw fail(`Choose up to ${maximumAudience.toLocaleString('en')} valid lead IDs.`);
  }
  return [...new Set(value)];
}

function audienceInput(body) {
  const source = body?.audience;
  if (!source || typeof source !== 'object' || Array.isArray(source) || Object.hasOwn(source, 'leadIds') === Object.hasOwn(source, 'filters')) {
    throw fail('Choose selected leads or a filtered audience.');
  }
  if (source.leadIds !== undefined) {
    if (source.excludedLeadIds !== undefined) throw fail('Remove excluded leads from the selected lead list.');
    const ids = audienceIds(source.leadIds);
    if (!ids.length) throw fail('Select at least one lead.');
    if (source.requireNoOutreach !== undefined && typeof source.requireNoOutreach !== 'boolean') {
      throw fail('Choose a valid outreach-history requirement.');
    }
    return { ids, filters: {}, excluded: [], requireNoOutreach: source.requireNoOutreach === true };
  }
  if (!source.filters || typeof source.filters !== 'object' || Array.isArray(source.filters)) throw fail('Choose valid lead filters.');
  const { filters } = source;
  if (Object.values(filters).some(value => value != null && !['boolean', 'string', 'number'].includes(typeof value))) {
    throw fail('Choose valid lead filters.');
  }
  return { ids: null, filters, excluded: audienceIds(source.excludedLeadIds ?? []), requireNoOutreach: filters.outreachHistory === 'never_attempted' };
}

async function campaignSender(db, accountId) {
  if (!Number.isSafeInteger(accountId) || accountId < 1) throw fail('Choose an enabled WhatsApp sender.');
  const account = await db.whatsAppAccount.findUnique({ where: { id: accountId } });
  if (!account?.enabled || !credentialState(account).ready) throw fail('Choose a configured, enabled WhatsApp sender.');
  return campaignSenderFingerprint(account);
}

async function selectionRows(db, req, { ids, filters, excluded, requireNoOutreach }) {
  const where = await leadListWhere(db, req, filters);
  const select = {
    id: true, name: true, mobile: true, waUserId: true, company: true, country: true, quantity: true, product: true,
    status: true, repliedAt: true, isOnWhatsApp: true, tags: true,
    lastMessageAt: true, lastEmailAt: true, lastImessageAt: true,
    _count: { select: { messages: { where: activeMessage }, campaignLeads: { where: activeCampaign } } },
  };
  if (ids) {
    const map = new Map();
    for (let offset = 0; offset < ids.length; offset += batchSize) {
      const rows = await db.lead.findMany({ where: { AND: [where, { id: { in: ids.slice(offset, offset + batchSize) } }] }, select });
      for (const row of rows) map.set(row.id, row);
    }
    if (requireNoOutreach) {
      const permitted = new Set();
      for (let offset = 0; offset < ids.length; offset += batchSize) {
        const matching = await db.lead.findMany({
          where: { id: { in: ids.slice(offset, offset + batchSize) }, AND: noRecordedOutreach },
          select: { id: true },
        });
        for (const { id } of matching) permitted.add(id);
      }
      for (const [id, row] of map) row.priorOutreach = !permitted.has(id);
    }
    return ids.map(id => map.get(id) ?? { id, missing: true });
  }
  const exclusions = new Set(excluded);
  const rows = await db.lead.findMany({ where, select, orderBy: leadListOrder(filters), take: maximumAudience + exclusions.size + 1 });
  const selected = rows.filter(row => !exclusions.has(row.id));
  if (selected.length > maximumAudience) throw fail(`Narrow the filters to at most ${maximumAudience.toLocaleString('en')} matching leads.`);
  return selected;
}

async function buildAudience(db, req, source, config, accountId, limit) {
  const rows = await selectionRows(db, req, source);
  const refusedDestinations = await guidedWhatsAppSuppressionKeys(db, accountId);
  const seen = new Set();
  const eligible = [], exclusions = [];
  for (const lead of rows) {
    let reason = lead.missing ? 'lead_unavailable' : campaignChannelEligibility(lead, 'whatsapp').reason;
    const keys = campaignContactKeys(lead);
    if (!reason && whatsappSuppressionKeys(lead).some(key => refusedDestinations.has(key))) reason = 'whatsapp_marketing_opted_out';
    if (!reason) reason = guidedWhatsAppConsentReason(config, lead);
    if (!reason && lead.priorOutreach) reason = 'prior_outreach_attempt';
    if (!reason && (lead._count.messages || lead._count.campaignLeads)) reason = 'whatsapp_already_queued';
    if (!reason && keys.some(key => seen.has(key))) reason = 'whatsapp_duplicate_recipient';
    const personalized = !reason && templateRecipient(config, lead);
    if (!reason && !personalized) reason = 'template_values_missing';
    if (!reason && eligible.length >= limit) reason = 'audience_limit';
    if (reason) {
      exclusions.push({ id: lead.id, ...(lead.name && { name: lead.name }), reason });
      continue;
    }
    for (const key of keys) seen.add(key);
    eligible.push({ id: lead.id, name: lead.name, country: lead.country,
      mobile: lead.mobile.startsWith('no-phone:') ? null : lead.mobile,
      previewBody: personalized.previewBody, recipientHash: personalized.hash });
  }
  return { selectedCount: rows.length, eligibleCount: eligible.length, eligible, exclusions };
}

function reviewToken(req, config, accountId, plan) {
  return campaignDigest([req.user.orgId, req.user.id, accountId, config,
    plan.eligible.map(({ id, recipientHash }) => [id, recipientHash]),
    plan.exclusions.map(({ id, reason }) => [id, reason])]);
}

export async function reviewWhatsAppAudience(db, provider, req, { create = false } = {}) {
  const body = req.body;
  const source = audienceInput(body);
  const accountId = body.whatsappSenderAccountId;
  const limit = body.limit ?? maximumAudience;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > maximumAudience) throw fail('Enter a valid maximum recipient count.');
  let requestKey, name;
  const existingDraft = async connection => {
    const campaign = await connection.campaign.findUnique({ where: { draftRequestId: requestKey } });
    if (campaign && (campaign.name !== name || JSON.parse(campaign.waTemplateConfig).reviewToken !== body.reviewToken)) {
      throw fail('This campaign request was already used for another draft.', 409);
    }
    return campaign;
  };
  if (create) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 200) throw fail('Enter a campaign name from 1 to 200 characters.');
    if (typeof body.requestId !== 'string' || !/^[\w-]{16,100}$/.test(body.requestId)) throw fail('A unique draft request ID is required.');
    if (typeof body.reviewToken !== 'string' || !/^[a-f\d]{64}$/.test(body.reviewToken)) throw fail('Review this audience before creating its draft.', 409);
    name = body.name.trim();
    requestKey = campaignDigest([req.user.orgId, req.user.id, body.requestId]);
    const prior = await existingDraft(db);
    if (prior) return prior;
  }

  const senderFingerprint = await campaignSender(db, accountId);
  const template = await approvedCampaignTemplate(provider, accountId, body.template);
  const config = { template, parameters: templateMappings(body.template.parameters, template),
    senderFingerprint, requireNoOutreach: source.requireNoOutreach };
  if (!create) {
    const plan = await buildAudience(db, req, source, config, accountId, limit);
    return { ...plan, token: reviewToken(req, config, accountId, plan), template,
      eligible: plan.eligible.map(({ recipientHash, ...recipient }) => recipient) };
  }

  try {
    return await db.$transaction(async tx => {
      const prior = await existingDraft(tx);
      if (prior) return prior;
      if (await campaignSender(tx, accountId) !== senderFingerprint) {
        throw fail('The sending account changed. Preview the audience again.', 409);
      }
      const plan = await buildAudience(tx, req, source, config, accountId, limit);
      if (!plan.eligible.length || reviewToken(req, config, accountId, plan) !== body.reviewToken) {
        throw fail('The template or recipients changed. Preview the audience again before creating the draft.', 409);
      }
      const campaign = await tx.campaign.create({ data: {
        name, channel: 'whatsapp', whatsappSenderAccountId: accountId, waCampaignName: template.name,
        messageTemplate: [template.body, template.footer].filter(Boolean).join('\n\n'), totalLeads: plan.eligible.length,
        waTemplateConfig: JSON.stringify({ ...config, reviewToken: body.reviewToken }), draftRequestId: requestKey,
      } });
      for (let offset = 0; offset < plan.eligible.length; offset += batchSize) {
        await tx.campaignLead.createMany({ data: plan.eligible.slice(offset, offset + batchSize).map(row => ({
          campaignId: campaign.id, leadId: row.id, approvedRecipientHash: row.recipientHash,
        })) });
      }
      await tx.activityLog.create({ data: {
        type: 'campaign_created', message: `Created WhatsApp campaign ${campaign.id} with ${plan.eligible.length} reviewed recipients.`,
        accountId, meta: JSON.stringify({ campaignId: campaign.id, actorId: req.user.id }),
      } });
      return campaign;
    }, { timeout: 30000 });
  } catch (error) {
    const prior = await existingDraft(db);
    if (prior) return prior;
    throw error;
  }
}
