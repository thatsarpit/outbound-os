import { emailPolicy } from './emailPolicy.js';
import { rotationIssue } from './campaignRotation.js';
export { emailPolicy } from './emailPolicy.js';
import { senderPaused } from './senderCenter.js';
import { revenueEnabled } from '../utils/revenueTools.js';
import { campaignChannelEligibility, campaignChannels, campaignSenderId } from '../utils/campaignAudience.js';
import { isSameZonedDay } from '../utils/workspaceTime.js';
import { whatsappConsentStatus } from '../utils/whatsappConsent.js';
import { whatsappSession } from '../utils/whatsappSession.js';
import { isOutreachPaused } from './outreachPause.js';
import { warmupCapacity } from './emailWarmup.js';
import { credentialState } from './whatsappProviders.js';
import { whatsappDispatchUsage } from './whatsappDispatch.js';
import { suppressedWhatsAppLeads } from './whatsappSuppression.js';
import { campaignSenderFingerprint } from './campaignWhatsAppTemplate.js';

export function contactIssue(lead, channel) {
  if (
    !campaignChannelEligibility(lead, channel).eligible ||
    lead.convertedAt ||
    lead.emailOptOut ||
    lead.emailOptOutAt ||
    ['bounced', 'complained', 'suppressed', 'unsubscribed', 'replied'].includes(lead.emailStatus) ||
    whatsappConsentStatus(lead.tags) === 'opted_out'
  )
    return 'Remove stopped, suppressed or unreachable leads.';
  if (
    channel === 'email' &&
    (!lead.emailMarketingConsent || !lead.emailMarketingConsentAt || !lead.emailMarketingConsentSource?.trim())
  ) {
    return 'Record email consent with a source and timestamp or exclude these leads.';
  }
  if (channel === 'whatsapp' && whatsappConsentStatus(lead.tags) !== 'attested')
    return 'Record WhatsApp opt-in or exclude these leads.';
  return null;
}

