import { Router } from 'express';
import { senderReport, updateSenderControl } from '../services/senderCenter.js';

export function senderCenterRouter(db, guard) {
  const router = Router();
  router.use(guard('admin'), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get('/', async (_req, res) => {
    try {
      res.json(await senderReport(db));
    } catch {
      res.status(503).json({ error: 'Unable to check sender settings. Refresh and try again.' });
    }
  });
  router.put('/:channel/:target', async (req, res) => {
    try {
      const { channel, target } = req.params;
      res.json(await db.$transaction((tx) => updateSenderControl(tx, req.user?.id, channel, target, req.body)));
    } catch (error) {
      if ([400, 403, 404, 409].includes(error.statusCode))
        return res.status(error.statusCode).json({ error: error.message });
      res.status(503).json({ error: 'Could not confirm sender settings. Refresh before retrying.' });
    }
  });
  return router;
}
