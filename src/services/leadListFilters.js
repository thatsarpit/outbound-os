import { getAccessiblePoolIds } from '../auth/rbac.js';
import { salesAgentLeadScope } from '../auth/salesAgentAccess.js';
import { leadAssignmentWhere, memberAssignmentWhere } from '../utils/workspaceMember.js';
import { hasAllLeadTags } from '../utils/campaignAudience.js';
import { normalizeCountry } from '../utils/emailBatchPolicy.js';

export const WHATSAPP_OPT_IN_TAG = 'whatsapp_opt_in_attested';
const unattemptedStatuses = ['cancelled', 'draft', 'pending', 'queued', 'sending'];
// A failed or unconfirmed provider attempt still counts as outreach.
export const noRecordedOutreach = [
  { messages: { none: { direction: 'outbound', OR: [
    { status: { notIn: unattemptedStatuses } },
    { sentAt: { not: null } },
    { waMessageId: { not: null } },
    { emailMessageId: { not: null } },
    { imessageMessageId: { not: null } },
    { telegramMessageId: { not: null } },
    { providerMessageId: { not: null } },
    { providerRequestId: { not: null } },
    { retryCount: { gt: 0 } },
    { ackStatus: { gt: 0 } },
  ] } } },
  { campaignLeads: { none: { OR: [
    { sentAt: { not: null } }, { status: { in: ['sent', 'replied', 'failed'] } },
  ] } } },
  { leadNotes: { none: { type: { in: ['call', 'meeting', 'email_manual'] } } } },
];
const unavailableWhatsApp = { OR: [
  { isOnWhatsApp: false },
  { status: { in: ['wa_unavailable', 'wa_undelivered'] } },
] };

function badFilter(message) {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

function positiveId(value, message) {
  if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d*$/.test(String(value))
    || !Number.isSafeInteger(Number(value))) badFilter(message);
  return Number(value);
}

export async function leadListScope(req, poolId) {
  const clauses = [req.goodwillLeadScope || salesAgentLeadScope(req)];
  const allowed = await getAccessiblePoolIds(req);
  if (poolId) {
    const id = positiveId(poolId, 'Valid lead pool required.');
    if (allowed !== null && !allowed.includes(id)) {
      throw Object.assign(new Error('You do not have access to that lead pool.'), { statusCode: 403 });
    }
    clauses.push({ poolId: id });
  } else if (allowed !== null) {
    clauses.push({ poolId: { in: allowed } });
  }
  return clauses;
}

function countryLabel(value) {
  const label = normalizeCountry(value);
  return /^(england|scotland|wales|northern ireland)$/i.test(label) ? 'United Kingdom' : label;
}

async function storedCountries(db, andClauses) {
  return db.lead.groupBy({
    where: { AND: [...andClauses, { country: { not: null } }] },
    by: ['country'],
    _count: { _all: true },
    orderBy: { country: 'asc' },
  });
}

export async function leadListCountries(db, req, poolId) {
  const rows = await storedCountries(db, await leadListScope(req, poolId));
  const countries = new Map();
  for (const row of rows) {
    const label = countryLabel(row.country);
    if (!label) continue;
    const key = label.toLowerCase();
    const current = countries.get(key);
    if (current) current.count += row._count._all;
    else countries.set(key, { country: label, count: row._count._all });
  }
  return [...countries.values()].sort((a, b) => a.country.localeCompare(b.country));
}

/**
 * Pass the same audience filters to the list and the campaign selector. The
 * caller owns pagination, and the authenticated workspace owns the database.
 */
