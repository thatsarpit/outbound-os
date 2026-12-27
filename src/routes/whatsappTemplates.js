import prisma from '../utils/prismaClient.js';
import { requireRole } from '../auth/index.js';
import { Router } from 'express';
import whatsappCloudApi from '../services/whatsappCloudApi.js';

const router = Router();

if (process.env.OUTBOUNDOS_WORKSPACE_ID) {
  const enabled = () => process.env.WORKSPACE_WHATSAPP_SETUP === 'true'
    && (process.env.LEAD_SYNC_ENCRYPTION_KEY?.trim().length || 0) >= 32;
  router.get('/setup', (_req, res) => res.json({
    enabled: enabled(),
    metaReady: Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN && process.env.META_APP_SECRET),
  }));
  router.patch('/accounts/:id/cloud-credentials', requireRole('admin'), async (req, res, next) => {
    if (!enabled()) return res.status(403).json({ error: 'Ask your operator to enable WhatsApp callbacks and encryption.' });
    if (!['meta', 'ycloud'].includes(req.body?.provider)) return res.status(400).json({ error: 'Choose Meta or YCloud.' });
    if (req.body.provider === 'meta' && !(process.env.META_WEBHOOK_VERIFY_TOKEN && process.env.META_APP_SECRET)) {
      return res.status(409).json({ error: 'Set the Meta app secret and webhook verify token on this workspace first.' });
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.sendStatus(400);
    try {
      const saved = await prisma.whatsAppAccount.findUnique({ where: { id } });
      if (!saved) return res.sendStatus(404);
      if (req.body.provider === 'meta') {
        const phone = String(req.body.metaPhoneNumberId || '').trim();
        if (!/^\d{1,32}$/.test(phone) || !(saved.cloudApiToken || String(req.body.metaAccessToken || '').trim())) {
          return res.status(400).json({ error: 'Enter a numeric phone number ID and a Meta access token.' });
        }
        if (await prisma.whatsAppAccount.findFirst({ where: { provider: 'meta', cloudApiPhoneId: phone, id: { not: id } } })) {
          return res.status(409).json({ error: 'This phone number ID is already connected to another account.' });
        }
      } else if (!(saved.ycloudWebhookSecret || String(req.body.ycloudWebhookSecret || '').trim())
          || !(saved.ycloudApiKey || String(req.body.ycloudApiKey || '').trim())) {
        return res.status(400).json({ error: 'Enter both the YCloud API key and webhook signing secret.' });
      }
      next();
    } catch {
      res.status(503).json({ error: 'Could not check this WhatsApp account.' });
    }
  });
}

router.get('/accounts/:id/templates', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'A positive account ID is required.' });
  try {
    const result = await whatsappCloudApi.listApprovedTemplates(id);
    if (!result.ok) return res.status(result.status).json({ error: result.message, reason: result.reason });
    res.json({ accountId: id, templates: result.templates });
  } catch {
    res.status(502).json({ error: 'Could not load WhatsApp templates. Check the account connection and try again.' });
  }
});

export default router;