export async function campaignPreflight(db, campaign) {
  if (campaign.emailRotation && (!revenueEnabled() || !['email', 'both'].includes(campaign.channel))) {
    return {
      enabled: true,
      issues: [
        { code: 'rotation_disabled', message: 'Restore the approved email rotation settings before launching.' },
      ],
    };
  }
  if (!revenueEnabled() || campaign.channel === 'imessage') return { enabled: false, issues: [] };
  const issues = new Map();
  const add = (code, message) => issues.set(code, { code, message });
  if (await isOutreachPaused(db)) add('paused', 'Resume workspace outreach before launch.');
  const pending = await db.campaignLead.findMany({
    where: { campaignId: campaign.id, status: 'pending' },
    select: { lead: true },
  });
  // Match the engine's resume rule. A non-cancelled attempt consumes the channel,
  // including uncertain provider responses that must never be replayed.
  const attempted = new Set();
  if (campaign.startedAt) {
    const attempts = await db.message.findMany({
      where: { campaignId: campaign.id, direction: 'outbound', status: { not: 'cancelled' } },
      select: { leadId: true, channel: true },
    });
    for (const row of attempts) attempted.add(row.channel + ':' + row.leadId);
  }
  if (!pending.length) add('empty', 'Populate and review a pending audience.');
  const now = new Date();
  for (const channel of campaignChannels(campaign.channel)) {
    const leads = pending.map((row) => row.lead).filter((lead) => !attempted.has(channel + ':' + lead.id));
    if (!leads.length && pending.length) continue;
    const senderId = campaignSenderId(campaign, channel);
    const seen = new Set();
    for (const lead of leads) {
      const problem = contactIssue(lead, channel);
      if (problem) add(channel + (problem.startsWith('Remove') ? '_blocked' : '_consent'), problem);
      const key =
        channel === 'email' ? lead.email?.trim().toLowerCase() : lead.mobile?.replace(/\D/g, '') || lead.waUserId;
      if (key && seen.has(key)) add(channel + '_duplicate', 'Remove duplicate ' + channel + ' destinations.');
      seen.add(key);
    }
    if (channel === 'email') {
      let policy;
      if (campaign.emailRotation) {
        const problem = await rotationIssue(db, campaign, leads, now);
        if (problem) add('rotation', problem);
        else
          policy = {
            postal: process.env.OUTBOUNDOS_POSTAL_ADDRESS?.trim(),
            link: process.env.OUTBOUNDOS_UNSUBSCRIBE_URL?.trim(),
          };
      } else {
        const sender = senderId && (await db.emailAccount.findUnique({ where: { id: senderId } }));
        if (sender && (await senderPaused(db, channel, senderId)))
          add('email_paused', 'Resume email automation for this sender or choose another sender.');
        policy = emailPolicy(sender || null);
        if (policy.error) add('email_setup', policy.error);
        else {
          const capacity = await warmupCapacity(db, sender, now);
          if (sender.provider === 'brevo') {
            const { default: service } = await import('./emailService.js');
            const accounts = await service.getBrevoDailyCapacity({ readOnly: true, db });
            if ((accounts.get(sender.id)?.remaining || 0) < leads.length) {
              add('brevo_capacity', 'Reduce the audience or wait for the shared Brevo daily allowance to reset.');
            }
          }
          const used = isSameZonedDay(sender.lastResetAt, now) ? sender.sentToday : 0;
          const recent = await db.message.count({
            where: {
              emailAccountId: senderId,
              direction: 'outbound',
              channel,
              OR: [{ sentAt: { gte: new Date(+now - 3600000) } }, { status: 'sending' }],
            },
          });
          if (capacity.reason || leads.length > Math.min(capacity.limit - used, sender.hourlyLimit - recent)) {
            add('email_capacity', capacity.reason || 'Reduce the audience or wait for sender capacity.');
          }
        }
      }
      if (policy && !policy.error) {
        const copies = [campaign.messageTemplate, campaign.variantBTemplate].filter(Boolean);
        if (
          !campaign.messageTemplate?.trim() ||
          copies.some(
            (text) =>
              !text.split(/[\s<>"']+/).some((part) => part === policy.link) || !text.includes(policy.postal),
          )
        ) {
          add('email_footer', 'Add the configured unsubscribe URL and postal address to each email variant.');
        }
      }
      const eligible = [...seen].filter(Boolean);
      for (let offset = 0; offset < eligible.length; offset += 400) {
        const batch = eligible.slice(offset, offset + 400);
        const blocked = await db.$queryRaw`SELECT 1 FROM Lead WHERE
          lower(trim(email)) IN (SELECT value FROM json_each(${JSON.stringify(batch)}))
          AND (emailOptOut = 1 OR emailOptOutAt IS NOT NULL OR emailStatus IN ('bounced','suppressed','complained','unsubscribed'))
          LIMIT 1`;
        if (blocked.length) add('email_blocked', 'Remove addresses suppressed on another contact.');
        const count = await db.emailVerification.count({
          where: { email: { in: batch }, status: 'ready', expiresAt: { gt: now } },
        });
        if (count !== batch.length)
          add(
            'verification',
            'Run Email verification for all recipients and exclude invalid or unknown addresses.',
          );
      }
    } else {
      const sender = senderId && (await db.whatsAppAccount.findUnique({ where: { id: senderId } }));
      if (!sender?.enabled || sender.role !== 'outreach' || !credentialState(sender).ready) {
        add('whatsapp_setup', 'Choose an enabled WhatsApp outreach sender with credentials.');
        continue;
      }
      if (await senderPaused(db, channel, senderId))
        add('whatsapp_paused', 'Resume WhatsApp automation for this sender or choose another sender.');
      const quota = await whatsappDispatchUsage(sender, now, db);
      if (leads.length > Math.min(quota.hourlyLimit - quota.hourlyUsed, quota.dailyLimit - quota.dailyUsed)) {
        add('whatsapp_capacity', 'Reduce the audience or wait for WhatsApp capacity.');
      }
      if (
        (
          await suppressedWhatsAppLeads(
            db,
            leads.map((l) => l.id),
            senderId,
          )
        ).size
      )
        add('wa_suppressed', 'Exclude WhatsApp opt-outs.');
      if (campaign.waCampaignName) {
        const config = campaign.waTemplateConfig && JSON.parse(campaign.waTemplateConfig);
        if (
          !config ||
          config.template?.name !== campaign.waCampaignName ||
          config.senderFingerprint !== campaignSenderFingerprint(sender)
        ) {
          add('template', 'Choose an approved WhatsApp template for this sender and review the audience again.');
        }
      } else {
        const recent = await db.message.findMany({
          where: {
            channel,
            waAccount: senderId,
            direction: 'inbound',
            OR: [
              { sentAt: { gt: new Date(+now - 86400000) } },
              { sentAt: null, createdAt: { gt: new Date(+now - 86400000) } },
            ],
          },
          select: { leadId: true, channel: true, waAccount: true, direction: true, sentAt: true, createdAt: true },
        });
        const open = new Set(
          recent.filter((row) => whatsappSession([row], senderId, +now).isOpen).map((row) => row.leadId),
        );
        if (leads.some((lead) => !open.has(lead.id)))
          add('window', 'Use an approved template for leads outside this sender’s 24-hour window.');
      }
    }
  }
  return { enabled: true, issues: [...issues.values()] };
}

export async function enforcePreflight(db, campaign) {
  const result = await campaignPreflight(db, campaign);
  if (result.issues.length) throw Object.assign(new Error(result.issues[0].message), { statusCode: 409 });
}
