import { emailIdentity, verificationEnabled } from '../utils/emailVerification.js';

const SETTINGS = 'workspace.email_verification_v2';
export const verdicts = ['ready', 'invalid', 'disposable', 'role', 'risky', 'catch_all', 'unknown'];
export const DAY = 86400000;
export const uniqueAddresses = values => [...new Set(values.map(emailIdentity).filter(Boolean))];

export async function verificationSettings(db) {
  const row = await db.systemConfig.findUnique({ where: { key: SETTINGS } });
  const prefs = row ? JSON.parse(row.value) : {};
  // An installation-wide requirement is a floor, including for delegated admins.
  const required = verificationEnabled();
  return { catchAllDomains: prefs.catchAllDomains || [], enabled: required || prefs.enabled === true, required, autoImport: prefs.autoImport === true,
    unknownPolicy: !required && prefs.enabled === true && prefs.unknownPolicy === 'send' ? 'send' : 'hold' };
}

export async function saveVerificationSettings(db, input) {
  if (typeof input?.enabled !== 'boolean' || typeof input.autoImport !== 'boolean' ||
      !['send', 'hold'].includes(input.unknownPolicy) ||
      (verificationEnabled() && (!input.enabled || input.unknownPolicy !== 'hold'))) {
    throw Object.assign(new Error('Choose valid verification settings and keep required protection enabled.'), { statusCode: 400 });
  }
  const { enabled, autoImport, unknownPolicy } = input;
  const catchAllDomains = input.catchAllDomains ?? [];
  if (!Array.isArray(catchAllDomains) || catchAllDomains.length > 100 ||
      catchAllDomains.some(domain => typeof domain !== 'string' || domain.length > 253 ||
        !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(domain))) {
    throw Object.assign(new Error('List up to 100 exact, lowercase catch-all domains.'), { statusCode: 400 });
  }
  const value = JSON.stringify({ enabled, autoImport, unknownPolicy, catchAllDomains });
  await db.systemConfig.upsert({ where: { key: SETTINGS }, create: { key: SETTINGS, value }, update: { value } });
  return verificationSettings(db);
}

// Addresses belong to this workspace's database. Only the immutable recipient
// captured at send time can provide positive evidence for the current address.
export async function addressHistory(db, addresses, now = new Date(), { contactsOnly = false } = {}) {
  const history = new Map();
  const row = address => {
    const email = emailIdentity(address);
    if (!history.has(email)) history.set(email, {});
    return history.get(email);
  };
  const emails = uniqueAddresses(addresses);
  for (let i = 0; i < emails.length; i += 400) {
    const batch = emails.slice(i, i + 400);
    const contacts = await db.$queryRaw`SELECT lower(trim(email)) AS email, emailStatus, emailOptOut, emailOptOutAt
      FROM Lead WHERE lower(trim(email)) IN (SELECT value FROM json_each(${JSON.stringify(batch)}))`;
    for (const contact of contacts) {
      const item = row(contact.email);
      item.inWorkspace = true;
      if (contact.emailStatus === 'bounced') item.hardBounce = true;
      if (contact.emailOptOut || contact.emailOptOutAt || ['complained','suppressed','unsubscribed'].includes(contact.emailStatus))
        item.suppressed = true;
    }
    if (contactsOnly) continue;
    const messages = await db.message.findMany({
      where: { channel: 'email', direction: 'outbound', emailRecipient: { in: batch }, OR: [
        { status: 'bounced' }, { providerDeliveryStatus: { in: ['hard_bounce', 'invalid'] } },
        { providerDeliveryAt: { gte: new Date(+now - 30 * DAY), lte: now },
          providerDeliveryStatus: { in: ['delivered','soft_bounce','deferred','blocked','error'] } },
      ] },
      select: { emailRecipient: true, status: true, providerDeliveryAt: true, providerDeliveryStatus: true },
    });
    // Later opens and clicks can supersede the message's current delivery
    // status. Preserve an applied delivery receipt, never infer it from a click.
    const receipts = await db.emailDeliveryEvent.findMany({
      where: { outcome: 'applied', recipient: { in: batch }, event: 'delivered', messageId: { not: null },
        occurredAt: { gte: new Date(+now - 30 * DAY), lte: now } },
      select: { recipient: true, occurredAt: true, message: { select: { emailRecipient: true } } },
    });
    for (const receipt of receipts) {
      if (receipt.message?.emailRecipient === receipt.recipient)
        messages.push({ emailRecipient: receipt.recipient, providerDeliveryStatus: 'delivered', providerDeliveryAt: receipt.occurredAt });
    }
    for (const message of messages) {
      const item = row(message.emailRecipient);
      if (message.status === 'bounced' || ['hard_bounce','invalid'].includes(message.providerDeliveryStatus)) item.hardBounce = true;
      else if (+message.providerDeliveryAt >= (item.time || 0)) {
        const delivered = message.providerDeliveryStatus === 'delivered';
        if (+message.providerDeliveryAt === item.time && delivered) continue;
        Object.assign(item, { time: +message.providerDeliveryAt, delivered, temporary: !delivered });
      }
    }
  }
  return history;
}

export function permitted(result, settings) {
  if (result?.version !== 2) return false;
  if (result.status === 'ready') return result.mailboxVerified === true && result.canSend === true;
  // The only override is for a working domain with an unconfirmed mailbox.
  return settings.unknownPolicy === 'send' && result.status === 'unknown' && result.reason === 'mailbox_unconfirmed';
}

export function cachedVerdict(saved, history = {}, now = new Date()) {
  if (!saved || saved.expiresAt <= now || +saved.checkedAt < +now - 30 * DAY) return null;
  let result;
  try { result = JSON.parse(saved.result); } catch { return null; }
  if (result?.version !== 2 || result.status !== saved.status || result.email !== saved.email) return null;
  if (history.suppressed || history.hardBounce || result.reason === 'hard_bounce') return null;
  if ((result.status === 'catch_all') !== Boolean(history.catchAll)) return null;
  if ((result.evidenceAt || 0) !== (history.time || 0)) return null;
  if (result.status === 'ready' && !history.delivered) return null;
  return result;
}

export function verificationSummary(results) {
  const counts = {};
  for (const result of results) {
    const status = result?.status || 'unchecked';
    counts[status] = (counts[status] || 0) + 1;
  }
  const total = results.length;
  const uncertain = (counts.unknown || 0) + (counts.catch_all || 0);
  const unknownPercent = total ? Math.round(100 * uncertain / total) : 0;
  return { counts, total, unknownPercent, warning: total && uncertain >= total / 5
    ? 'At least one in five addresses is unconfirmed or catch-all. Review this audience before sending.' : null };
}
