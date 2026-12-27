import { createHash, randomUUID } from 'node:crypto';
import { revenueEnabled } from '../utils/revenueTools.js';
import { workspaceTimezone, isSameZonedDay } from '../utils/workspaceTime.js';
import { senderOutcomes } from './senderOutcomes.js';
import { loadWarmup, warmupState } from './emailWarmup.js';
import { credentialState } from './whatsappProviders.js';
import { whatsappDispatchUsage } from './whatsappDispatch.js';
import { isOutreachPaused } from './outreachPause.js';

const channels = ['email', 'whatsapp'];
const pauseKey = (channel, id) => 'sender.pause.' + channel + '.' + id;
const orderKey = (channel) => 'sender.order.' + channel;
const revision = (value) =>
  createHash('sha256')
    .update(JSON.stringify([process.env.OUTBOUNDOS_WORKSPACE_ID, value]))
    .digest('hex');
const invalid = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const stale = () => invalid(409, 'Sender settings changed. Refresh and check the current settings.');
const validId = (id) => Number.isInteger(id) && id > 0 && id <= 2147483647;

function pauseState(row) {
  if (!row) return { paused: false };
  const state = JSON.parse(row.value);
  if (typeof state?.paused !== 'boolean' || !state.version) throw new Error('Invalid sender pause.');
  return state;
}

export async function senderPaused(db, channel, id) {
  if (!revenueEnabled()) return false;
  if (!channels.includes(channel) || !validId(id)) throw invalid(400, 'Choose a valid sender.');
  return pauseState(await db.systemConfig.findUnique({ where: { key: pauseKey(channel, id) } })).paused;
}

function store(db, channel) {
  if (channel === 'email') return db.emailAccount;
  if (channel === 'whatsapp') return db.whatsAppAccount;
  throw invalid(400, 'Choose email or WhatsApp.');
}

function priority(row, ids) {
  if (!row) return ids;
  const saved = JSON.parse(row.value);
  if (!Array.isArray(saved?.ids) || !saved.ids.every(validId) || !saved.version)
    throw new Error('Invalid sender order.');
  const remaining = new Set(ids);
  // A deleted account can never re-enter a pool. New accounts follow the saved list.
  const active = saved.ids.filter((id) => remaining.delete(id));
  return [...active, ...remaining];
}

export async function senderOrder(db, channel) {
  if (!revenueEnabled()) return [];
  const table = store(db, channel);
  const row = await db.systemConfig.findUnique({ where: { key: orderKey(channel) } });
  if (!row) return [];
  const accounts = await table.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  return priority(
    row,
    accounts.map((a) => a.id),
  );
}

// Keep volatile usage counters out of the revision. An ordinary send should
// not invalidate an admin's review of the sender's identity and controls.
function identity(channel, account) {
  return [
    channel,
    account.id,
    account.name,
    account.email,
    account.provider,
    account.enabled,
    account.role,
    account.phone,
    account.cloudApiPhoneId,
    account.ycloudPhoneNumber,
    account.metaWabaId,
    account.ycloudWabaId,
    account.dailyLimit,
    account.hourlyLimit,
    account.createdAt,
  ];
}

function controls(channel, account, row) {
  const state = pauseState(row);
  return { paused: state.paused, revision: revision([identity(channel, account), state]) };
}

function orderRevision(channel, accounts, row) {
  return revision([channel, accounts.map((a) => identity(channel, a)), row?.value]);
}

export async function updateSenderControl(tx, actorId, channel, target, input) {
  if (!revenueEnabled()) throw invalid(404, 'Sender controls are unavailable.');
  if (!actorId || actorId === 'mcp-service') throw invalid(403, 'A signed-in administrator is required.');
  const table = store(tx, channel);
  if (!input || Object.keys(input).length !== 2 || typeof input.revision !== 'string')
    throw invalid(400, 'Review the current settings.');
  const order = target === 'order';
  const id = Number(target);
  if (!order && (!validId(id) || String(id) !== target)) throw invalid(400, 'Choose a valid sender.');
  const key = order ? orderKey(channel) : pauseKey(channel, id);
  const row = await tx.systemConfig.findUnique({ where: { key } });
  let change, message;
  if (order) {
    const accounts = await table.findMany({ orderBy: { id: 'asc' } });
    if (input.revision !== orderRevision(channel, accounts, row)) throw stale();
    const members = new Set(accounts.map((a) => a.id));
    if (
      !Array.isArray(input.ids) ||
      !input.ids.length ||
      input.ids.length !== members.size ||
      !input.ids.every((item) => members.delete(item))
    )
      throw invalid(400, 'Include every sender for this channel exactly once.');
    change = { ids: input.ids };
    message = 'Automatic sender priority saved.';
  } else {
    if (typeof input.paused !== 'boolean') throw invalid(400, 'Choose pause or resume.');
    const account = await table.findUnique({ where: { id } });
    if (!account) throw invalid(404, 'Sender not found.');
    const current = controls(channel, account, row);
    if (current.revision !== input.revision || current.paused === input.paused) throw stale();
    change = { paused: input.paused };
    message = input.paused ? 'Automated outreach paused for sender.' : 'Automated outreach resumed for sender.';
  }
  const value = JSON.stringify({ ...change, version: randomUUID() });
  await tx.systemConfig.upsert({ where: { key }, create: { key, value }, update: { value } });
  await tx.activityLog.create({
    data: {
      type: order ? 'sender_order' : 'sender_pause',
      message,
      meta: JSON.stringify({ actorId, channel, ...(!order && { id }), ...change }),
    },
  });
  return { saved: true };
}

