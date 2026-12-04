import { Router } from 'express';
import { requireRole } from '../auth/index.js';
import { leadListScope } from '../services/leadListFilters.js';
import { suppressedWhatsAppLeads } from '../services/whatsappSuppression.js';
import { editWhatsAppConsentTags, hasGlobalOptOut, whatsappConsentStatus } from '../utils/whatsappConsent.js';
import prisma from '../utils/prismaClient.js';

const router = Router();
const types = ['unrecorded', 'attested', 'opted_out'];
const auditType = 'whatsapp_consent_updated';
const path = '/leads/:id/whatsapp-consent';
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function findLead(db, req) {
  const id = Number(req.params.id);
  if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) throw fail(400, 'Choose a valid lead.');
  const lead = await db.lead.findFirst({
    where: { id, AND: await leadListScope(req) }, select: { id: true, tags: true },
  });
  if (!lead) throw fail(404, 'Lead not found.');
  return lead;
}

async function consentDetails(db, lead) {
  const [provider, last] = await Promise.all([
    suppressedWhatsAppLeads(db, [lead.id], null, { includeWorkspaceOptOut: false }),
    db.activityLog.findFirst({
      where: { leadId: lead.id, type: auditType }, orderBy: { id: 'desc' },
      select: { createdAt: true, meta: true },
    }),
  ]);
  return {
    status: whatsappConsentStatus(lead.tags),
    allChannelOptOut: hasGlobalOptOut(lead.tags),
    providerOptOut: provider.has(lead.id),
    updatedAt: last?.createdAt ?? null,
    reason: last ? JSON.parse(last.meta).reason : null,
  };
}

router.get(path, requireRole('manager'), async (req, res) => {
  try {
    const lead = await findLead(prisma, req);
    res.set('Cache-Control', 'private, no-store').json(await consentDetails(prisma, lead));
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Could not load WhatsApp consent.' });
  }
});

router.patch(path, requireRole('manager'), async (req, res) => {
  try {
    const { status, expectedStatus, reason: input } = req.body ?? {};
    const reason = typeof input === 'string' ? input.trim() : '';
    if (!types.includes(status) || !types.includes(expectedStatus)) throw fail(400, 'Choose a valid WhatsApp consent status.');
    if (!reason || reason.length > 240) throw fail(400, 'Enter a reason of up to 240 characters.');
    const lead = await prisma.$transaction(async tx => {
      const current = await findLead(tx, req);
      const previous = whatsappConsentStatus(current.tags);
      if (previous !== expectedStatus) throw fail(409, 'Consent changed. Review the current status and try again.');
      if (status === previous) return current;
      if (previous === 'opted_out' && (status === 'unrecorded' || hasGlobalOptOut(current.tags))) {
        throw fail(409, 'Keep the opt-out unless the customer gives new permission. All-channel opt-outs remain in force.');
      }
      const tags = editWhatsAppConsentTags(current.tags, status);
      await tx.lead.update({ where: { id: current.id }, data: { tags } });
      // Queued first touch and follow-ups must not come back after a later edit.
      if (status === 'opted_out' || previous === 'opted_out') await tx.message.updateMany({
        where: { leadId: current.id, direction: 'outbound', channel: 'whatsapp', OR: [
          { status: { in: ['pending', 'queued'] } },
          { status: 'sending', providerStatusReason: 'whatsapp_preparing' },
        ] },
        data: { status: 'cancelled', providerStatusReason: 'whatsapp_marketing_opted_out' },
      });
      await tx.activityLog.create({ data: {
        leadId: current.id, type: auditType, message: 'WhatsApp consent updated',
        meta: JSON.stringify({ actorId: req.user.id, from: previous, to: status, reason }),
      } });
      return { ...current, tags };
    });
    res.set('Cache-Control', 'private, no-store').json(await consentDetails(prisma, lead));
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Could not save WhatsApp consent.' });
  }
});

export default router;
