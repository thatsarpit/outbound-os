import { Resolver } from 'node:dns/promises';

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
export async function checkBrevoDomain(domain, resolver = new Resolver({ timeout: 1800, tries: 1 })) {
  const txt = (host, pattern) => lookup(() => resolver.resolveTxt(host), chunks => pattern.test(chunks.join('').trim()));
  const alias = selector => lookup(() => resolver.resolveCname(selector + '._domainkey.' + domain),
    name => Boolean(name && name !== '.'));
  const [mx, spf, dmarc, first, second] = await Promise.all([
    lookup(() => resolver.resolveMx(domain), record => Boolean(record.exchange && record.exchange !== '.')),
    txt(domain, /^v=spf1(?:\s|$)/i),
    txt('_dmarc.' + domain, /^v=DMARC1\s*;/i),
    alias('brevo1'),
    alias('brevo2'),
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
