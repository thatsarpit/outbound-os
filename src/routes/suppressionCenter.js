import { Router } from 'express';
import { createHash } from 'node:crypto';
import isEmail from 'validator/lib/isEmail.js';
import { suppressEmailLeads } from '../utils/emailUnsubscribe.js';
import { verificationSettings } from '../services/verificationEvidence.js';
import { revenueEnabled } from '../utils/revenueTools.js';

const filters = ['blocked', 'all', 'opt-out', 'whatsapp', 'bounced', 'complained', 'unsubscribed', 'suppressed', 'verification'];
const limit = 20;
const invalid = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function list(db, { filter = 'blocked', q = '', page = '1' }) {
  if (
    !filters.includes(filter) ||
    typeof q !== 'string' ||
    q.length > 100 ||
    typeof page !== 'string' ||
    !/^[1-9]\d{0,7}$/.test(page)
  ) {
    throw invalid(400, 'Choose a valid filter, search and page.');
  }
  // Split comma-separated tags before matching, so substrings cannot create
  // an opt-out. Only the boolean leaves the database, never the lead's tags.
  const { enabled } = await verificationSettings(db);
  const rows = await db.$queryRaw`
    WITH contacts AS (
      SELECT id, name, Lead.email AS email, emailOptOut, lower(emailStatus) AS status,
        v.reason AS verificationReason,
        EXISTS (
          SELECT 1 FROM json_each('[' || replace(json_quote(coalesce(tags, '')), ',', '","') || ']')
          WHERE lower(trim(value)) IN ('optout','opt_out','opted_out','unsubscribed','do_not_contact','dnc',
            'whatsapp_optout','whatsapp_opt_out','whatsapp_opted_out','whatsapp_unsubscribed','whatsapp_do_not_contact','whatsapp_dnc')
        ) AS wa
      FROM Lead LEFT JOIN EmailVerification v ON ${enabled ? 1 : 0} = 1 AND v.email = lower(trim(Lead.email))
        AND v.status IN ('invalid','disposable') AND v.reason NOT IN ('suppressed','hard_bounce')
        AND json_valid(v.result) AND json_extract(v.result,'$.version') = 2
        AND (julianday(v.expiresAt) > julianday('now') OR (typeof(v.expiresAt)='integer' AND v.expiresAt > ${Date.now()}))
      WHERE instr(lower(name), lower(${q.trim()})) > 0 OR instr(lower(Lead.email), lower(${q.trim()})) > 0
    ), filtered AS (
      SELECT * FROM contacts WHERE CASE ${filter}
        WHEN 'all' THEN 1
        WHEN 'verification' THEN verificationReason IS NOT NULL
        WHEN 'blocked' THEN verificationReason IS NOT NULL OR wa OR emailOptOut OR status IN ('bounced','complained','unsubscribed','suppressed')
        WHEN 'opt-out' THEN emailOptOut
        WHEN 'whatsapp' THEN wa
        ELSE status = ${filter} END
    )
    SELECT * FROM (SELECT COUNT(*) AS total FROM filtered)
    LEFT JOIN (SELECT * FROM filtered ORDER BY id DESC LIMIT ${limit} OFFSET ${(Number(page) - 1) * limit}) ON 1=1
    ORDER BY id DESC`;
  const total = Number(rows[0].total);
  return {
    available: true,
    page: Number(page),
    pages: Math.max(1, Math.ceil(total / limit)),
    total,
    items: rows
      .filter((row) => row.id != null)
      .map((row) => ({
        id: Number(row.id),
        name: row.name,
        email: row.email,
        emailOptOut: Boolean(row.emailOptOut),
        whatsappOptOut: Boolean(row.wa),
        ...(row.verificationReason && { verificationReason: row.verificationReason }),
        status: filters.slice(4,8).includes(row.status) ? row.status : null,
      })),
  };
}

// Bind confirmation to the selected lead, address and current duplicate set.
// A changed address or a new matching lead requires a fresh review.
async function preview(db, id) {
  if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) throw invalid(400, 'Choose a valid lead.');
  const lead = await db.lead.findUnique({ where: { id: Number(id) }, select: { email: true } });
  if (!lead) throw invalid(404, 'Lead not found.');
  const email = lead.email?.trim().toLowerCase();
  if (!email || !isEmail(email)) throw invalid(400, 'This lead needs a valid email address.');
  const rows = await db.$queryRaw`SELECT id FROM Lead WHERE lower(trim(email)) = ${email} ORDER BY id`;
  const ids = rows.map((row) => Number(row.id));
  if (!ids.includes(Number(id))) throw invalid(409, 'The address changed. Review the lead again.');
  const token = createHash('sha256')
    .update(JSON.stringify([id, email, ids]))
    .digest('hex');
  return { review: { email, count: ids.length, token }, ids };
}

export function suppressionCenterRouter(db, guard) {
  const router = Router();
  router.use(guard('admin'), (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (revenueEnabled()) return next();
    if (req.method === 'GET' && req.path === '/') return res.json({ available: false });
    res.status(404).json({ error: 'Suppression center unavailable.' });
  });
  const handle = (action) => async (req, res) => {
    try {
      res.json(await action(req));
    } catch (error) {
      if ([400, 404, 409].includes(error.statusCode))
        return res.status(error.statusCode).json({ error: error.message });
      res.status(503).json({ error: 'Could not verify suppression records. Refresh and try again.' });
    }
  };
  router.get(
    '/',
    handle((req) => list(db, req.query)),
  );
  router.get(
    '/:id/preview',
    handle(async (req) => (await preview(db, req.params.id)).review),
  );
  router.post(
    '/:id/opt-out',
    handle((req) =>
      db.$transaction(async (tx) => {
        if (req.body?.confirm !== true || typeof req.body.token !== 'string')
          throw invalid(400, 'Confirm the email opt-out.');
        const { review, ids } = await preview(tx, req.params.id);
        if (req.body.token !== review.token)
          throw invalid(409, 'Matching contacts changed. Review the email opt-out again.');
        await suppressEmailLeads(tx, ids, new Date());
        await tx.activityLog.create({
          data: {
            type: 'admin_email_opt_out',
            leadId: Number(req.params.id),
            message: 'Admin recorded an email opt-out.',
            meta: JSON.stringify({ actorId: req.user.id, affectedContacts: ids.length }),
          },
        });
        return { count: ids.length };
      }),
    ),
  );
  return router;
}
