import prisma from '../utils/prismaClient.js';
import { partnerViewerSource } from './clerkIdentity.js';

const lists = new Set([
  '/auth/me', '/system/version', '/config/brand', '/inbox/threads',
  '/leads', '/leads/sources', '/leads/tags', '/orders', '/orders/stats', '/shipments',
]);
const leadPath = /^\/(?:leads\/([1-9]\d*)(?:\/(?:messages|timeline))?|inbox\/threads?\/([1-9]\d*)(?:\/messages)?)$/;
const orderPath = /^\/orders\/([1-9]\d*)$/;

export function partnerViewerAccess({ db = prisma, env = process.env } = {}) {
  return async (req, res, next) => {
    const sourceName = partnerViewerSource(req.user?.id, req.user?.orgId, env);
    if (!sourceName) return next();
    res.set('Cache-Control', 'private, no-store');
    if (req.method !== 'GET' || req.user.role !== 'viewer') return res.sendStatus(403);
    const path = req.path.replace(/\/$/, '');
    if (path === '/inbox/claimable') return res.json({ leads: [] });
    if (path === '/inbox/channel-health') return res.json({});
    const lead = leadPath.exec(path);
    const order = orderPath.exec(path);
    if (!lists.has(path) && !lead && !order) return res.sendStatus(403);
    try {
      const source = await db.webhookSource.findUnique({
        where: { source: sourceName },
        select: { importSupplierId: true, tenantId: true },
      });
      if (!source?.importSupplierId) return res.sendStatus(503);
      const leadScope = { source: sourceName, tenantId: source.tenantId, originSupplierId: source.importSupplierId };
      const orderScope = { originSupplierId: source.importSupplierId, lead: { is: leadScope } };
      if (lead) {
        const row = await db.lead.findFirst({
          where: { id: Number(lead[1] || lead[2]), ...leadScope }, select: { id: true },
        });
        if (!row) return res.sendStatus(404);
      }
      if (order) {
        const row = await db.salesOrder.findFirst({
          where: { id: Number(order[1]), ...orderScope }, select: { id: true },
        });
        if (!row) return res.sendStatus(404);
      }
      req.goodwillLeadScope = leadScope;
      req.goodwillOrderScope = orderScope;
      return next();
    } catch {
      return res.sendStatus(503);
    }
  };
}