export async function leadListWhere(db, req, filters = req.query) {
  const {
    status, search, minScore, maxScore, source, tags, engagement, outreachHistory, country,
    dateFrom, dateTo, assignedToId, assignedMemberKey, scope, poolId, originSupplierId,
    hasQueuedMessages, whatsappAvailability, whatsappConsent,
  } = filters;
  const clauses = await leadListScope(req, poolId);
  if (hasQueuedMessages === true || hasQueuedMessages === 'true') clauses.push({ messages: { some: { status: { in: ['queued', 'sending'] } } } });
  if (outreachHistory === 'never_attempted') {
    clauses.push(...noRecordedOutreach);
  } else if (outreachHistory !== undefined) {
    if (!['no_acceptance', 'accepted'].includes(outreachHistory)) badFilter('Choose a valid outreach history filter.');
    clauses.push({ messages: {
      [outreachHistory === 'accepted' ? 'some' : 'none']: {
        direction: 'outbound',
        OR: [{ sentAt: { not: null } }, { status: { in: ['sent', 'delivered', 'read'] } }],
      },
    } });
  }
  if (status && status !== 'all') {
    clauses.push(status === 'wa_unavailable' ? { isOnWhatsApp: false } : { status });
  }
  if (source) clauses.push({ source });
  if (originSupplierId) clauses.push({ originSupplierId: positiveId(originSupplierId, 'Invalid supplier.') });
  if (engagement) clauses.push({ engagementLevel: engagement });
  if (scope === 'mine') {
    if (!req.goodwillLeadScope) clauses.push(memberAssignmentWhere(req.user));
  } else if (assignedMemberKey) clauses.push({ assignedMemberKey: String(assignedMemberKey) });
  else if (assignedToId === 'unassigned') clauses.push(leadAssignmentWhere(false));
  else if (assignedToId) clauses.push({ assignedToId: positiveId(assignedToId, 'Valid assignee required') });
  if (minScore) clauses.push({ score: { gte: parseInt(minScore) } });
  if (maxScore) clauses.push({ score: { lte: parseInt(maxScore) } });
  if (dateFrom) {
    const date = new Date(dateFrom);
    if (!isNaN(date)) clauses.push({ createdAt: { gte: date } });
  }
  if (dateTo) {
    const date = new Date(dateTo);
    if (!isNaN(date)) {
      date.setHours(23, 59, 59, 999);
      clauses.push({ createdAt: { lte: date } });
    }
  }
  if (search) clauses.push({ OR: ['name', 'websiteLeadLabel', 'websiteSourceName', 'company', 'product', 'mobile', 'email']
    .map((field) => ({ [field]: { contains: search } })) });

  if (whatsappAvailability === 'unavailable') clauses.push(unavailableWhatsApp);
  else if (['available', 'unverified', 'no_known_issue'].includes(whatsappAvailability)) {
    clauses.push(
      { status: { notIn: ['wa_unavailable', 'wa_undelivered'] } },
      whatsappAvailability === 'no_known_issue'
        ? { OR: [{ isOnWhatsApp: true }, { isOnWhatsApp: null }] }
        : { isOnWhatsApp: whatsappAvailability === 'available' ? true : null },
    );
  } else if (whatsappAvailability !== undefined) badFilter('Choose a valid WhatsApp availability filter.');

  if (country !== undefined) {
    if (typeof country !== 'string' || !country.trim() || country.length > 120) badFilter('Choose a valid country.');
    const key = countryLabel(country).toLowerCase();
    const matching = (await storedCountries(db, clauses)).filter((row) => countryLabel(row.country).toLowerCase() === key);
    clauses.push({ country: { in: matching.map((row) => row.country) } });
  }
  if (whatsappConsent !== undefined && !['attested', 'unrecorded'].includes(whatsappConsent)) badFilter('Choose a valid WhatsApp consent filter.');
  if (tags || whatsappConsent) {
    const candidates = await db.lead.findMany({ where: { AND: clauses }, select: { id: true, tags: true } });
    const matching = candidates.filter((lead) => hasAllLeadTags(lead.tags, tags)
      && (!whatsappConsent || hasAllLeadTags(lead.tags, WHATSAPP_OPT_IN_TAG) === (whatsappConsent === 'attested')));
    clauses.push({ id: { in: matching.map((lead) => lead.id) } });
  }
  return { AND: clauses };
}

export function leadListOrder(filters) {
  const allowed = ['createdAt', 'updatedAt', 'name', 'score', 'status', 'source', 'followupCount', 'lastMessageAt', 'repliedAt'];
  const field = allowed.includes(filters.sortBy) ? filters.sortBy : 'createdAt';
  const direction = (filters.sortOrder ?? filters.sortDir) === 'asc' ? 'asc' : 'desc';
  return [{ [field]: direction }, { id: direction }];
}
