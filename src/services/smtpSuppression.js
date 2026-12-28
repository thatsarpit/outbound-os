import { simpleParser } from 'mailparser';
import { cancelQueuedEmail, suppressEmailLeads } from '../utils/emailUnsubscribe.js';

const normalized = (value) =>
  String(value || '')
    .trim()
    .toLowerCase();
const address = (value) => (value?.value?.length === 1 ? normalized(value.value[0].address) : '');
const one = (mail, key) => {
  const rows = mail.headerLines.filter((line) => line.key === key);
  return rows.length === 1 ? rows[0].line.slice(key.length + 1).trim() : '';
};

function fields(section) {
  const result = new Map();
  for (const line of section.replace(/\n[ \t]+/g, ' ').split('\n')) {
    const match = /^([a-z-]+):\s*(.*)$/i.exec(line);
    if (!match || result.has(match[1].toLowerCase())) return new Map();
    result.set(match[1].toLowerCase(), match[2].trim());
  }
  return result;
}

// Mailparser normally merges message/delivery-status into prose. Parse the actual
// MIME part separately so quoted text cannot supply an action, status or address.
export async function readSmtpFailure(bytes) {
  if (bytes.length > 2 * 1024 * 1024) return null;
  try {
    const mail = await simpleParser(bytes, { keepDeliveryStatus: true, skipTextToHtml: true });
    const type = mail.headers.get('content-type');
    const complaint = type?.params?.['report-type'] === 'feedback-report';
    if (
      type?.value !== 'multipart/report' ||
      (!complaint && type.params?.['report-type'] !== 'delivery-status') ||
      !one(mail, 'content-type') ||
      one(mail, 'return-path') !== '<>' ||
      !one(mail, 'from') ||
      !one(mail, 'to') ||
      mail.headers.has('cc') ||
      mail.headers.has('reply-to') ||
      /^(?:fw|fwd):/i.test(mail.subject || '') ||
      mail.headerLines.some(({ key }) => /^(?:resent-|x-forwarded-|arc-)/.test(key))
    )
      return null;
    const [report, original] = mail.attachments;
    if (
      mail.attachments.length !== 2 ||
      report.contentType !== (complaint ? 'message/feedback-report' : 'message/delivery-status') ||
      !['message/rfc822', 'text/rfc822-headers'].includes(original.contentType) ||
      report.size > 65536
    )
      return null;
    const sections = report.content.toString().trim().replaceAll('\r\n', '\n').split(/\n\n+/);
    let recipient, reporting;
    if (complaint) {
      if (sections.length !== 1) return null;
      const feedback = fields(sections[0]);
      const originalFrom = normalized(feedback.get('original-mail-from'));
      if (
        feedback.get('version') !== '1' ||
        normalized(feedback.get('feedback-type')) !== 'abuse' ||
        !feedback.get('user-agent') ||
        ![address(mail.to), '<' + address(mail.to) + '>'].includes(originalFrom)
      )
        return null;
      recipient = normalized(feedback.get('original-rcpt-to')).match(/^rfc822;\s*([^\s<>@,;]+@[^\s<>@,;]+)$/)?.[1];
      if (!recipient) return null;
      reporting = normalized(feedback.get('reporting-mta'));
    } else {
      if (sections.length !== 2) return null;
      const server = fields(sections[0]);
      const details = fields(sections[1]);
      recipient = normalized(details.get('final-recipient')).match(/^rfc822;\s*([^\s<>@,;]+@[^\s<>@,;]+)$/)?.[1];
      if (
        !recipient ||
        (details.has('original-recipient') &&
          normalized(details.get('original-recipient')) !== normalized(details.get('final-recipient')))
      )
        return null;
      // Reject policy failures, full mailboxes and temporary errors. Only permanent
      // destination-address failures are evidence about the recipient itself.
      const status = details.get('status');
      if (
        normalized(details.get('action')) !== 'failed' ||
        !/^5\.1\.[1236]$/.test(status) ||
        (details.has('diagnostic-code') && !/^smtp;\s*5\d\d\b/i.test(details.get('diagnostic-code')))
      )
        return null;
      reporting = normalized(server.get('reporting-mta'));
    }
    const sent = await simpleParser(original.content, { skipTextToHtml: true });
    const id = one(sent, 'message-id');
    if (
      !/^<[^\s<>]+@[^\s<>]+>$/.test(id) ||
      !one(sent, 'to') ||
      !one(sent, 'from') ||
      address(sent.to) !== recipient ||
      !address(sent.from) ||
      address(sent.from) !== address(mail.to) ||
      (mail.inReplyTo && mail.inReplyTo !== id) ||
      [].concat(mail.references || []).some((ref) => ref !== id)
    )
      return null;
    return { mail, id, recipient, reporting, ...(complaint && { complaint: true }) };
  } catch {
    return null;
  }
}

