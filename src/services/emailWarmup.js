import { revenueEnabled } from '../utils/revenueTools.js';
import { isSameZonedDay, workspaceTimezone, zonedParts } from '../utils/workspaceTime.js';
import { senderOutcomes } from './senderOutcomes.js';

const keyFor = (id) => 'email.warmup.' + id;
const defaults = {
  enabled: false,
  initial: 5,
  increment: 5,
  ceiling: 25,
  startHour: 9,
  endHour: 17,
  restDays: [0, 6],
};
const badInput = (message) => Object.assign(new Error(message), { statusCode: 400 });

export function validateWarmup(input) {
  if (
    !input ||
    typeof input.enabled !== 'boolean' ||
    Object.keys(input).some((key) => !Object.hasOwn(defaults, key))
  ) {
    throw badInput('Provide only the warmup settings.');
  }
  const { initial, increment, ceiling, startHour, endHour, restDays } = input;
  if (
    ![initial, increment, ceiling].every((n) => Number.isInteger(n) && n >= 1 && n <= 10000) ||
    initial > ceiling
  ) {
    throw badInput('Use whole limits from 1 to 10,000. Start at or below the ceiling.');
  }
  if (
    !Number.isInteger(startHour) ||
    !Number.isInteger(endHour) ||
    startHour < 0 ||
    startHour >= endHour ||
    endHour > 24
  ) {
    throw badInput('Choose whole hours with a start before the end, from 0 to 24.');
  }
  if (
    !Array.isArray(restDays) ||
    restDays.length >= 7 ||
    restDays.length !== new Set(restDays).size ||
    restDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  ) {
    throw badInput('Choose distinct rest days and leave at least one active day.');
  }
  return input;
}

function readPlan(row) {
  if (!row) return { ...defaults, startedAt: null };
  const { startedAt, ...settings } = JSON.parse(row.value);
  if (typeof startedAt !== 'string' || !Number.isFinite(Date.parse(startedAt)))
    throw new Error('Invalid warmup start.');
  return { ...validateWarmup(settings), startedAt };
}

// Count local calendar days, including 23- and 25-hour days. Rest days do not
// advance the ramp. A plan never raises the sender's existing daily limit.
export function warmupState(plan, account, facts, now, zone = workspaceTimezone()) {
  const sentToday = isSameZonedDay(account.lastResetAt || now, now, zone) ? account.sentToday : 0;
  if (!plan.enabled) return { sentToday, limit: account.dailyLimit, reason: null };
  const first = zonedParts(new Date(plan.startedAt), zone);
  const today = zonedParts(now, zone);
  const day = (p) => Date.UTC(p.year, p.month, p.day) / 86400000;
  const elapsed = Math.max(0, day(today) - day(first));
  let active = Math.floor(elapsed / 7) * (7 - plan.restDays.length);
  for (let i = 0; i < elapsed % 7; i++) {
    if (!plan.restDays.includes((first.weekday + i) % 7)) active++;
  }
  const limit = Math.min(account.dailyLimit, plan.ceiling, plan.initial + active * plan.increment);
  let reason = null;
  if (!facts) reason = 'Sender outcomes unavailable.';
  else if (facts.accepted && facts.complaints * 1000 >= facts.accepted * 3)
    reason = 'Complaint rate reached 0.3%.';
  else if (facts.bounced * 100 > facts.accepted * 2) reason = 'Hard bounce rate exceeds 2%.';
  else if (plan.restDays.includes(today.weekday)) reason = 'Rest day.';
  else if (today.hours < plan.startHour || today.hours >= plan.endHour) reason = 'Outside warmup hours.';
  else if (sentToday >= limit) reason = 'Warmup limit reached today.';
  return { sentToday, limit, reason };
}

export async function loadWarmup(db, accountId) {
  if (!revenueEnabled()) return null;
  const plan = readPlan(await db.systemConfig.findUnique({ where: { key: keyFor(accountId) } }));
  return plan.enabled ? plan : null;
}

export async function warmupCapacity(db, account, now = new Date()) {
  const plan = await loadWarmup(db, account.id);
  if (!plan) return { limit: account.dailyLimit, reason: null };
  const report = await senderOutcomes(db, 7, now);
  return warmupState(
    plan,
    account,
    report.senders.find((row) => row.id === account.id),
    now,
  );
}

export async function warmupReport(db, now = new Date()) {
  if (!revenueEnabled()) return { available: false };
  const timezone = workspaceTimezone();
  const accounts = await db.emailAccount.findMany({
    select: { id: true, email: true, dailyLimit: true, sentToday: true, lastResetAt: true },
    orderBy: { id: 'asc' },
  });
  const rows = await db.systemConfig.findMany({ where: { key: { in: accounts.map((a) => keyFor(a.id)) } } });
  const stored = new Map(rows.map((row) => [row.key, row]));
  const outcomes = rows.length ? (await senderOutcomes(db, 7, now)).senders : [];
  const senders = accounts.map((account) => {
    const { id, email, dailyLimit } = account;
    const plan = readPlan(stored.get(keyFor(id)));
    return {
      id,
      email,
      dailyLimit,
      plan,
      ...warmupState(
        plan,
        account,
        outcomes.find((row) => row.id === id),
        now,
        timezone,
      ),
    };
  });
  return { available: true, timezone, senders };
}

export async function saveWarmup(db, id, settings, now = new Date()) {
  if (!revenueEnabled()) throw Object.assign(new Error('Warmup is unavailable.'), { statusCode: 404 });
  validateWarmup(settings);
  if (!(await db.emailAccount.findUnique({ where: { id }, select: { id: true } }))) {
    throw Object.assign(new Error('Sender not found.'), { statusCode: 404 });
  }
  const key = keyFor(id);
  const current = await loadWarmup(db, id);
  const startedAt = current?.startedAt ?? now.toISOString();
  const value = JSON.stringify({ ...settings, startedAt });
  await db.systemConfig.upsert({ where: { key }, create: { key, value }, update: { value } });
}
