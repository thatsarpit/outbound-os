import { formatPhoneForWA } from '../utils/delay.js';
import { isBsuid } from '../utils/whatsappAddress.js';
import { hasWhatsAppOptOutTag } from '../utils/whatsappConsent.js';

export { hasWhatsAppOptOutTag } from '../utils/whatsappConsent.js';

const optOutTagNames = ['optout', 'opt_out', 'opted_out', 'unsubscribed', 'do_not_contact', 'dnc'];

export function whatsappSuppressionKeys(lead) {
  const mobile = String(lead?.mobile ?? '').trim();
  const keys = [];
  if (/^\+?[\d\s().-]+$/.test(mobile)) {
    const international = mobile.startsWith('+') || mobile.startsWith('00');
    const withoutOptionalTrunk = mobile.replace(/^((?:\+|00)[\d\s.-]{1,8})\(\s*0\s*\)/, '$1');
    const phone = international
      ? withoutOptionalTrunk.replace(/\D/g, '').slice(mobile.startsWith('00') ? 2 : 0)
      : formatPhoneForWA(mobile);
    if (/^\d{6,15}$/.test(phone)) keys.push(phone);
  }
  if (isBsuid(lead?.waUserId)) keys.push(lead.waUserId.trim());
  return keys;
}

/** Load only records carrying opt-out evidence, including records outside the audience. */
export async function guidedWhatsAppSuppressionKeys(db, accountId) {
  if (!Number.isSafeInteger(accountId) || accountId < 1) throw new Error('A WhatsApp sender is required for suppression.');
  const [tagged, refused] = await Promise.all([
    db.lead.findMany({
      where: { OR: optOutTagNames.map(tag => ({ tags: { contains: tag } })) },
      select: { mobile: true, waUserId: true, tags: true },
    }),
    db.$queryRaw`
      SELECT l.mobile, l.waUserId
      FROM "Message" m JOIN "Lead" l ON l.id = m.leadId
      WHERE m.waAccount = ${accountId} AND m.direction = 'outbound' AND m.channel = 'whatsapp'
        AND m.providerErrorCode = '131050'
      UNION
      SELECT l.mobile, l.waUserId
      FROM "WhatsAppReceipt" r
      JOIN "Message" m ON m.waMessageId = r.waMessageId AND m.waAccount = r.accountId
      JOIN "Lead" l ON l.id = m.leadId
      WHERE r.accountId = ${accountId} AND r.failureCode = 131050
        AND m.direction = 'outbound' AND m.channel = 'whatsapp'
    `,
  ]);
  return new Set([...tagged.filter(hasWhatsAppOptOutTag), ...refused].flatMap(whatsappSuppressionKeys));
}

export async function guidedWhatsAppSuppressed(db, lead, accountId) {
  const keys = whatsappSuppressionKeys(lead);
  if (keys.length === 0) return false;
  const suppressed = await guidedWhatsAppSuppressionKeys(db, accountId);
  return keys.some(key => suppressed.has(key));
}

// Receipt facts remain authoritative even if a later delivery update changes the message row.
// Suppression belongs to the sending business, so another account must not inherit it.
export async function suppressedWhatsAppLeads(db, leadIds, accountId = null, { includeWorkspaceOptOut = true } = {}) {
  if (!leadIds.length) return new Set();
  const suppressed = new Set();
  const ids = [...new Set(leadIds)];
  for (let offset = 0; offset < ids.length; offset += 200) {
    const batch = ids.slice(offset, offset + 200);
    const [messages, leads] = await Promise.all([db.message.findMany({
      where: { leadId: { in: batch }, channel: 'whatsapp', direction: 'outbound',
        ...(accountId ? { waAccount: accountId } : {}) },
      select: { leadId: true, waAccount: true, waMessageId: true, providerErrorCode: true },
    }), includeWorkspaceOptOut ? db.lead.findMany({
      where: { id: { in: batch }, tags: { not: null } }, select: { id: true, tags: true },
    }) : []]);
    for (const lead of leads) if (hasWhatsAppOptOutTag(lead)) suppressed.add(lead.id);
    for (const row of messages) if (['131050'].includes(row.providerErrorCode)) suppressed.add(row.leadId);
    const providerIds = [...new Set(messages.map(row => row.waMessageId).filter(Boolean))];
    for (let index = 0; index < providerIds.length; index += 500) {
      const receipts = await db.whatsAppReceipt.findMany({
        where: { failureCode: { in: [131050] }, waMessageId: { in: providerIds.slice(index, index + 500) },
          ...(accountId ? { accountId } : {}) },
        select: { accountId: true, waMessageId: true },
      });
      const refused = new Set(receipts.map(row => `${row.accountId}:${row.waMessageId}`));
      for (const row of messages) if (refused.has(`${row.waAccount}:${row.waMessageId}`)) suppressed.add(row.leadId);
    }
  }
  return suppressed;
}

export async function whatsappAddressSuppressed(db, address, accountId) {
  const value = String(address || '').trim();
  const digits = value.replace(/\D/g, '');
  const variants = /^\+?[\d\s().-]+$/.test(value) ? [value, digits, `+${digits}`] : [value];
  const leads = await db.lead.findMany({
    where: { OR: [{ mobile: { in: [...new Set(variants)] } }, { waUserId: value }] },
    select: { id: true },
  });
  return (await suppressedWhatsAppLeads(db, leads.map(lead => lead.id), accountId)).size > 0;
}
