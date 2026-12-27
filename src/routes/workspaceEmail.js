import { brevoReceiver } from './workspaceBrevoEvents.js';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { resolveMx } from 'node:dns/promises';
import validator from 'validator';

async function mailRoute(domain) {
  try {
    return (await resolveMx(domain)).some(mx => mx.exchange && mx.exchange !== '.') ? 'found' : 'missing';
  } catch (error) {
    return ['ENODATA', 'ENOTFOUND'].includes(error.code) ? 'missing' : 'unknown';
  }
}

export function workspaceEmail({ env, guard, service, db, userById, paused, mx = mailRoute }) {
  const router = Router();
  if (!env.OUTBOUNDOS_WORKSPACE_ID || env.OUTBOUNDOS_WORKSPACE_ID === 'primary') return router;
  router.use(guard('admin'), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user?.id || req.user.orgId !== env.CLERK_ORGANIZATION_ID || req.user.id === 'mcp-service') {
      return res.sendStatus(403);
    }
    if (env.WORKSPACE_EMAIL_SETUP !== 'true' || (env.LEAD_SYNC_ENCRYPTION_KEY?.trim().length || 0) < 32) {
      return res.status(503).json({ error: 'Ask your operator to enable email setup and configure a workspace encryption key.' });
    }
    next();
  }, rateLimit({ windowMs: 60000, limit: 12, keyGenerator: req => req.user.id }));

  router.get('/', async (_req, res) => {
    const receiver = brevoReceiver(env);
    if (!receiver) return res.json({ enabled: true });
    try {
      const latest = await db.emailDeliveryEvent.findFirst({
        where: { provider: 'brevo', emailAccountId: receiver.accountId },
        select: { receivedAt: true }, orderBy: { receivedAt: 'desc' },
      });
      res.json({ enabled: true, callback: { path: receiver.path, lastEvent: latest?.receivedAt ?? null } });
    } catch {
      res.status(503).json({ error: 'Unable to check delivery events.' });
    }
  });

  router.post('/brevo', async (req, res) => {
    const { key, selection } = req.body || {};
    if (typeof key !== 'string' || !/^[!-~]{8,512}$/.test(key) || key.startsWith('enc:')) {
      return res.status(400).json({ error: 'Enter a Brevo API key.' });
    }
    try {
      // Re-read Brevo on submit. A preview never authorises a sender.
      const { senders } = await service._brevoRequest({ smtpPass: key }, '/senders');
      const active = new Map();
      for (const sender of senders) {
        if (sender.active !== true || typeof sender.email !== 'string' || !validator.isEmail(sender.email)) continue;
        const email = sender.email.toLowerCase();
        active.set(email, { email, name: String(sender.name || '').slice(0, 100) });
      }
      const used = await db.emailAccount.findMany({ select: { email: true } });
      for (const row of used) active.delete(row.email.toLowerCase());
      if (selection === undefined) {
        const domains = new Map();
        const rows = [...active.values()].map(async ({ email }) => {
          const domain = email.split('@').pop();
          if (!domains.has(domain)) domains.set(domain, mx(domain));
          return { email, mx: await domains.get(domain) };
        });
        return res.json({ senders: await Promise.all(rows) });
      }
      if (!Array.isArray(selection) || !selection.length || selection.length > 20 ||
          new Set(selection.map(row => row?.email)).size !== selection.length ||
          selection.some(row => !active.has(row?.email) || !Number.isInteger(row.dailyLimit) ||
            row.dailyLimit < 1 || row.dailyLimit > 300)) {
        return res.status(400).json({ error: 'Refresh senders and select up to 20 active addresses with daily limits of 1–300.' });
      }
      const rows = selection.map(({ email, dailyLimit }) => ({ ...active.get(email), dailyLimit }));
      await service.importBrevo(rows, key, req.user.id);
      res.json({ count: rows.length });
    } catch (error) {
      res.status(400).json({ error: error.status === 401 ? 'Brevo rejected this key. Check your API credentials.'
        : 'Could not connect. Check Brevo access and refresh the sender list.' });
    }
  });

  router.post('/test', rateLimit({ windowMs: 3600000, limit: 5, keyGenerator: req => req.user.id }), async (req, res) => {
    const id = req.body?.id;
    if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(400);
    try {
      const account = await db.emailAccount.findUnique({ where: { id }, select: { enabled: true, status: true } });
      if (!account?.enabled || account.status !== 'verified') return res.status(409).json({ error: 'Enable and verify this sender first.' });
      const address = (await userById(req.user.id)).primaryEmailAddress;
      if (address?.verification?.status !== 'verified' || !validator.isEmail(address.emailAddress)) {
        return res.status(409).json({ error: 'Verify your sign-in email first.' });
      }
      if (await paused()) return res.status(409).json({ error: 'Workspace sending is paused.' });
      await db.activityLog.create({ data: { type: 'account', message: 'Administrator requested a self-test',
        meta: JSON.stringify({ actor: req.user.id, senderId: id }) } });
      await service.sendSystemEmail({ accountId: id, to: address.emailAddress, tag: 'workspace-test',
        subject: 'Outbound OS email test', textBody: 'Your workspace sent this test to your verified sign-in address.' });
      res.json({ accepted: true });
    } catch {
      res.status(502).json({ error: 'Test could not be confirmed. Check provider approval, credentials and sending limits.' });
    }
  });
  return router;
}
