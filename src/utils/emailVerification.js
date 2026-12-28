import isEmail from 'validator/lib/isEmail.js';
import isFQDN from 'validator/lib/isFQDN.js';
import Mailchecker from 'mailchecker';
import { domainToASCII } from 'node:url';
import addressparser from 'nodemailer/lib/addressparser';

const disposable = new Set(Mailchecker.blacklist());
const roles = new Set([
  'admin', 'administrator', 'info', 'sales', 'support', 'contact', 'office', 'hello', 'accounts',
  'accounting', 'billing', 'orders', 'customerservice', 'careers', 'jobs', 'hr', 'team', 'help',
  'marketing', 'press', 'reception', 'service', 'webmaster', 'postmaster', 'abuse', 'security',
]);
const free = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'icloud.com', 'me.com', 'aol.com',
  'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'zoho.com',
]);
const typos = new Map([
  ['gmial.com', 'gmail.com'], ['gmai.com', 'gmail.com'], ['gamil.com', 'gmail.com'],
  ['gmail.con', 'gmail.com'], ['gmail.co', 'gmail.com'], ['gmail.cmo', 'gmail.com'],
  ['hotmial.com', 'hotmail.com'], ['hotmai.com', 'hotmail.com'], ['outlok.com', 'outlook.com'],
  ['outllook.com', 'outlook.com'], ['yaho.com', 'yahoo.com'], ['yahoo.con', 'yahoo.com'],
]);

// Consumer providers and hosted mail clusters route entire domains. Security
// gateways can sit in front of many unrelated inboxes. Neither identifies a
// recipient, so these hints must never establish delivery or a probe refusal.
const mxProviders = [
  ['Google', ['google.com', 'googlemail.com']],
  ['Microsoft', ['protection.outlook.com', 'olc.protection.outlook.com', 'hotmail.com']],
  ['Yahoo', ['yahoodns.net', 'yahoo.com']],
  ['Proofpoint', ['pphosted.com', 'ppe-hosted.com']],
  ['Mimecast', ['mimecast.com', 'mimecastprotect.com']],
  ['Barracuda', ['barracudanetworks.com', 'barracuda.com', 'ess.barracudanetworks.com']],
];

export const verificationEnabled = () => process.env.EMAIL_VERIFICATION_ENABLED === 'true';

