import { createHmac } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { secretsMatch } from '../utils/secretsMatch.js';
import { workspaceConfig } from './workspaces.js';

const validKey = value => typeof value === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(value);
const pathFor = id => '/webhooks/brevo/' + id;

function routesFor(env) {
  const routes = new Map();
  if (!env.BREVO_WORKSPACE_ROUTES) return routes;
  const registry = workspaceConfig(env);
  const entries = JSON.parse(env.BREVO_WORKSPACE_ROUTES);
  const used = new Set([env.BREVO_WEBHOOK_SECRET]);
  for (const [id, entry] of Object.entries(entries)) {
    const workspace = registry.find(item => item.id === id && item.origin);
    if (!workspace) throw new Error('Invalid Brevo workspace mapping');
    for (const key of [entry?.token, entry?.signingKey]) {
      if (!validKey(key) || used.has(key)) throw new Error('Use distinct Brevo callback secrets for each workspace');
      used.add(key);
    }
    routes.set(id, { origin: workspace.origin, token: entry.token, signingKey: entry.signingKey });
  }
  return routes;
}

function signature(key, id, timestamp, body) {
  return createHmac('sha256', key).update('POST\n' + pathFor(id) + '\n' + timestamp + '\n').update(body).digest('hex');
}

export function brevoReceiver(env) {
  const id = env.OUTBOUNDOS_WORKSPACE_ID;
  const accountId = Number(env.BREVO_WORKSPACE_SENDER_ID);
  if (!id || id === 'primary' || !validKey(env.BREVO_WORKSPACE_SIGNING_KEY) ||
      !Number.isSafeInteger(accountId) || accountId < 1) return null;
  return { id, accountId, path: pathFor(id) };
}

export function workspaceBrevoEvents({ env = process.env, reconcile, transport = fetch, now = Date.now }) {
  const router = Router();
  const child = env.OUTBOUNDOS_WORKSPACE_ID;
  const routes = child ? null : routesFor(env);
  const receiver = brevoReceiver(env);
  const limit = rateLimit({ windowMs: 60000, limit: 300, legacyHeaders: false });
  router.post('/webhooks/brevo/:id', limit, async (req, res) => {
    const id = req.params.id;
    if (req.originalUrl !== pathFor(id) || !/^[a-z][a-z0-9-]{0,39}$/.test(id)) return res.sendStatus(404);
    if (!req.is('application/json') || !Buffer.isBuffer(req.rawBody)) return res.sendStatus(415);
    if (req.rawBody.length > 1024 * 1024) return res.sendStatus(413);
    if (child) {
      if (receiver?.id !== id || req.get('x-outboundos-workspace') !== id) return res.sendStatus(404);
      const time = req.get('x-outboundos-time');
      if (!/^\d{13}$/.test(time || '') || Math.abs(now() - Number(time)) > 300000 ||
          !secretsMatch(req.get('x-outboundos-signature'), signature(env.BREVO_WORKSPACE_SIGNING_KEY, id, time, req.rawBody))) {
        return res.sendStatus(401);
      }
      try {
        // Reconciliation persists unique event keys in the same transaction as suppression.
        await reconcile(req.body, { accountId: receiver.accountId });
        return res.sendStatus(200);
      } catch (error) {
        return res.sendStatus(error.status === 400 ? 400 : 503);
      }
    }

    const route = routes.get(id);
    if (!route) return res.sendStatus(404);
    if (!secretsMatch(req.get('x-brevo-webhook-secret'), route.token)) return res.sendStatus(401);
    const time = String(now());
    try {
      // Build a new request. Never forward dashboard, provider or caller-selected routing headers.
      const response = await transport(route.origin + pathFor(id), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), body: req.rawBody,
        headers: {
          'content-type': 'application/json', 'x-outboundos-workspace': id,
          'x-outboundos-time': time, 'x-outboundos-signature': signature(route.signingKey, id, time, req.rawBody),
        },
      });
      await response.body?.cancel();
      return res.sendStatus([200, 400, 413].includes(response.status) ? response.status : 503);
    } catch {
      return res.sendStatus(503);
    }
  });
  return router;
}
