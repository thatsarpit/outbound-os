import express from 'express';
import rateLimit from 'express-rate-limit';
import { senderDomainRecords } from '../services/brevoDomainChecks.js';
import { workspaceEmail } from './workspaceEmail.js';
import db from '../utils/prismaClient.js';
import { isOutreachPaused } from '../services/outreachPause.js';
import { clerkClient, requireRole } from '../auth/index.js';
import emailService from '../services/emailService.js';

const router = express.Router();

router.all(['/email/accounts', '/email/accounts/:id'], (req, res, next) => {
  if (['POST', 'PATCH'].includes(req.method) && req.body?.provider === 'builtin-mail') {
    return res.status(400).json({ error: 'Use built-in mail setup to connect a mailbox.' });
  }
  next();
});

// The legacy SMTP form must respect the same rollout and key requirements.
if (process.env.OUTBOUNDOS_WORKSPACE_ID) {
  router.post(['/email/accounts', '/email/accounts/test-config'], requireRole('admin'), (req, res, next) => {
    if (process.env.WORKSPACE_EMAIL_SETUP !== 'true' || (process.env.LEAD_SYNC_ENCRYPTION_KEY?.trim().length || 0) < 32) {
      return res.status(503).json({ error: 'Ask your operator to enable workspace email setup and encryption.' });
    }
    if (req.body?.provider === 'brevo') return res.status(400).json({ error: 'Use verified Brevo sender discovery.' });
    next();
  });
}

router.use('/email/setup', workspaceEmail({
  env: process.env, guard: requireRole, service: emailService, db,
  userById: id => clerkClient.users.getUser(id), paused: isOutreachPaused,
}));

router.get('/email/accounts/:id/domain-records', requireRole('admin'),
  rateLimit({ windowMs: 60_000, limit: 12 }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const records = await senderDomainRecords(db, Number(req.params.id));
      if (!records) return res.status(404).json({ error: 'Select a verified sender before checking domain records.' });
      res.json(records);
    } catch {
      res.status(503).json({ error: 'Unable to check sender domain records. Try again later.' });
    }
  });

router.post('/email/accounts/:id/gmail-inbox', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (req.body.accountIds !== undefined && !Array.isArray(req.body.accountIds)) {
    return res.status(400).json({ error: 'Choose valid email accounts' });
  }
  const ids = [...new Set(req.body.accountIds || [id])];
  const user = String(req.body.user || '').trim().toLowerCase();
  const password = String(req.body.appPassword || '').replace(/\s/g, '');
  if (!Number.isSafeInteger(id) || id < 1 || ids.length > 20 || !ids.includes(id)
    || ids.some(value => !Number.isSafeInteger(value) || value < 1)) {
    return res.status(400).json({ error: 'Choose valid email accounts' });
  }
  if (user.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) || !/^[a-zA-Z]{16}$/.test(password)) {
    return res.status(400).json({ error: 'Enter your Gmail address and its 16-letter app password' });
  }
  try {
    res.json(await emailService.connectGmailInbox(ids, user, password));
  } catch (error) {
    const missing = /not found/i.test(error.message);
    res.status(missing ? 404 : 400).json({ error: missing ? 'Email account not found'
      : 'Gmail connection failed. Check the account address, 2-Step Verification and app password, then try again.' });
  }
});

router.post('/email/accounts/:id/sync-inbox', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid account ID' });
  try {
    res.json(await emailService.syncInbox(id));
  } catch (error) {
    res.status(/not found/i.test(error.message) ? 404 : 400).json({ error:
      /not found|Connect an enabled inbox/i.test(error.message) ? error.message
        : 'Inbox sync failed. Check the Gmail app password and try again.' });
  }
});

export default router;
