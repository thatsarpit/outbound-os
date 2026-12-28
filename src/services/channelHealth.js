import { ACTIVATION_REQUIRED, isEmailActivationError } from '../utils/emailActivation.js';

const failures = ['failed', 'permanently_failed', 'bounced'];
const accepted = ['sent', 'delivered', 'read'];
const supported = ['email', 'whatsapp', 'imessage', 'telegram', 'sms'];

function impacted(area, senderIds, allBlocked, campaigns, steps) {
  const affected = campaigns.filter(c => {
    if (c.channel !== area && !(c.channel === 'both' && ['email', 'whatsapp'].includes(area))) return false;
    if (allBlocked) return true;
    if (area === 'email' && c.emailRotation) {
      try { return JSON.parse(c.emailRotation).ids.some(id => senderIds.includes(id)); }
      catch { return false; }
    }
    const id = (area === 'email' ? c.emailSenderAccountId : c.whatsappSenderAccountId)
      ?? (area === 'email' || c.channel !== 'both' ? c.senderAccountId : null);
    return id && senderIds.includes(id);
  });
  const drafts = new Set();
  for (const row of steps) {
    try {
      const config = JSON.parse(row.deliveryConfig);
      const step = JSON.parse(row.draft.steps)[row.stepIndex];
      if (row.draftVersion !== row.draft.version || step?.channel !== area) continue;
      if (allBlocked || senderIds.includes(config[area + 'Id'])) drafts.add(row.draftId);
    } catch { /* Invalid snapshots need review, but don't prove a channel outage. */ }
  }
  return { campaignIds: affected.map(c => c.id), sequenceCount: drafts.size };
}

export function describeChannels({
  channels, waAccounts = [], emailAccounts = [], previousWa = [], previousMail = [], activationIds = [],
  offline = {}, legacyActivation = false, totals = [], today = [], campaigns = [], steps = [], booting = false,
}) {
  const issues = [];
  const states = {};
  let failedCount = 0;
  for (const area of supported) {
    if (!channels.enabled.includes(area)) {
      states[area] = 'not_used';
      continue;
    }
    const connected = channels.connected.includes(area);
    states[area] = connected ? 'connected' : 'not_connected';
    const failed = totals.find(x => x.channel === area)?._count._all ?? 0;
    const recent = today.find(x => x.channel === area)?._count._all ?? 0;
    failedCount += failed;
    const add = (code, message, senderIds = [], allBlocked = false) => {
      const impact = impacted(area, senderIds, allBlocked, campaigns, steps);
      const { campaignIds, sequenceCount } = impact;
      if (campaignIds.length) message += ' ' + campaignIds.length + ' running campaign' + (campaignIds.length === 1 ? '' : 's') + ' affected.';
      if (sequenceCount) message += ' ' + sequenceCount + ' active sequence' + (sequenceCount === 1 ? '' : 's') + ' affected.';
      issues.push({ area, code, senderIds, ...impact, message, severity: campaignIds.length || sequenceCount ? 'down' : 'warn' });
      states[area] = 'error';
    };
    if (area === 'whatsapp' && !booting) {
      const active = waAccounts.filter(a => a.enabled);
      const dead = active.filter(a => !a.isReady && previousWa.includes(a.id));
      if (dead.length) add('disconnected', dead.length === 1 ? 'One previously used sender is disconnected.' : dead.length + ' previously used senders are disconnected.',
        dead.map(a => a.id), !active.some(a => a.isReady));
    }
    if (offline[area]?.length) {
      add('disconnected', 'A previously used sender is offline.', offline[area], !connected);
    }
    if (area === 'email') {
      const blocked = emailAccounts.filter(a => isEmailActivationError(a.lastError) || activationIds.includes(a.id)).map(a => a.id);
      if (blocked.length || legacyActivation) {
        const count = recent ? ' ' + recent + ' failed email' + (recent === 1 ? '' : 's') + ' today.' : '';
        const impact = blocked.length === emailAccounts.length && blocked.length > 0 ? 'Sending is blocked.' : 'A sender reported a delivery block.';
        add(ACTIVATION_REQUIRED, impact + ' The provider has not activated SMTP sending.' + count, blocked, blocked.length > 0 && blocked.length === emailAccounts.length);
      }
      const established = emailAccounts.filter(a => a.status === 'verified' || a.lastSyncAt || previousMail.includes(a.id));
      const broken = established.filter(a => a.lastError && !blocked.includes(a.id)).map(a => a.id);
      if (broken.length) add('connection_error', 'Check the sending connection for ' + broken.length + (broken.length === 1 ? ' account.' : ' accounts.'), broken, broken.length === emailAccounts.length);
      if (established.some(a => a.lastReceivingError)) add('reply_sync', 'A connected mailbox could not sync replies.');
    }
    // A historical bounce is not proof the channel is currently disconnected.
    if ((recent || failed >= 10) && !issues.some(i => i.area === area && i.code === ACTIVATION_REQUIRED)) {
      issues.push({ area, code: 'delivery_failed', severity: 'warn',
        message: recent ? recent.toLocaleString('en-US') + ' failed today.' : failed.toLocaleString('en-US') + ' failed deliveries in history.' });
    }
  }
  return { states, failedCount, issues };
}

