import { createHash, createHmac, randomBytes } from 'node:crypto';
import { revenueEnabled } from '../utils/revenueTools.js';
import { isSameZonedDay } from '../utils/workspaceTime.js';
import { senderOrder, senderPaused } from './senderCenter.js';
import { warmupCapacity } from './emailWarmup.js';
import { emailPolicy } from './emailPolicy.js';

const secret = randomBytes(32);
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const reject = (message, statusCode = 409) => {
  throw Object.assign(new Error(message), { statusCode });
};
export const senderFingerprint = (sender) =>
  digest([
    sender.id,
    sender.email,
    sender.provider,
    sender.senderName,
    sender.name,
    sender.signature,
    sender.smtpHost,
    sender.smtpUser,
  ]);
const available = (campaign) => revenueEnabled() && ['email', 'both'].includes(campaign.channel);

export async function emailPool(db, poolId) {
  if (!poolId) return null;
  const links = await db.leadPoolEmail.findMany({ where: { poolId }, select: { emailAccountId: true } });
  return links.length ? new Set(links.map((row) => row.emailAccountId)) : null;
}

// Shared Brevo allowances are spent once per upstream account. Unverified
// groups consume headroom in every group, as in the transport reservation.
export function distribute(rows, recipients) {
  const remaining = new Map(rows.filter((row) => row.group).map((row) => [row.group, row.shared]));
  const plans = rows.map((row) => ({ ...row, count: 0 }));
  let cursor = 0;
  const assignments = [];
  for (const { leadId } of recipients) {
    let placed = false;
    for (let offset = 0; offset < plans.length; offset++) {
      const index = (cursor + offset) % plans.length;
      const row = plans[index];
      if (row.count >= row.remaining || row.reason) continue;
      const keys = row.group
        ? [...remaining.keys()].filter((k) => k === row.group || k === 'unverified' || row.group === 'unverified')
        : [];
      if (keys.some((k) => remaining.get(k) <= 0)) continue;
      for (const k of keys) remaining.set(k, remaining.get(k) - 1);
      assignments.push([leadId, row.id]);
      row.count++;
      cursor = (index + 1) % plans.length;
      placed = true;
      break;
    }
    if (!placed) return null;
  }
  return { assignments, plans };
}

async function inventory(db, campaign, now) {
  const pool = await emailPool(db, campaign.poolId);
  const accounts = await db.emailAccount.findMany({
    where: pool ? { id: { in: [...pool] } } : {},
    orderBy: { id: 'asc' },
  });
  const priority = await senderOrder(db, 'email');
  if (priority.length) accounts.sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id));
  const groups = accounts.some((a) => a.provider === 'brevo')
    ? await (await import('./emailService.js')).default.getBrevoDailyCapacity({ readOnly: true, db })
    : new Map();
  const result = [];
  for (const account of accounts) {
    const id = account.id;
    const capacity = await warmupCapacity(db, account, now);
    const hourly = await db.message.count({
      where: {
        channel: 'email',
        direction: 'outbound',
        emailAccountId: id,
        OR: [{ sentAt: { gte: new Date(+now - 3600000) } }, { status: 'sending' }],
      },
    });
    const daily = isSameZonedDay(account.lastResetAt, now) ? account.sentToday : 0;
    const shared = groups.get(id);
    const remaining = Math.max(
      0,
      Math.min(capacity.limit - daily, account.hourlyLimit - hourly, shared?.remaining ?? Infinity),
    );
    const reason =
      emailPolicy(account).error ||
      ((await senderPaused(db, 'email', id)) ? 'Automation paused.' : null) ||
      capacity.reason ||
      (!remaining ? 'No capacity available.' : null);
    result.push({
      id,
      email: account.email,
      name: account.senderName || account.name,
      remaining,
      reason,
      restricted: !!pool,
      group: shared?.group,
      shared: shared?.remaining,
      identity: senderFingerprint(account),
    });
  }
  return result;
}
const summary = ({ id, email, name, remaining, reason, count }) => ({
  id,
  email,
  name,
  remaining,
  reason,
  count: count ?? 0,
});

