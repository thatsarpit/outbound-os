import { Router } from 'express';
import { requireRole } from '../auth/index.js';
import { userCanAccessPool } from '../auth/rbac.js';
import db from '../utils/prismaClient.js';
import { rotationReview } from '../services/campaignRotation.js';
const router = Router();
for (const method of ['get', 'post', 'put']) {
  router[method]('/campaigns/:id/rotation', requireRole('manager'), async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const id = Number(req.params.id);
    if (!req.user?.id || req.user.id === 'mcp-service')
      return res.status(403).json({ error: 'Sign in as a manager.' });
    if (!/^[1-9]\d*$/.test(req.params.id) || id > 2147483647)
      return res.status(400).json({ error: 'Invalid campaign.' });
    if (method !== 'get' && !req.body?.ids) return res.status(400).json({ error: 'Select senders.' });
    try {
      const result = await db.$transaction(async (tx) => {
        const campaign = await tx.campaign.findUnique({ where: { id } });
        if (!campaign || (campaign.poolId && !(await userCanAccessPool(req, campaign.poolId)))) return null;
        return rotationReview(tx, campaign, req.user.id, method === 'get' ? null : req.body, method === 'put');
      });
      if (!result) return res.status(404).json({ error: 'Campaign not found.' });
      res.json(result);
    } catch (error) {
      if ([400, 403, 409].includes(error.statusCode))
        return res.status(error.statusCode).json({ error: error.message });
      res.status(503).json({ error: 'Could not check rotation. Refresh and try again.' });
    }
  });
}
export default router;
