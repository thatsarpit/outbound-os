import prisma from '../utils/prismaClient.js';
import { liveOwner } from '../services/intakeAssignment.js';
import { FRESH_AUTOMATION_KEY_PREFIX } from '../utils/automationKeys.js';
import { HUMAN_REPLY_WHERE } from '../utils/emailInbound.js';
import { inboxMessageHeads, INBOX_VISIBLE_MESSAGE_WHERE } from '../utils/inboxMessageHeads.js';
import { messageEventTime } from '../utils/messageTimeline.js';
import { leadAssignmentWhere, memberAssignmentWhere } from '../utils/workspaceMember.js';

export function privateSalesEnabled(env = process.env) {
  return Boolean(env.OUTBOUNDOS_AGENT_INBOUND_SINCE?.trim());
}

export function isPrivateSalesAgent(user, env = process.env) {
  return privateSalesEnabled(env) && user?.role === 'agent';
}

export function claimableInboundWhere(env = process.env) {
  const cutoff = Date.parse(env.OUTBOUNDOS_AGENT_INBOUND_SINCE || '');
  // Invalid or absent cutoff opens no claimable work.
  if (!Number.isFinite(cutoff)) return { id: { in: [] } };
  return {
    ...leadAssignmentWhere(false),
    createdAt: { gte: new Date(cutoff) },
    inboxResolvedAt: null,
    status: { notIn: ['closed', 'paused', 'lost'] },
    messages: { none: { direction: 'outbound' } },
    OR: [
      { source: 'whatsapp_inbound', messages: { some: { channel: 'whatsapp', direction: 'inbound' } } },
      { source: 'browser_chat_widget', messages: { some: { channel: 'webchat', direction: 'inbound' } } },
    ],
  };
}

export function replyClaimsEnabled(env = process.env) {
  return privateSalesEnabled(env) && env.OUTBOUNDOS_AGENT_REPLY_CLAIMS === 'true';
}

const replyChannels = ['whatsapp', 'email', 'webchat'];

async function replyClaimWhere(db, since) {
  const owner = await liveOwner(db);
  const firstTouch = { direction: 'outbound', automationKey: { startsWith: FRESH_AUTOMATION_KEY_PREFIX } };
  return {
    inboxResolvedAt: null,
    status: { notIn: ['closed', 'paused', 'lost'] },
    AND: [
      { OR: [
        leadAssignmentWhere(false),
        // The live owner handles automatic first touch. Only those threads
        // with no other outbound work can enter the shared reply queue.
        ...(owner ? [{
          source: 'indiamart_live', assignedMemberKey: owner,
          messages: { some: firstTouch, none: {
            direction: 'outbound',
            OR: [{ automationKey: null }, { automationKey: { not: { startsWith: FRESH_AUTOMATION_KEY_PREFIX } } }],
          } },
        }] : []),
      ] },
      { messages: { some: {
        channel: { in: replyChannels },
        AND: [
          HUMAN_REPLY_WHERE, INBOX_VISIBLE_MESSAGE_WHERE,
          { OR: [{ createdAt: { gte: since } }, { sentAt: { gte: since } }, { providerCreatedAt: { gte: since } }] },
        ],
      } } },
    ],
  };
}

function availableReply(lead, head, since) {
  const time = messageEventTime(head ?? {});
  if (head?.direction !== 'inbound' || !replyChannels.includes(head.channel) || time < +since) return null;
  return { id: lead.id, source: lead.source, channel: head.channel, createdAt: new Date(time) };
}

