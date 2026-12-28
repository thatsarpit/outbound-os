import { Router, urlencoded } from 'express';
import multer from 'multer';
import { proof } from '../utils/oneClick.js';
import { revenueEnabled } from '../utils/revenueTools.js';
import { secretsMatch } from '../utils/secretsMatch.js';
import { suppressEmailLeads } from '../utils/emailUnsubscribe.js';
import db from '../utils/prismaClient.js';

const router = Router();
const form = multer({ limits: { fields: 1, fieldSize: 32, files: 0, parts: 2 } }).none();
// Mail clients POST after a recipient action. Scanners and GET requests never opt anyone out.
router.post(
  '/:id/:token',
  urlencoded({ extended: false, limit: '1kb', parameterLimit: 1 }),
  (req, res, next) => form(req, res, (error) => (error ? res.sendStatus(400) : next())),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    if (
      !revenueEnabled() ||
      !/^[1-9]\d{0,9}$/.test(req.params.id) ||
      id > 2147483647 ||
      !/^[a-f0-9]{64}$/.test(req.params.token)
    )
      return res.sendStatus(404);
    if (
      !req.is(['application/x-www-form-urlencoded', 'multipart/form-data']) ||
      req.body?.['List-Unsubscribe'] !== 'One-Click'
    )
      return res.sendStatus(400);
    try {
      const valid = await db.$transaction(async (tx) => {
        const lead = await tx.lead.findUnique({ where: { id }, select: { id: true, email: true } });
        const expected = lead?.email && proof(lead, process.env);
        if (!expected || !secretsMatch(req.params.token, expected)) return false;
        const rows =
          await tx.$queryRaw`SELECT id FROM Lead WHERE lower(trim(email)) = ${lead.email.trim().toLowerCase()}
          AND (emailOptOut = 0 OR emailOptOutAt IS NULL)`;
        if (rows.length) {
          await suppressEmailLeads(
            tx,
            rows.map((row) => Number(row.id)),
            new Date(),
          );
          await tx.activityLog.create({
            data: { type: 'email_opt_out', leadId: id, message: 'Recipient used one-click unsubscribe.' },
          });
        }
        return true;
      });
      res.sendStatus(valid ? 204 : 404);
    } catch {
      res.sendStatus(503);
    }
  },
);
export default router;
