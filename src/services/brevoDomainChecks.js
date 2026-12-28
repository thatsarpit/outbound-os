import { Resolver } from 'node:dns/promises';
import { domainToASCII } from 'node:url';
import validator from 'validator';

const unavailable = { mx: 'unknown', spf: 'unknown', dkim: 'unknown', dmarc: 'unknown' };

async function lookup(query, matches) {
  try {
    const records = await query();
    return records.some(matches) ? 'found' : 'missing';
  } catch (error) {
    return ['ENODATA', 'ENOTFOUND'].includes(error.code) ? 'missing' : 'unknown';
  }
}

// Report public record presence only. Never return TXT contents or CNAME targets.
export async function checkBrevoDomain(domain, resolver) {
  return checkSenderDomain(domain, 'brevo', resolver);
}

export async function checkSenderDomain(domain, provider, resolver = new Resolver({ timeout: 1800, tries: 1 })) {
  const txt = (host, pattern) => lookup(() => resolver.resolveTxt(host), chunks => pattern.test(chunks.join('').trim()));
  const alias = selector => lookup(() => resolver.resolveCname(selector + '._domainkey.' + domain),
    name => Boolean(name && name !== '.'));
  const [mx, spf, dmarc, first, second] = await Promise.all([
    lookup(() => resolver.resolveMx(domain), record => Boolean(record.exchange && record.exchange !== '.')),
    txt(domain, /^v=spf1(?:\s|$)/i),
    txt('_dmarc.' + domain, /^v=DMARC1\s*;/i),
    // Generic SMTP credentials do not identify a selector. Never guess one.
    provider === 'brevo' ? alias('brevo1') : 'unknown',
    provider === 'brevo' ? alias('brevo2') : 'unknown',
  ]);
  const dkim = first === second ? first : [first, second].includes('unknown') ? 'unknown' : 'partial';
  return { mx, spf, dmarc, dkim };
}

// Only the provider's active sender list supplies domain names. Keep previews
// responsive on large accounts, even if recursive DNS is unavailable.
export async function previewBrevoSenders(senders, check = checkBrevoDomain) {
  const domainOf = email => email.slice(email.lastIndexOf('@') + 1);
  const queue = [...new Set(senders.map(({ email }) => domainOf(email)))];
  const checked = new Map();
  const deadline = Date.now() + 4000;
  async function worker() {
    while (queue.length && Date.now() < deadline) {
      const domain = queue.pop();
      checked.set(domain, await check(domain));
    }
  }
  await Promise.all(Array.from({ length: Math.min(queue.length, 4) }, worker));
  return senders.map(({ email }) => ({ email, ...(checked.get(domainOf(email)) || unavailable) }));
}

// The caller can only select an existing verified sender. A query string or
// form field cannot choose a domain or override the configured provider.
export async function senderDomainRecords(db, id, check = checkSenderDomain) {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const sender = await db.emailAccount.findUnique({
    where: { id }, select: { email: true, provider: true, status: true },
  });
  if (sender?.status !== 'verified' || !validator.isEmail(sender.email)) return null;
  const domain = domainToASCII(sender.email.slice(sender.email.lastIndexOf('@') + 1));
  if (!validator.isFQDN(domain)) return null;
  const records = await check(domain, sender.provider);
  return { domain, ...records, checkedAt: new Date().toISOString() };
}