export function emailIdentity(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function recipientAddresses(values) {
  return values.filter(Boolean).flatMap(value => addressparser(String(value), { flatten: true }).map(part => part.address || ''));
}

function signals(input, history) {
  const smtpCode = history.smtpCode;
  return {
    email: emailIdentity(input), domain: null, roleAccount: false, freeProvider: false,
    provider: null, mx: [], implicitMx: false, mxHost: null, suggestion: null,
    spfPresent: null, dmarcPresent: null,
    smtpCode: Number.isInteger(smtpCode) && smtpCode >= 200 && smtpCode <= 599 ? smtpCode : null,
  };
}

// Scores are an explanation of the evidence, never a threshold for sending.
function verdict(details, status, reason, reasonText, mailboxVerified = false) {
  const breakdown = [];
  const add = (label, points) => breakdown.push({ label, points });
  if (status === 'invalid' || status === 'disposable') {
    add(reasonText, 0);
  } else {
    add('Valid format', 20);
    if (details.mx.length) add('Mail exchange published', 30);
    if (details.implicitMx) add('Address record fallback', 15);
    if (mailboxVerified) add('Confirmed recent delivery', 50);
    if (status === 'role') add('Shared inbox', -15);
    if (status === 'catch_all') add('Catch-all domain', -25);
    if (status === 'risky') add(reasonText, -15);
    if (reason === 'temporary_failure') add('Temporary delivery failure', -10);
  }
  const score = breakdown.reduce((sum, item) => sum + item.points, 0);
  return { ...details, status, reason, reasonText, score, breakdown, mailboxVerified, canSend: status === 'ready' };
}

export function historyVerdict(input, history = {}) {
  if (history.hardBounce) {
    return verdict(signals(input, history), 'invalid', 'hard_bounce', 'This address previously returned a permanent delivery failure.');
  }
  if (history.suppressed) {
    return verdict(signals(input, history), 'invalid', 'suppressed', 'This address is on the workspace suppression list.');
  }
  return null;
}

async function txtIndicator(lookup, name, pattern) {
  if (!lookup) return null;
  try {
    return (await lookup(name)).some(parts => pattern.test(parts.join('').trim()));
  } catch (error) {
    return ['ENODATA', 'ENOTFOUND'].includes(error?.code) ? false : null;
  }
}

async function routing(details, lookupMx, lookupAddress) {
  const unavailable = () => verdict(details, 'unknown', 'dns_unavailable', 'The domain lookup was inconclusive. Try again later.');
  const { domain } = details;
  let records;
  try {
    records = await lookupMx(domain);
  } catch (error) {
    if (error?.code === 'ENOTFOUND') return verdict(details, 'invalid', 'domain_not_found', 'The email domain does not exist.');
    if (error?.code !== 'ENODATA') return unavailable();
    records = [];
  }
  if (!Array.isArray(records)) return unavailable();
  if (!records.length) {
    // RFC 5321 implicit MX applies only when MX records are absent.
    try {
      if (lookupAddress && await lookupAddress(domain) === true) {
        details.implicitMx = true;
        return null;
      }
    } catch { return unavailable(); }
    return verdict(details, 'unknown', 'no_mx_records', 'No mail route could be confirmed for this domain.');
  }
  // RFC 7505 requires a single null MX with preference zero. A contradictory
  // answer must not permanently invalidate a contact.
  if (records.some(row => row?.exchange === '' || row?.exchange === '.')) {
    if (records.length === 1 && records[0].priority === 0) {
      return verdict(details, 'invalid', 'null_mx', 'The domain explicitly declines email.');
    }
    return verdict(details, 'unknown', 'conflicting_mx', 'The domain has inconsistent mail routing records.');
  }
  const hosts = [];
  for (const record of records) {
    if (typeof record?.exchange !== 'string') return unavailable();
    const host = record.exchange.toLowerCase().replace(/\.$/, '');
    const priority = record.priority ?? 0;
    if (!isFQDN(host) || host.length > 253 || !Number.isInteger(priority) || priority < 0 || priority > 65535) return unavailable();
    hosts.push({ host, priority });
  }
  hosts.sort((a, b) => a.priority - b.priority || a.host.localeCompare(b.host));
  details.mx = [...new Set(hosts.map(row => row.host))].slice(0, 10);
  const first = details.mx[0];
  details.provider = mxProviders.find(([, suffixes]) =>
    suffixes.some(suffix => first === suffix || first.endsWith('.' + suffix)))?.[0] || null;
  return null;
}

export async function checkEmailAddress(input, lookupMx, { lookupAddress, lookupTxt, history = {} } = {}) {
  const blocked = historyVerdict(input, history);
  if (blocked) return blocked;
  const details = signals(input, history);
  const { email } = details;
  // Quoted local parts may contain @ and spaces. Check the original syntax
  // before converting only the final domain to its ASCII DNS representation.
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const domain = email.length <= 254 && at > 0 && domainToASCII(email.slice(at + 1));
  if (!domain || /[\x00-\x1f\x7f]/.test(input) || !isEmail(email) || !isFQDN(domain) ||
      Buffer.byteLength(local) + domain.length + 1 > 254) {
    return verdict(details, 'invalid', 'invalid_syntax', 'Check the spelling and format of the email address.');
  }
  details.domain = domain;
  const name = local.replace(/^"(.*)"$/, '$1').split('+')[0];
  details.roleAccount = roles.has(name);
  details.freeProvider = free.has(domain);
  if (typos.has(domain)) {
    details.suggestion = local + '@' + typos.get(domain);
    return verdict(details, 'risky', 'possible_typo', 'The domain looks misspelled. Confirm the suggested address before changing it.');
  }
  const labels = domain.split('.');
  if (labels.some((_, i) => i < labels.length - 1 && disposable.has(labels.slice(i).join('.')))) {
    return verdict(details, 'disposable', 'disposable_domain', 'This domain appears on the temporary email list.');
  }
  if (labels.some(label => /^(?:temp-?mail|throwawaymail|disposablemail|10minutemail)\d*$/.test(label))) {
    return verdict(details, 'risky', 'possible_disposable', 'The domain name suggests a temporary inbox. Confirm the address.');
  }
  if (/^(?:spam[._-]?trap|honey[._-]?pot|no[._-]?reply|do[._-]?not[._-]?reply)$/.test(name)) {
    return verdict(details, 'risky', 'address_pattern', 'The name suggests an unmonitored address or potential trap. Review it manually.');
  }
  const failure = await routing(details, lookupMx, lookupAddress);
  if (failure) return failure;
  [details.spfPresent, details.dmarcPresent] = await Promise.all([
    txtIndicator(lookupTxt, domain, /^v=spf1(?:\s|$)/i),
    txtIndicator(lookupTxt, '_dmarc.' + domain, /^v=DMARC1(?:\s*;|$)/i),
  ]);
  if (history.catchAll) return verdict(details, 'catch_all', 'catch_all', 'This domain accepts mail for arbitrary recipients. The individual mailbox is uncertain.');
  if (history.temporary || (details.smtpCode >= 400 && details.smtpCode < 500)) {
    return verdict(details, 'unknown', 'temporary_failure', 'A recent temporary delivery failure needs another check.');
  }
  if (details.smtpCode >= 500) return verdict(details, 'unknown', 'delivery_refused', 'A refusal alone cannot establish a permanent mailbox failure.');
  const delivered = history.delivered === true;
  if (details.roleAccount) return verdict(details, 'role', 'role_account', 'This looks like a shared inbox. Review the intended recipient.', delivered);
  if (delivered) return verdict(details, 'ready', 'recent_delivery', 'The workspace recorded a recent delivery to this address.', true);
  return verdict(details, 'unknown', 'mailbox_unconfirmed', 'The domain has a mail route. This workspace has no recent confirmation of delivery to this address.');
}
