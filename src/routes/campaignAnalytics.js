import { Router } from 'express';
import { requireRole } from '../auth/index.js';
import { userCanAccessPool } from '../auth/rbac.js';
import prisma from '../utils/prismaClient.js';
import { campaignAnalytics } from '../services/campaignAnalytics.js';

const router = Router();
router.get('/campaigns/:id/analytics', requireRole('manager'), async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const id = Number(req.params.id);
  if (!/^[1-9]\d*$/.test(req.params.id) || id > 2147483647) {
    return res.status(400).json({ error: 'Choose a valid campaign.' });
  }
  try {
    const report = await prisma.$transaction(async tx => {
      const campaign = await tx.campaign.findUnique({ where: { id }, select: { poolId: true } });
      if (!campaign || (campaign.poolId && !await userCanAccessPool(req, campaign.poolId))) return null;
      return campaignAnalytics(tx, id);
    });
    if (!report) return res.status(404).json({ error: 'Campaign not found.' });
    res.json(report);
  } catch {
    res.status(503).json({ error: 'Could not load campaign analytics. Refresh and try again.' });
  }
});
export default router;
