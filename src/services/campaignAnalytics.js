import { workspaceTimezone, zonedDateKey } from '../utils/workspaceTime.js';

const channels = new Map([
  ['email', 'Email'], ['whatsapp', 'WhatsApp'], ['imessage', 'iMessage'], ['telegram', 'Telegram'],
]);
const accepted = new Set(['sent', 'delivered', 'read']);
const failed = new Set(['failed', 'permanently_failed', 'bounced']);
const outcomes = ['attempted', 'accepted', 'delivered', 'replied', 'failed', 'unconfirmed'];

function group() {
  return Object.fromEntries(outcomes.map(key => [key, new Set()]));
}

function add(map, label, facts) {
  if (!map.has(label)) map.set(label, group());
  const sets = map.get(label);
  for (const metric of outcomes) if (facts[metric]) sets[metric].add(facts.leadId);
}

function counts(map) {
  return Array.from(map, ([label, group]) => ({
    label, ...Object.fromEntries(outcomes.map(key => [key, group[key].size])),
  })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
}

function senderFor(row) {
  const id = {
    email: row.emailAccountId,
    whatsapp: row.waAccount,
    imessage: row.imessageAccountId,
    telegram: row.telegramAccountId,
  }[row.channel];
  return id > 0 ? id : null;
}

// Load current sender labels in batches. Only the domain is used from the email address.
// Message evidence still counts when an account has since been removed.
async function senderLabels(tx, messages) {
  const labels = new Map();
  for (const [channel, model] of [
    ['email', 'emailAccount'], ['whatsapp', 'whatsAppAccount'],
    ['imessage', 'iMessageAccount'], ['telegram', 'telegramAccount'],
  ]) {
    const ids = [...new Set(messages.filter(m => m.channel === channel).map(senderFor).filter(Boolean))];
    for (let offset = 0; offset < ids.length; offset += 400) {
      const accounts = await tx[model].findMany({
        where: { id: { in: ids.slice(offset, offset + 400) } },
        select: { id: true, name: true, ...(channel === 'email' && { email: true }) },
      });
      for (const account of accounts) {
        labels.set(channel + account.id, {
          name: account.name?.trim(),
          domain: account.email?.split('@')[1]?.trim().toLowerCase(),
        });
      }
    }
  }
  return labels;
}

// CampaignLead owns reply credit. A campaign can reach someone through two
// senders, so calculate each cohort independently and never sum its children.
export async function campaignAnalytics(tx, campaignId) {
  const recipients = await tx.campaignLead.findMany({
    where: { campaignId }, select: { leadId: true, status: true, variant: true, sentAt: true },
  });
  const messages = await tx.message.findMany({
    where: { campaignId, direction: 'outbound' },
    select: {
      leadId: true, channel: true, status: true, sentAt: true, createdAt: true,
      emailAccountId: true, waAccount: true, imessageAccountId: true, telegramAccountId: true,
      providerDeliveryStatus: true,
      emailDeliveryEvents: {
        where: { outcome: { in: ['applied', 'recorded'] }, event: 'delivered' },
        select: { id: true }, take: 1,
      },
    },
  });
  const senders = await senderLabels(tx, messages);
  const leads = new Map(recipients.map(row => [row.leadId, row]));
  const linked = new Set(messages.map(m => m.leadId));
  const timezone = workspaceTimezone();
  const overall = new Map([['Campaign', group()]]);
  const channel = new Map(), variant = new Map(), sender = new Map(), domain = new Map(), day = new Map();

  function record(row, facts, date) {
    const recipient = leads.get(facts.leadId);
    facts.replied = facts.accepted && recipient?.status === 'replied';
    const label = channels.get(row?.channel) ?? 'Unknown';
    const id = row && senderFor(row);
    const account = id && senders.get(row.channel + id);
    const senderName = id ? '#' + id + (account?.name ? ' · ' + account.name : '') : 'Unknown sender';
    add(overall, 'Campaign', facts);
    add(channel, label, facts);
    add(sender, row ? label + ' ' + senderName : 'Unknown sender', facts);
    if (row?.channel === 'email') add(domain, account?.domain || 'Unknown domain', facts);
    add(variant, recipient?.variant === 'B' ? 'Variant B' : recipient?.variant === 'A' ? 'Variant A' : 'Unknown variant', facts);
    add(day, date ? zonedDateKey(date, timezone) : 'Unknown date', facts);
  }

  for (const message of messages) {
    const delivered = message.status === 'delivered' || message.status === 'read' ||
      message.providerDeliveryStatus === 'delivered' || message.emailDeliveryEvents.length > 0;
    const submitted = delivered || Boolean(message.sentAt) || accepted.has(message.status);
    const failure = failed.has(message.status);
    const uncertain = !submitted && message.status === 'unconfirmed';
    // Queued, skipped and locally cancelled work never counts as an attempt.
    // A preparing row is not an attempt until an outcome has been recorded.
    if (!submitted && !failure && !uncertain) continue;
    record(message, { leadId: message.leadId, attempted: true, accepted: submitted,
      delivered, failed: failure, unconfirmed: uncertain }, message.sentAt || message.createdAt);
  }

  // Legacy campaign rows can predate Message.campaignId. Do not invent a channel,
  // sender or receipt for them. An unconfirmed linked attempt is not a failure.
  const total = overall.get('Campaign');
  for (const row of recipients) {
    const legacyAccepted = ['sent', 'replied'].includes(row.status) && !total.accepted.has(row.leadId);
    const legacyFailed = row.status === 'failed' && !linked.has(row.leadId);
    if (legacyAccepted || legacyFailed) record(null, { leadId: row.leadId, attempted: true,
      accepted: legacyAccepted, failed: legacyFailed }, row.sentAt);
  }

  return {
    timezone, total: counts(overall)[0],
    groups: { channel: counts(channel), sender: counts(sender), domain: counts(domain), variant: counts(variant), day: counts(day) },
  };
}