async function emailChecks(db, accounts, now) {
  const [outcomes, usage] = await Promise.all([
    senderOutcomes(db, 7, now),
    db.message.groupBy({
      by: ['emailAccountId'],
      where: {
        channel: 'email',
        direction: 'outbound',
        status: { in: ['sending', 'sent', 'delivered', 'read'] },
        sentAt: { gte: new Date(+now - 3600000) },
      },
      _count: true,
    }),
  ]);
  const facts = new Map(outcomes.senders.map((row) => [row.id, row]));
  const recent = new Map(usage.map((row) => [row.emailAccountId, row._count]));
  const shared = accounts.some((a) => a.provider === 'brevo')
    ? await (await import('./emailService.js')).default.getBrevoDailyCapacity({ readOnly: true, db })
    : null;
  return Promise.all(
    accounts.map(async (account) => {
      const { id, email, provider, hourlyLimit, dailyLimit } = account;
      const stats = facts.get(id);
      const plan = await loadWarmup(db, id);
      const ramp = plan && warmupState(plan, account, stats, now);
      const sharedRemaining = provider === 'brevo' ? (shared.get(id)?.remaining ?? 0) : null;
      return {
        name: email,
        provider,
        hourlyLimit,
        hourlyUsed: recent.get(id) ?? 0,
        dailyLimit: ramp?.limit ?? dailyLimit,
        dailyUsed: isSameZonedDay(account.lastResetAt, now) ? account.sentToday : 0,
        warmup: !!plan,
        sharedRemaining,
        reason: !account.enabled
          ? 'Sender disabled.'
          : account.status !== 'verified'
            ? 'Verify this sender.'
            : sharedRemaining === 0
              ? 'Shared Brevo allowance used.'
              : (ramp?.reason ?? null),
        accepted: stats?.accepted ?? 0,
        delivered: stats?.delivered ?? 0,
        bounced: stats?.bounced ?? 0,
        complaints: stats?.complaints ?? 0,
      };
    }),
  );
}

async function whatsappChecks(db, accounts, now) {
  const totals = await db.message.groupBy({
    by: ['waAccount', 'status'],
    where: {
      channel: 'whatsapp',
      direction: 'outbound',
      waMessageId: { not: null },
      sentAt: { gte: new Date(+now - 7 * 86400000), lt: now },
    },
    _count: true,
  });
  const facts = new Map();
  for (const row of totals) {
    const stats = facts.get(row.waAccount) || { accepted: 0, delivered: 0 };
    stats.accepted += row._count;
    if (['delivered', 'read'].includes(row.status)) stats.delivered += row._count;
    facts.set(row.waAccount, stats);
  }
  return Promise.all(
    accounts.map(async (account) => ({
      name: account.name,
      provider: account.provider,
      ...(await whatsappDispatchUsage(account, now, db)),
      warmup: false,
      sharedRemaining: null,
      reason: !account.enabled
        ? 'Sender disabled.'
        : account.role !== 'outreach'
          ? 'Reserved for client relations.'
          : !credentialState(account).ready
            ? 'Connect this sender.'
            : null,
      ...(facts.get(account.id) || { accepted: 0, delivered: 0 }),
      bounced: null,
      complaints: null,
    })),
  );
}

export async function senderReport(db, now = new Date()) {
  if (!revenueEnabled()) return { available: false };
  const rows = await db.systemConfig.findMany({
    where: { OR: [{ key: { startsWith: 'sender.pause.' } }, { key: { startsWith: 'sender.order.' } }] },
  });
  const stored = new Map(rows.map((row) => [row.key, row]));
  const senders = [];
  const orderRevisions = {};
  const configuredOrder = {};
  for (const channel of channels) {
    const accounts = await store(db, channel).findMany({ orderBy: { id: 'asc' } });
    const checks =
      channel === 'email' ? await emailChecks(db, accounts, now) : await whatsappChecks(db, accounts, now);
    const order = stored.get(orderKey(channel));
    orderRevisions[channel] = orderRevision(channel, accounts, order);
    configuredOrder[channel] = !!order;
    const byId = new Map(
      accounts.map((account, i) => {
        const { id } = account;
        const state = controls(channel, account, stored.get(pauseKey(channel, id)));
        const check = checks[i];
        const reason =
          check.reason ||
          (check.dailyUsed >= check.dailyLimit
            ? 'Daily limit reached.'
            : check.hourlyUsed >= check.hourlyLimit
              ? 'Hourly limit reached.'
              : null);
        return [id, { id, channel, ...state, ...check, reason, ready: !reason && !state.paused }];
      }),
    );
    for (const id of priority(order, [...byId.keys()])) senders.push(byId.get(id));
  }
  return {
    available: true,
    timezone: workspaceTimezone(),
    workspacePaused: await isOutreachPaused(db),
    orderRevisions,
    configuredOrder,
    senders,
  };
}
