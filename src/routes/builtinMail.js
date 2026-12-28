import rateLimit from 'express-rate-limit';
import prisma from '../utils/prismaClient.js';
import { isVerifiedMcpActor } from '../auth/verifiedMcpActor.js';
import { builtinMailConfig, checkBuiltinMail } from '../services/builtinMail.js';

const path = '/api/email/builtin';
const key = 'workspace.builtin_mail.setup';

// Each runtime owns its database and mail service. Shared agents cannot change setup.
export function registerBuiltinMail(app, requireRole, {
  db = prisma, env = process.env, check = checkBuiltinMail,
} = {}) {
  const limit = rateLimit({ windowMs: 60_000, limit: 8, keyGenerator: req => String(req.user.id) });
  const guard = (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const org = env.CLERK_ORGANIZATION_ID?.trim() || 'local';
    if (!req.user?.id || req.user.id === 'mcp-service' || isVerifiedMcpActor(req.user)
      || req.user.orgId !== org) return res.sendStatus(403);
    const config = builtinMailConfig(env);
    if (!config) {
      if (req.method === 'GET') return res.json({ available: false });
      return res.sendStatus(404);
    }
    res.locals.mailConfig = config;
    next();
  };

  async function setup(req, res) {
    const config = res.locals.mailConfig;
    try {
      let enabled;
      if (req.method === 'PUT') {
        if (typeof req.body?.enabled !== 'boolean' || Object.keys(req.body).length !== 1) {
          return res.status(400).json({ error: 'Choose whether to run built-in mail setup.' });
        }
        enabled = req.body.enabled;
        const value = String(enabled);
        await db.systemConfig.upsert({ where: { key }, create: { key, value }, update: { value } });
      } else {
        const row = await db.systemConfig.findUnique({ where: { key } });
        enabled = row?.value === 'true';
      }
      const checks = enabled ? await check(config) : [];
      res.json({ available: true, enabled, hostname: config.hostname, ip: config.ip, checks });
    } catch {
      res.status(503).json({ error: 'Could not confirm built-in mail setup. Reload the settings and try again.' });
    }
  }

  app.get(path, requireRole('admin'), guard, limit, setup);
  app.put(path, requireRole('admin'), guard, limit, setup);
}