export async function rotationReview(db, campaign, actor, input, write = false) {
  if (!available(campaign)) {
    if (!input) return { enabled: false };
    reject('Rotation unavailable.', 403);
  }
  const now = new Date();
  const saved = campaign.emailRotation ? JSON.parse(campaign.emailRotation) : null;
  const audience = await db.campaignLead.findMany({
    where: { campaignId: campaign.id, status: 'pending' },
    orderBy: { id: 'asc' },
    select: { leadId: true, lead: { select: { email: true, name: true } } },
  });
  const rows = await inventory(db, campaign, now);
  const missed = campaign.status === 'paused' && campaign.scheduleTimezone && campaign.scheduleError;
  const editable =
    !campaign.startedAt &&
    (campaign.status === 'draft' || !!missed) &&
    !(await db.message.count({ where: { campaignId: campaign.id } })) &&
    !(await db.campaignLead.count({ where: { campaignId: campaign.id, status: { not: 'pending' } } }));
  if (!input) {
    const assignments = new Map(saved?.assignments || []);
    return {
      enabled: true,
      editable,
      selected: saved?.ids || [],
      total: audience.length,
      rows: rows.map((r) =>
        summary({ ...r, count: audience.filter((a) => assignments.get(a.leadId) === r.id).length }),
      ),
      revision: campaign.updatedAt.toISOString(),
    };
  }
  if (!editable || input.revision !== campaign.updatedAt.toISOString())
    reject('Draft changed. Refresh before reviewing rotation.');
  const { ids, token } = input;
  if (
    !Array.isArray(ids) ||
    ids.length > 10 ||
    ids.length === 1 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0)
  )
    reject('Choose 2 to 10 distinct email senders or clear rotation.', 400);
  if (!ids.length && !saved) reject('No rotation is configured.');
  if (ids.length && !audience.length) reject('Prepare the audience before setting a rotation.');
  const chosen = ids.map((id) => rows.find((row) => row.id === id));
  if (chosen.some((r) => !r || r.reason)) reject('A selected sender is unavailable. Refresh the list.');
  if (new Set(chosen.map((s) => s.email.trim().toLowerCase())).size !== chosen.length)
    reject('Choose distinct sender addresses.');
  const plan = distribute(chosen, ids.length ? audience : []);
  if (!plan) reject('Insufficient combined capacity. Reduce the audience or change senders.');
  const config = {
    workspace: process.env.OUTBOUNDOS_WORKSPACE_ID,
    restricted: !!chosen[0]?.restricted,
    ids,
    identities: chosen.map((s) => s.identity),
    assignments: plan.assignments,
  };
  const review = createHmac('sha256', secret)
    .update(JSON.stringify([actor, campaign.id, input.revision, config, audience]))
    .digest('hex');
  if (!write) return { token: review, rows: plan.plans.map(summary), total: audience.length };
  if (token !== review) reject('The audience or sender plan changed. Preview again.');
  const result = await db.campaign.updateMany({
    where: { id: campaign.id, updatedAt: campaign.updatedAt, status: campaign.status, startedAt: null },
    data: {
      emailRotation: ids.length ? JSON.stringify(config) : null,
      ...(missed
        ? {
            status: 'draft',
            scheduledAt: null,
            scheduleTimezone: null,
            scheduleError: null,
            reviewedAudienceHash: null,
          }
        : {}),
    },
  });
  if (!result.count) reject('Draft changed. Refresh and try again.');
  await db.activityLog.create({
    data: {
      type: 'campaign_rotation',
      message: ids.length ? 'Email rotation reviewed.' : 'Email rotation cleared.',
      meta: JSON.stringify({ actor, campaignId: campaign.id, ids, counts: plan.plans.map((r) => r.count) }),
    },
  });
  return { saved: true };
}

export function rotationMap(campaign) {
  if (!campaign.emailRotation) return null;
  const config = JSON.parse(campaign.emailRotation);
  if (!available(campaign) || config.workspace !== process.env.OUTBOUNDOS_WORKSPACE_ID)
    reject('Restore the approved workspace settings before launching.');
  const identities = new Map(config.ids.map((id, i) => [id, config.identities[i]]));
  return new Map(
    config.assignments.map(([lead, id]) => [
      lead,
      { id, identity: identities.get(id), restricted: config.restricted },
    ]),
  );
}

export async function rotationIssue(db, campaign, leads, now) {
  const assignments = rotationMap(campaign);
  const rows = await inventory(db, campaign, now);
  const selected = new Map();
  for (const lead of leads) {
    const approved = assignments.get(lead.id);
    const row = rows.find((r) => r.id === approved?.id);
    if (!row || row.identity !== approved.identity || (approved.restricted && !row.restricted))
      return 'The audience or sender changed. Review the rotation again.';
    if (row.reason) return row.email + ' · ' + row.reason;
    if (!selected.has(row.id)) selected.set(row.id, { ...row, count: 0 });
    selected.get(row.id).count++;
  }
  // Validate fixed assignments without shifting any lead to a different sender.
  const planned = [...selected.values()];
  if (
    planned.some((row) => row.count > row.remaining) ||
    !distribute(
      planned.map((row) => ({ ...row, remaining: row.count })),
      leads.map((l) => ({ leadId: l.id })),
    )
  ) {
    return 'The approved rotation exceeds current capacity. Wait for capacity or review a new plan.';
  }
  return null;
}