// Read only counts and stable diagnostics. Historical activity may include
// customer or provider details, so no log text leaves the database.
export async function channelHealth(db, { channels, waAccounts, emailAccounts, todayStart, booting, poolIds = null, paused = false }) {
  const pool = poolIds === null ? {} : { poolId: { in: poolIds } };
  const scope = { direction: 'outbound', ...(poolIds === null ? {} : { lead: pool }) };
  const failedWhere = { ...scope, channel: { in: channels.enabled }, status: { in: failures } };
  const grouped = { by: ['channel'], _count: { _all: true } };
  const wa = channels.enabled.includes('whatsapp') && !booting ? waAccounts.filter(a => a.enabled && !a.isReady).map(a => a.id) : [];
  const mail = channels.enabled.includes('email') ? emailAccounts.map(a => a.id) : [];
  const emailScope = { ...scope, channel: 'email', emailAccountId: { in: mail } };
  const [totals, today, previousWa, activation, telegram, imessage] = await Promise.all([
    db.message.groupBy({ ...grouped, where: failedWhere }),
    db.message.groupBy({ ...grouped, where: { ...failedWhere, updatedAt: { gte: todayStart } } }),
    wa.length ? db.message.groupBy({ by: ['waAccount'], where: {
      ...scope, channel: 'whatsapp', waAccount: { in: wa }, status: { in: accepted },
    } }) : [],
    mail.length ? db.message.groupBy({
      by: ['emailAccountId'], _max: { updatedAt: true },
      where: { ...emailScope, status: { in: [...failures, 'queued', 'unconfirmed'] },
        OR: [{ providerErrorCode: ACTIVATION_REQUIRED }, { providerErrorMessage: { contains: 'SMTP account is not yet activated' } },
          { providerStatusReason: { contains: 'SMTP account is not yet activated' } }] },
    }) : [],
    channels.enabled.includes('telegram') ? db.telegramAccount.findMany({
      where: { enabled: true, status: { not: 'connected' }, lastConnectedAt: { not: null } },
      select: { id: true },
    }) : [],
    channels.enabled.includes('imessage') ? db.iMessageAccount.findMany({
      where: { enabled: true, status: 'offline', messages: { some: { ...scope, channel: 'imessage', status: { in: accepted } } } },
      select: { id: true },
    }) : [],
  ]);
  // Old manual sends recorded the reason only in the activity feed. Without
  // a matching sender ID, never infer that a specific campaign is blocked.
  const legacy = mail.length && poolIds === null && !activation.length && today.some(t => t.channel === 'email')
    ? await db.activityLog.findFirst({
      where: { type: 'message_failed', createdAt: { gte: todayStart }, message: { startsWith: 'Email failed to ', contains: 'SMTP account is not yet activated' } },
      orderBy: { createdAt: 'desc' }, select: { createdAt: true },
    }) : null;
  const hasErrors = mail.length && emailAccounts.some(a => a.lastError || a.lastReceivingError);
  const successes = activation.length || legacy || hasErrors ? await db.message.groupBy({
    by: ['emailAccountId'], where: { ...emailScope, status: { in: accepted } }, _max: { sentAt: true },
  }) : [];
  const activationIds = activation.filter(row => !successes.some(success =>
    success.emailAccountId === row.emailAccountId && success._max.sentAt >= row._max.updatedAt)).map(row => row.emailAccountId);
  const evidence = { channels, waAccounts, emailAccounts, totals, today, activationIds,
    offline: { telegram: telegram.map(a => a.id), imessage: imessage.map(a => a.id) },
    previousMail: successes.map(row => row.emailAccountId),
    previousWa: previousWa.map(row => row.waAccount), booting,
    legacyActivation: Boolean(legacy && !successes.some(s => s._max.sentAt >= legacy.createdAt)) };
  const summary = describeChannels(evidence);
  if (paused || !summary.issues.some(i => i.senderIds?.length)) return summary;
  const [campaigns, steps] = await Promise.all([
    db.campaign.findMany({ where: { ...pool, status: 'running' }, select: {
      id: true, channel: true, senderAccountId: true, emailSenderAccountId: true, whatsappSenderAccountId: true, emailRotation: true,
    } }),
    db.sequenceEnrollment.findMany({ where: { status: { in: ['scheduled', 'submitting'] }, deliveryConfig: { not: null },
      ...(poolIds === null ? {} : { lead: pool }) },
      select: { draftId: true, draftVersion: true, deliveryConfig: true, stepIndex: true, draft: { select: { steps: true, version: true } } } }),
  ]);
  return describeChannels({ ...evidence, campaigns, steps });
}
