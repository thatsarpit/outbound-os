import { createHash, createHmac, randomBytes } from 'node:crypto';
import { secretsMatch } from '../utils/secretsMatch.js';
import { isOutreachPaused } from './outreachPause.js';
import { suppressedWhatsAppLeads } from './whatsappSuppression.js';
import { planSequence, nextDue } from './sequencePlan.js';

// A review belongs to this workspace process. A restart simply requires a fresh preview.
const reviewKey = randomBytes(32);
const lifetime = 15 * 60_000;
const conflict = (message, code) => { throw Object.assign(new Error(message), { statusCode: 409, code }); };
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const current = draft => ({ draftId: draft.id, draftVersion: draft.version });

export async function editableDraft(db, id) {
  const active = await db.sequenceEnrollment.findFirst({ where: { draftId: id, status: { in: ['active', 'scheduled', 'submitting'] } }, select: { id: true } });
  if (active) conflict('Finish or stop active reviews before editing or deleting this sequence. You can save a copy.', 'active_sequence_reviews');
}

async function loadDraft(db, id, version) {
  const draft = await db.sequenceDraft.findUnique({ where: { id } });
  if (!draft || (version !== undefined && draft.version !== version)) conflict('The draft changed. Reopen it to review again.');
  return { ...draft, steps: JSON.parse(draft.steps) };
}

async function loadAudience(db, ids) {
  const leads = await db.lead.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, name: true, company: true, country: true, product: true, mobile: true, waUserId: true,
      email: true, status: true, emailStatus: true, isOnWhatsApp: true, tags: true, emailOptOut: true,
      emailOptOutAt: true, emailMarketingConsent: true, emailMarketingConsentAt: true,
      emailMarketingConsentSource: true, convertedAt: true, repliedAt: true, telegramStatus: true, imessageStatus: true,
      messages: { where: { OR: [{ direction: 'inbound' }, { status: 'bounced' }] }, orderBy: { id: 'desc' }, select: { direction: true, status: true }, take: 1 },
    },
  });
  const suppressed = await suppressedWhatsAppLeads(db, ids);
  return new Map(leads.map(({ messages, ...lead }) => [lead.id, {
    ...lead, hasInbound: messages[0]?.direction === 'inbound', previousBounce: messages[0]?.status === 'bounced', suppressed: suppressed.has(lead.id),
  }]));
}

function evaluate(draft, lead, at) {
  const result = planSequence(draft.steps, lead, at);
  if (lead.previousBounce) result.reasons.push('A previous message bounced.');
  if (lead.suppressed && !result.reasons.length) result.reasons.push('WhatsApp suppression is recorded for this lead.');
  return result;
}

function audit(db, actorId, draftId, action, details) {
  return db.activityLog.create({ data: {
    type: 'sequence_review', message: 'Sequence review · ' + action,
    meta: JSON.stringify({ actorId, draftId, ...details }),
  } });
}

export async function reviewAudience(db, actorId, id, { version, leadIds, reviewToken }, enroll) {
  const draft = await loadDraft(db, id, version);
  const now = Date.now();
  const time = enroll ? Number(String(reviewToken).split('.')[0]) : now;
  if (!Number.isSafeInteger(time) || time > now || now - time > lifetime) conflict('Preview the current audience before approving.');
  const leads = await loadAudience(db, leadIds);
  if (leads.size !== leadIds.length) conflict('A lead is unavailable. Refresh the audience.');
  const records = await db.sequenceEnrollment.findMany({ where: current(draft), select: { leadId: true } });
  const existing = new Set(records.map(row => row.leadId));
  const paused = await isOutreachPaused(db);
  const recipients = leadIds.map(leadId => {
    const lead = leads.get(leadId);
    const { reasons, steps } = evaluate(draft, lead, new Date(time));
    if (existing.has(leadId)) reasons.push('Already enrolled in this revision.');
    if (paused) reasons.push('Workspace outreach is paused.');
    return { leadId, name: lead.name, reasons, steps: reasons.length ? [] : steps };
  });
  const signature = createHmac('sha256', reviewKey)
    .update(JSON.stringify([actorId, time, draft, leadIds.map(key => leads.get(key)), recipients])).digest('hex');
  const token = time + '.' + signature;
  if (!enroll) return { reviewToken: token, recipients };
  const eligible = recipients.filter(row => !row.reasons.length);
  if (!eligible.length || !secretsMatch(reviewToken, token)) conflict('The audience or eligibility changed. Preview again.');
  if (existing.size + eligible.length > 100) conflict('Each revision supports 100 reviews. Save a copy for another batch.');
  const { count } = await db.sequenceEnrollment.createMany({ data: eligible.map(row => ({
    ...current(draft), leadId: row.leadId, fingerprint: fingerprint(leads.get(row.leadId)),
    dueAt: new Date(row.steps[0].dueAt),
  })) });
  await audit(db, actorId, id, 'Audience approved for manual review', { version, count, leadIds: eligible.map(r => r.leadId) });
  return { count };
}

