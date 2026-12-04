import { createHash } from 'node:crypto';
import { Router } from 'express';
import { requireRole } from '../auth/index.js';
import { inputSelection, leadSelectionWhere, maximumLeadSelection } from '../services/leadSelection.js';
import { writeLeadPause } from '../services/leadOutreachPause.js';
import { cancelQueuedWhatsApp, consentAudit } from '../services/leadWhatsAppConsent.js';
import { suppressedWhatsAppLeads } from '../services/whatsappSuppression.js';
import { liveOwner } from '../services/intakeAssignment.js';
import workspaceMembers from '../services/workspaceMembers.js';
import { memberAssignmentData } from '../utils/workspaceMember.js';
import { editWhatsAppConsentTags, protectsWhatsAppConsent, whatsappConsentStatus } from '../utils/whatsappConsent.js';
import prisma from '../utils/prismaClient.js';

const router = Router();
const stages = ['new', 'contacted', 'replied', 'engaged', 'closed'];
const consentStatuses = ['attested', 'unrecorded', 'opted_out'];
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function inputChange(change, user) {
  const { action, value, reason } = change ?? {};
  if (['pause', 'resume', 'delete'].includes(action)) return { action };
  if (action === 'status' && stages.includes(value)) return { action, value };
  if (action === 'consent' && consentStatuses.includes(value)) {
    if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 240) throw fail(400, 'Enter a consent reason of up to 240 characters.');
    return { action, value, reason: reason.trim() };
  }
  if (action === 'tag' || action === 'untag') {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 100 || value.includes(',')) {
      throw fail(400, 'Enter one tag of up to 100 characters, without commas.');
    }
    if (protectsWhatsAppConsent(value.trim().toLowerCase())) throw fail(400, 'Use WhatsApp consent to change consent records.');
    return { action, value: value.trim() };
  }
  if (action === 'assign') {
    if (value !== null && (typeof value !== 'string' || !value)) throw fail(400, 'Choose a team member.');
    const member = value === null ? null : await workspaceMembers.resolve(user, value);
    return { action, value, assignment: memberAssignmentData(member) };
  }
  throw fail(400, 'Choose a valid bulk change.');
}

async function review(db, req, selection, change) {
  const where = await leadSelectionWhere(db, req, selection);
  const rows = await db.lead.findMany({
    where, take: maximumLeadSelection + 1, orderBy: { id: 'asc' },
    select: {
      id: true, name: true, source: true, status: true, tags: true, assignedMemberKey: true, assignedToId: true,
      ...(change.action === 'delete' && {
        emailOptOut: true, emailStatus: true, _count: { select: { salesOrders: true } }, customer: { select: { id: true } },
      }),
    },
  });
  if (rows.length > maximumLeadSelection) throw fail(400, 'Narrow the selection to 20,000 leads or fewer.');
  const { action, value } = change;
  const [protectedIds, owner] = await Promise.all([
    action === 'delete' || (action === 'consent' && value === 'attested')
      ? suppressedWhatsAppLeads(db, rows.map(row => row.id)) : new Set(),
    action === 'assign' ? liveOwner(db) : null,
  ]);
  const blocked = new Map();
  const eligible = [];
  let unchanged = 0;
  for (const lead of rows) {
    const consent = whatsappConsentStatus(lead.tags);
    const hasTag = (lead.tags ?? '').split(',').some(tag => tag.trim().toLowerCase() === String(value).toLowerCase());
    const liveIndiaMart = /^indiamart_live(?:_|$)/.test(lead.source);
    let reason;
    if (action === 'delete') {
      if (lead.customer || lead._count.salesOrders) reason = 'Linked to a customer or order';
      else if (protectedIds.has(lead.id) || lead.emailOptOut || ['unsubscribed', 'suppressed', 'complained'].includes(lead.emailStatus)) {
        reason = 'Consent suppression must be retained';
      } else if (liveIndiaMart && lead.status !== 'paused') reason = 'Live IndiaMART lead with active outreach';
    } else if (action === 'assign' && liveIndiaMart && owner && owner !== change.assignment.assignedMemberKey) {
      reason = 'Assigned by the IndiaMART first-touch policy';
    } else if (action === 'consent' && value !== 'opted_out' && (consent === 'opted_out' || protectedIds.has(lead.id))) {
      reason = 'Existing WhatsApp opt-out';
    }
    if (reason) {
      blocked.set(reason, (blocked.get(reason) ?? 0) + 1);
      continue;
    }
    if ((action === 'consent' && consent === value) ||
        (action === 'status' && lead.status === value) ||
        (action === 'pause' && lead.status === 'paused') ||
        (action === 'resume' && lead.status !== 'paused') ||
        (action === 'tag' && hasTag) || (action === 'untag' && !hasTag) ||
        (action === 'assign' && lead.assignedMemberKey === change.assignment.assignedMemberKey && lead.assignedToId === change.assignment.assignedToId)) {
      unchanged += 1;
      continue;
    }
    eligible.push(lead);
  }
  const token = createHash('sha256').update(JSON.stringify([
    req.user.id, change, rows.map(row => row.id), eligible.map(row => row.id), [...blocked],
  ])).digest('hex');
  return {
    eligible,
    result: {
      selected: rows.length, affected: eligible.length, unchanged, token,
      skipped: [...blocked].map(([reason, count]) => ({ reason, count })),
      samples: eligible.slice(0, 5).map(({ id, name }) => ({ id, name })),
    },
  };
}