function trustedReport(account, evidence, envelopeFrom) {
  const { mail, reporting } = evidence;
  const smtp = normalized(account.smtpHost);
  const imap = normalized(account.imapHost);
  const domain = smtp.replace(/^smtp\./, '');
  if (
    !account.enabled ||
    account.status !== 'verified' ||
    account.provider === 'brevo' ||
    !account.imapSecure ||
    !imap ||
    !domain.includes('.') ||
    normalized(account.imapUser || account.smtpUser) !== normalized(account.email) ||
    address(mail.to) !== normalized(account.email) ||
    normalized(envelopeFrom) !== address(mail.from) ||
    ![
      'mailer-daemon@' + domain,
      'postmaster@' + domain,
      ...(evidence.complaint ? ['abuse@' + domain] : []),
    ].includes(address(mail.from)) ||
    reporting !== 'dns; ' + smtp
  )
    return false;
  // Only trust the configured receiver's locally prepended result. Anything
  // below the first transport trace could have been supplied by the sender.
  const trace = mail.headerLines.findIndex((line) => line.key === 'received');
  const auth = mail.headerLines.findIndex((line) => line.key === 'authentication-results');
  if (auth < 0 || auth >= trace) return false;
  // The first hop must name this receiver. Ignore comments and the timestamp
  // so neither can substitute for the actual receiving host.
  const hop = normalized(mail.headerLines[trace].line)
    .replace(/\([^()]*\)/g, ' ')
    .split(';')[0];
  if (/[()"]/.test(hop)) return false;
  const receivers = [...hop.matchAll(/\sby\s+([^\s]+)/g)];
  if (receivers.length !== 1 || receivers[0][1] !== imap) return false;
  // A comment or quoted explanation is not a DKIM property.
  const header = normalized(one(mail, 'authentication-results')).replace(/\([^()]*\)/g, ' ');
  if (/[()"]/.test(header)) return false;
  const [host, ...results] = header.split(';').map((value) => value.trim());
  return (
    host === imap &&
    results.some((result) => {
      const domains = result.split(/\s+/).filter((field) => field.startsWith('header.d='));
      return /^dkim=pass\s/.test(result) && domains.length === 1 && domains[0] === 'header.d=' + domain;
    })
  );
}

export async function applySmtpFailure(tx, evidence, accountId, envelopeFrom, receivedAt, receiptId) {
  const account = await tx.emailAccount.findUnique({ where: { id: accountId } });
  if (!account || !trustedReport(account, evidence, envelopeFrom)) return null;
  const matches = await tx.message.findMany({
    where: { direction: 'outbound', channel: 'email', emailMessageId: evidence.id },
    take: 2,
    select: { id: true, leadId: true, emailAccountId: true, emailRecipient: true, sentAt: true, status: true },
  });
  const [sent] = matches;
  if (
    matches.length !== 1 ||
    sent.emailAccountId !== accountId ||
    normalized(sent.emailRecipient) !== evidence.recipient ||
    !(evidence.complaint ? ['sent', 'delivered', 'read'] : ['sent']).includes(sent.status) ||
    !sent.sentAt ||
    sent.sentAt > receivedAt
  )
    return null;
  const matchesNow = await tx.$queryRaw`SELECT id FROM Lead WHERE lower(trim(email)) = ${evidence.recipient}`;
  const ids = matchesNow.map((row) => Number(row.id));
  if (!ids.includes(sent.leadId)) return null;
  if (evidence.complaint) {
    const marked = await tx.message.updateMany({
      where: {
        id: sent.id,
        status: sent.status,
        OR: [{ providerStatusReason: null }, { providerStatusReason: { not: 'smtp_abuse_report' } }],
      },
      data: {
        providerDeliveryStatus: 'complaint',
        providerDeliveryAt: receivedAt,
        providerStatusReason: 'smtp_abuse_report',
      },
    });
    if (!marked.count) return null;
    await suppressEmailLeads(tx, ids, receivedAt, 'complained');
    await tx.activityLog.create({
      data: {
        type: 'smtp_complaint',
        message: 'SMTP abuse report confirmed.',
        accountId,
        leadId: sent.leadId,
        meta: JSON.stringify({ messageId: sent.id, receiptId, affectedContacts: ids.length }),
      },
    });
    return sent.leadId;
  }
  const changed = await tx.message.updateMany({
    where: { id: sent.id, status: 'sent' },
    data: {
      status: 'bounced',
      providerDeliveryStatus: 'hard_bounce',
      providerDeliveryAt: receivedAt,
      providerStatusReason: 'smtp_permanent_address_failure',
    },
  });
  if (!changed.count) return null;
  for (let offset = 0; offset < ids.length; offset += 400) {
    const batch = ids.slice(offset, offset + 400);
    await tx.lead.updateMany({
      where: {
        id: { in: batch },
        emailOptOut: false,
        emailStatus: { notIn: ['complained', 'suppressed', 'unsubscribed'] },
      },
      data: { emailStatus: 'bounced' },
    });
    await cancelQueuedEmail(tx, batch, 'smtp_permanent_address_failure');
  }
  await tx.activityLog.create({
    data: {
      type: 'smtp_bounce',
      message: 'Permanent SMTP address failure confirmed.',
      accountId,
      leadId: sent.leadId,
      meta: JSON.stringify({ messageId: sent.id, receiptId, affectedContacts: ids.length }),
    },
  });
  return sent.leadId;
}
