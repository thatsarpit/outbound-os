import onboardingProgress from './onboardingProgress.js';
import campaignAnalytics from './campaignAnalytics.js';
import campaignRotation from './campaignRotation.js';
import { campaignPreflight } from '../services/campaignPreflight.js';
import prisma from '../utils/prismaClient.js';
import sequences from './sequences.js';
import { Router } from 'express';
import { requireRole } from '../auth/index.js';
import scheduler from '../services/campaignScheduler.js';

const router = Router();
router.use('/onboarding/progress', requireRole('admin'), onboardingProgress);
router.use(campaignAnalytics);
router.use(campaignRotation);
router.use('/sequences', requireRole('manager'), sequences);
router.get('/campaigns/:id/preflight', requireRole('manager'), async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(400).json({ error: 'Choose a valid campaign.' });
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
    res.json(await campaignPreflight(prisma, campaign));
  } catch { res.status(503).json({ error: 'Could not check the campaign. Refresh before launch.' }); }
});
for (const [method, action] of [['post', 'schedule'], ['delete', 'cancel']]) {
  router[method]('/campaigns/:id/schedule', requireRole('manager'), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid campaign ID.' });
    try { res.json(await scheduler[action](id, req.body, { requireReview: true })); }
    catch (error) { res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Could not update the campaign schedule.' }); }
  });
}
export default router;