async function execute(tx, leads, change, user) {
  const { action, value } = change;
  const leadIds = leads.map(lead => lead.id);
  if (action === 'pause' || action === 'resume') {
    return (await writeLeadPause(tx, leadIds, { paused: action === 'pause', user })).updated;
  }
  if (action === 'delete') return (await tx.lead.deleteMany({ where: { id: { in: leadIds } } })).count;
  if (action === 'status' || action === 'assign') {
    const data = action === 'status' ? { status: value, statusBeforePause: null } : change.assignment;
    return (await tx.lead.updateMany({ where: { id: { in: leadIds } }, data })).count;
  }
  const batches = new Map();
  for (const lead of leads) {
    let tags;
    if (action === 'consent') tags = editWhatsAppConsentTags(lead.tags, value);
    else {
      const existing = (lead.tags ?? '').split(',').map(tag => tag.trim()).filter(Boolean);
      tags = (action === 'tag' ? [...existing, value] : existing.filter(tag => tag.toLowerCase() !== value.toLowerCase())).join(', ') || null;
    }
    if (!batches.has(tags)) batches.set(tags, []);
    batches.get(tags).push(lead.id);
  }
  for (const [tags, ids] of batches) await tx.lead.updateMany({ where: { id: { in: ids } }, data: { tags } });
  if (action === 'consent') {
    if (value === 'opted_out') await cancelQueuedWhatsApp(tx, leadIds);
    await tx.activityLog.createMany({ data: leads.map(lead => consentAudit(
      lead.id, user, whatsappConsentStatus(lead.tags), value, change.reason,
    )) });
  }
  return leads.length;
}

for (const preview of [true, false]) {
  router.post(preview ? '/leads/bulk-edit/preview' : '/leads/bulk-edit', requireRole('manager'), async (req, res) => {
    try {
      const selection = inputSelection(req.body?.selection);
      const change = await inputChange(req.body?.change, req.user);
      if (preview) return res.set('Cache-Control', 'private, no-store').json((await review(prisma, req, selection, change)).result);
      const response = await prisma.$transaction(async tx => {
        const { eligible, result } = await review(tx, req, selection, change);
        if (!result.affected || result.token !== req.body.token) throw fail(409, 'The selection changed. Review the affected leads again.');
        if (change.action === 'delete' && req.body.confirmation !== `DELETE ${result.affected}`) {
          throw fail(400, 'Enter the displayed delete confirmation.');
        }
        const updated = await execute(tx, eligible, change, req.user);
        if (updated !== result.affected) throw fail(409, 'The selection changed. Review the affected leads again.');
        await tx.activityLog.create({ data: {
          type: 'lead_bulk_edit', message: change.action === 'delete' ? 'Leads deleted in bulk' : 'Leads edited in bulk',
          meta: JSON.stringify({ actorId: req.user.id, action: change.action, count: updated }),
        } });
        return { updated };
      }, { timeout: 30_000 });
      res.json(response);
    } catch (error) {
      res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Could not complete the bulk lead change.' });
    }
  });
}

export default router;
