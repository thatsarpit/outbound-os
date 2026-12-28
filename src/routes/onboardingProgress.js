import { Router } from 'express';
import { createHash } from 'node:crypto';
import prisma from '../utils/prismaClient.js';
import { channelPreference } from '../services/workspaceChannels.js';
import { credentialState } from '../services/whatsappProviders.js';
import { campaignLaunchReview, requireCampaignLaunchReview } from '../services/campaignLaunchReview.js';

const router = Router();
const key = 'onboarding.campaign-review';
// Bind the setup acknowledgment to the same snapshot checked at launch. Never
// store a usable launch token or a copy of the audience in workspace settings.
const snapshot = token => createHash('sha256').update('setup-review:' + token).digest('hex');
const parseId = value => /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647 ? Number(value) : null;
function drafts(channels) {
  const eligible = ['email', 'whatsapp'].filter(id => !channels || channels.includes(id));
  if (eligible.length === 2) eligible.push('both');
  return { status: 'draft', channel: { in: eligible } };
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!req.user?.id || req.user.id === 'mcp-service' || req.user.delegated || req.user.orgId === 'service') {
    return res.status(403).json({ error: 'Sign in as a workspace administrator.' });
  }
  next();
});

router.get('/', async (req, res) => {
  try {
    const progress = await prisma.$transaction(async tx => {
      const enabled = await channelPreference(tx);
      const [email, accounts, leads, imported, draft, saved, launched] = await Promise.all([
        enabled && !enabled.includes('email') ? [] : tx.emailAccount.findMany({ where: { enabled: true, status: 'verified' }, select: { id: true } }),
        enabled && !enabled.includes('whatsapp') ? [] : tx.whatsAppAccount.findMany({ where: { enabled: true, role: 'outreach' },
          select: { id: true, provider: true, cloudApiPhoneId: true, cloudApiToken: true,
            ycloudApiKey: true, ycloudPhoneNumber: true, ycloudWabaId: true } }),
        tx.lead.count(),
        tx.importBatch.findFirst({ where: { status: 'completed' }, orderBy: { id: 'desc' },
          select: { imported: true, duplicates: true, failed: true } }),
        tx.campaign.findFirst({ where: drafts(enabled), orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] }),
        tx.systemConfig.findUnique({ where: { key } }),
        tx.campaign.findFirst({ where: { status: { not: 'draft' } }, select: { id: true } }),
      ]);
      const whatsapp = accounts.filter(item => credentialState(item).ready);
      const latestInbound = async (channel, where) => {
        const row = await tx.message.findFirst({ where: { channel, direction: 'inbound', ...where },
          select: { createdAt: true }, orderBy: { createdAt: 'desc' } });
        return row?.createdAt ?? null;
      };
      const emailReply = email.length ? await latestInbound('email', {
        emailAccountId: { in: email.map(row => row.id) }, emailInboundKind: 'human',
      }) : null;
      const whatsappReply = whatsapp.length ? await latestInbound('whatsapp', {
        waAccount: { in: whatsapp.map(row => row.id) },
      }) : null;
      let campaign = null;
      if (draft) {
        const review = await campaignLaunchReview(tx, draft);
        const previous = saved && JSON.parse(saved.value);
        const reviewedAt = previous?.id === draft.id && previous.snapshot === snapshot(review.token)
          ? previous.reviewedAt : null;
        campaign = { id: draft.id, name: draft.name, pending: review.recipientCount, reviewedAt };
      }
      return { email: email.length, whatsapp: whatsapp.length, emailReply, whatsappReply, leads, imported, campaign, hasLaunch: Boolean(launched) };
    });
    res.json(progress);
  } catch {
    res.status(503).json({ error: 'Could not check setup progress. Refresh and try again.' });
  }
});

router.post('/:id/review', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id || req.body?.confirmed !== true || Object.keys(req.body).some(k => !['confirmed', 'reviewToken'].includes(k))) {
    return res.status(400).json({ error: 'Confirm the setup review for a draft.' });
  }
  try {
    const result = await prisma.$transaction(async tx => {
      const enabled = await channelPreference(tx);
      const campaign = await tx.campaign.findFirst({ where: drafts(enabled), orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] });
      if (campaign?.id !== id) throw Object.assign(new Error('Return to setup to review the latest draft.'), { statusCode: 409 });
      const review = await requireCampaignLaunchReview(tx, campaign, req.body.reviewToken);
      const current = await tx.systemConfig.findUnique({ where: { key } });
      const previous = current && JSON.parse(current.value);
      const digest = snapshot(review.token);
      if (previous?.id === id && previous.snapshot === digest) return { reviewedAt: previous.reviewedAt };
      const reviewedAt = new Date().toISOString();
      const value = JSON.stringify({ id, snapshot: digest, reviewedAt });
      await tx.systemConfig.upsert({ where: { key }, create: { key, value }, update: { value } });
      await tx.activityLog.create({ data: {
        type: 'onboarding_campaign_review', message: 'Setup review recorded. Campaign remains a draft.',
        meta: JSON.stringify({ actorId: req.user.id, campaignId: id, recipients: review.recipientCount }),
      } });
      return { reviewedAt };
    });
    res.json(result);
  } catch (error) {
    if (error.statusCode === 409) return res.status(409).json({ error: error.message });
    res.status(503).json({ error: 'Could not record this setup review. Refresh and try again.' });
  }
});

export default router;