export async function getSalesClaimQueue(db, env = process.env) {
  if (!replyClaimsEnabled(env)) return db.lead.findMany({
    where: claimableInboundWhere(env),
    select: { id: true, source: true, createdAt: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 50,
  });
  const since = new Date(env.OUTBOUNDOS_AGENT_INBOUND_SINCE);
  if (!Number.isFinite(+since)) return [];
  const where = await replyClaimWhere(db, since);
  const candidates = await db.lead.findMany({ where, select: { id: true, source: true } });
  const replies = [];
  for (let offset = 0; offset < candidates.length; offset += 400) {
    const leads = candidates.slice(offset, offset + 400);
    const { actionable } = await inboxMessageHeads(db, leads.map(lead => lead.id));
    for (const lead of leads) {
      const reply = availableReply(lead, actionable.get(lead.id), since);
      if (reply) replies.push(reply);
    }
  }
  return replies.sort((a, b) => +b.createdAt - +a.createdAt || b.id - a.id).slice(0, 50);
}

export async function claimSalesReply(tx, leadId, user, assignment, env = process.env) {
  const owned = memberAssignmentWhere(user, env);
  const mine = await tx.lead.updateMany({ where: { id: leadId, ...owned }, data: assignment });
  if (mine.count) return mine;
  const since = new Date(env.OUTBOUNDOS_AGENT_INBOUND_SINCE);
  if (!Number.isFinite(+since)) return { count: 0 };
  const eligible = { id: leadId, ...await replyClaimWhere(tx, since) };
  const lead = await tx.lead.findFirst({ where: eligible, select: { id: true, source: true } });
  if (!lead) return { count: 0 };
  const { actionable } = await inboxMessageHeads(tx, [leadId]);
  if (!availableReply(lead, actionable.get(leadId), since)) return { count: 0 };
  return tx.lead.updateMany({ where: eligible, data: assignment });
}

export function salesAgentLeadScope(req) {
  return req.privateSalesAgent ? memberAssignmentWhere(req.user) : {};
}

const workspaceReads = new Set([
  '/auth/me', '/system/version', '/config/brand', '/workspace/channels', '/inbox/channel-health', '/inbox/threads',
  '/inbox/claimable', '/leads', '/leads/sources', '/leads/tags', '/tasks',
]);

// Keep the entire workspace API closed to restricted agents unless a handler
// is expressly safe for shared reads or is bound to one owned lead.
export function privateSalesAccess({ db = prisma, env = process.env } = {}) {
  return async (req, res, next) => {
    if (!isPrivateSalesAgent(req.user, env)) return next();
    req.privateSalesAgent = true;
    res.set('Cache-Control', 'private, no-store');
    const { method, path } = req;
    const fail = () => res.status(403).json({ error: 'This action is outside your sales workspace access.' });
    if (method === 'GET' && workspaceReads.has(path)) return next();
    if (method === 'POST' && /^\/inbox\/threads\/[1-9]\d*\/assign-self$/.test(path)) return next();

    let id;
    const browserChat = path.match(/^\/browser-chats\/([1-9]\d*)(?:\/([1-9]\d*)(\/messages)?)?$/);
    if (browserChat && (
      (!browserChat[2] && ['GET', 'POST'].includes(method)) ||
      (browserChat[2] && !browserChat[3] && method === 'DELETE') ||
      (browserChat[3] && method === 'POST')
    )) {
      id = browserChat[1];
    } else if (method === 'GET') {
      id = path.match(/^\/browser-chats\/([1-9]\d*)\/attachments\/[1-9]\d*$/)?.[1]
        ?? path.match(/^\/inbox\/threads?\/([1-9]\d*)(?:\/messages)?$/)?.[1]
        ?? path.match(/^\/leads\/([1-9]\d*)(?:\/(?:notes|tasks|timeline|messages))?$/)?.[1];
      if (path === '/inbox/senders') id = req.query.leadId;
    } else if (method === 'POST') {
      id = path.match(/^\/inbox\/threads\/([1-9]\d*)\/(?:read|resolve|reopen|messages\/[1-9]\d*\/reaction)$/)?.[1]
        ?? path.match(/^\/leads\/([1-9]\d*)\/(?:notes|tasks)$/)?.[1];
      if (path === '/inbox/send') {
        const { leadId, channel, attachmentIds, scheduledAt, templateId, whatsappTemplate, cc, bcc } = req.body || {};
        if (!['whatsapp', 'email'].includes(channel) || attachmentIds?.length || scheduledAt || templateId || whatsappTemplate || cc || bcc) return fail();
        if (channel === 'whatsapp') delete req.body.accountId;
        id = leadId;
      }
    } else if (method === 'PATCH') {
      id = path.match(/^\/leads\/([1-9]\d*)(?:\/(?:deal|tasks\/[1-9]\d*))?$/)?.[1];
      if (/^\/leads\/[1-9]\d*$/.test(path) &&
          Object.keys(req.body || {}).some(key => !['name', 'company', 'product', 'country', 'quantity', 'status', 'notes'].includes(key))) return fail();
    } else if (method === 'DELETE') {
      id = path.match(/^\/leads\/([1-9]\d*)\/(?:notes|tasks)\/[1-9]\d*$/)?.[1];
    }
    const leadId = Number(id);
    if ((typeof id !== 'string' && typeof id !== 'number') || !/^[1-9]\d*$/.test(String(id)) || !Number.isSafeInteger(leadId)) return fail();
    try {
      const lead = await db.lead.findFirst({ where: { id: leadId, ...memberAssignmentWhere(req.user, env) }, select: { id: true } });
      if (!lead) return res.status(404).json({ error: 'Lead not found.' });
      return next();
    } catch (error) {
      return res.status(error.statusCode || 503).json({ error: 'Could not verify lead access.' });
    }
  };
}