function exitReason(row, lead, plan) {
  return plan.reasons[0] || (fingerprint(lead) !== row.fingerprint ? 'Lead details changed. Review a new copy.' : null);
}

async function advance(db, actorId, row, data) {
  const updated = await db.sequenceEnrollment.update({
    where: { id: row.id, version: row.version, status: 'active' },
    data: { ...data, version: { increment: 1 } },
  });
  await audit(db, actorId, row.draftId, data.status === 'stopped' ? 'Stopped' : 'Step reviewed', {
    entryId: row.id, leadId: row.leadId, stepIndex: row.stepIndex, reason: data.reason,
  });
  return updated;
}

// GET is a projection. The explicit refresh persists exits, even if the operator never opens a step.
export async function readQueue(db, actorId, id, sync) {
  const draft = await loadDraft(db, id);
  const rows = await db.sequenceEnrollment.findMany({
    where: { ...current(draft), deliveryConfig: null }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
  });
  const leads = await loadAudience(db, rows.map(row => row.leadId));
  const entries = [];
  for (let row of rows) {
    const lead = leads.get(row.leadId);
    let step = null;
    if (row.status === 'active') {
      const plan = evaluate(draft, lead, row.createdAt);
      const reason = exitReason(row, lead, plan);
      if (reason) {
        const changes = { status: 'stopped', reason };
        row = sync ? await advance(db, actorId, row, changes) : { ...row, ...changes };
      } else {
        step = { ...plan.steps[row.stepIndex], dueAt: row.dueAt.toISOString() };
      }
    }
    const { id: entryId, leadId, version, status, reason, stepIndex, dueAt } = row;
    entries.push({ id: entryId, name: lead.name, leadId, version, status, reason, stepIndex, dueAt, stepCount: draft.steps.length, step });
  }
  return { entries };
}

export async function updateQueue(db, actorId, id, entryId, { version, action }) {
  const draft = await loadDraft(db, id);
  const row = await db.sequenceEnrollment.findFirst({ where: { ...current(draft), id: entryId, version, deliveryConfig: null, status: 'active' } });
  if (!row) conflict('The review changed. Refresh the queue.');
  if (action === 'stop') {
    await advance(db, actorId, row, { status: 'stopped', reason: 'Stopped by a manager.' });
    return { ok: true };
  }
  const lead = (await loadAudience(db, [row.leadId])).get(row.leadId);
  const now = new Date();
  const reason = exitReason(row, lead, evaluate(draft, lead, now));
  if (reason) {
    // Commit the exit before the route returns the conflict to the reviewer.
    await advance(db, actorId, row, { status: 'stopped', reason });
    return { error: reason };
  }
  if (await isOutreachPaused(db)) conflict('Workspace outreach is paused.');
  if (row.dueAt > now) conflict('This step is not due yet.');
  const stepIndex = row.stepIndex + 1;
  const next = draft.steps[stepIndex];
  await advance(db, actorId, row, next ? {
    stepIndex, dueAt: nextDue(now, next.delayHours, lead.country),
  } : { status: 'completed' });
  return { ok: true };
}

export { loadDraft, loadAudience, evaluate, audit, fingerprint, current };
