import { Router } from 'express';
import { saveWarmup, warmupReport } from '../services/emailWarmup.js';

export function emailWarmupRouter(db, guard) {
  const router = Router();
  router.use(guard('admin'), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get('/', async (_req, res) => {
    try {
      res.json(await warmupReport(db));
    } catch {
      res.status(503).json({ error: 'Could not load sender warmup.' });
    }
  });
  router.put('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!/^[1-9]\d*$/.test(req.params.id) || id > 2147483647)
      return res.status(400).json({ error: 'Choose a valid sender.' });
    try {
      await saveWarmup(db, id, req.body);
      res.json({ saved: true });
    } catch (error) {
      if ([400, 404].includes(error.statusCode))
        return res.status(error.statusCode).json({ error: error.message });
      res.status(503).json({ error: 'Could not save sender warmup.' });
    }
  });
  return router;
}
