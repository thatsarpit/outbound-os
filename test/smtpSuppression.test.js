import test from 'node:test';
import assert from 'node:assert/strict';
import { applySmtpFailure, readSmtpFailure } from '../src/services/smtpSuppression.js';

const sender = 'sales@example.test';
const daemon = 'mailer-daemon@example.test';
const recipient = 'buyer@example.test';
const account = {
  enabled: true,
  status: 'verified',
  provider: 'custom',
  email: sender,
  smtpHost: 'smtp.example.test',
  imapHost: 'imap.example.test',
  imapSecure: true,
  imapUser: sender,
};
const report = [
  'Return-Path: <>',
  'Authentication-Results: imap.example.test; dkim=pass header.d=example.test',
  'Received: from smtp.example.test by imap.example.test with ESMTPS; Fri, 23 Oct 2026 12:00:00 +0000',
  'From: ' + daemon,
  'To: ' + sender,
  'Subject: Delivery failed',
  'Message-ID: <report@example.test>',
  'MIME-Version: 1.0',
  'Content-Type: multipart/report; report-type=delivery-status; boundary=fixture',
  '',
  '--fixture',
  'Content-Type: text/plain',
  '',
  'Destination not found.',
  '',
  '--fixture',
  'Content-Type: message/delivery-status',
  '',
  'Reporting-MTA: dns; smtp.example.test',
  '',
  'Final-Recipient: rfc822; ' + recipient,
  'Action: failed',
  'Status: 5.1.1',
  'Diagnostic-Code: smtp; 550 5.1.1 No such user',
  '',
  '--fixture',
  'Content-Type: message/rfc822',
  '',
  'From: ' + sender,
  'To: ' + recipient,
  'Message-ID: <outbound@example.test>',
  '',
  'Sample',
  '',
  '--fixture--',
  '',
].join('\r\n');
const parse = (text = report) => readSmtpFailure(Buffer.from(text));

test('permanent delivery failures bind the original message, sender and recipient', async () => {
  const evidence = await parse();
  assert.equal(evidence?.id, '<outbound@example.test>');
  assert.equal(evidence.recipient, recipient);
  assert.equal(evidence.reporting, 'dns; smtp.example.test');
  assert.equal((await parse(report.replace('message/rfc822', 'text/rfc822-headers')))?.id, evidence.id);
});

test('temporary, policy, quoted, duplicate, multi-recipient and forwarded reports cannot suppress', async () => {
  for (const [from, to] of [
    ['5.1.1', '4.1.1'],
    ['5.1.1', '5.7.1'],
    ['5.1.1', '5.2.2'],
    ['smtp; 550', 'smtp; 450'],
    ['Action: failed', 'Action: delayed'],
    ['Status:', 'Status: 5.1.1\r\nStatus:'],
    ['Action:', 'Original-Recipient: rfc822; other@example.test\r\nAction:'],
    ['To: ' + recipient, 'To: other@example.test'],
    ['Subject: Delivery', 'Subject: Fwd: Delivery'],
    ['To: ' + sender, 'To: ' + sender + '\r\nTo: ' + sender],
    ['Return-Path: <>', 'Return-Path: <other@example.test>'],
    ['message/delivery-status', 'text/plain'],
    ['No such user', 'No such user\r\n\r\nStatus: 5.1.1'],
    ['Message-ID: <outbound', 'Message-ID: <extra@example.test>\r\nMessage-ID: <outbound'],
  ])
    assert.equal(await parse(report.replace(from, to)), null, to);
  assert.equal(await readSmtpFailure(Buffer.alloc(2 * 1024 * 1024 + 1)), null);
});

test('only the configured IMAP receiver and its top authentication result can authorize lookup', async () => {
  const db = { emailAccount: { findUnique: async () => account } };
  const lines = report.split('\r\n');
  for (const text of [
    report.replace('by imap.example.test', 'by other.example.test (by imap.example.test)'),
    report.replace('by imap.example.test', 'by imap.example.test.invalid'),
    report.replace('by imap.example.test', 'by other.example.test by imap.example.test'),
    report.replace('dkim=pass', 'dkim=fail'),
    report.replace('header.d=example.test', 'header.d=other.example.test'),
    report.replace('header.d=example.test', 'header.d=other.example.test ( header.d=example.test )'),
    report.replace('header.d=example.test', 'header.d=other.example.test header.d=example.test'),
    report.replace('Results: imap', 'Results: other'),
    report.replace(lines[1], lines[1] + '\r\n' + lines[1]),
    report.replace(lines[1] + '\r\n' + lines[2], lines[2] + '\r\n' + lines[1]),
  ]) {
    const evidence = await parse(text);
    assert.ok(evidence);
    assert.equal(await applySmtpFailure(db, evidence, 1, daemon), null);
  }
  const evidence = await parse();
  assert.equal(await applySmtpFailure(db, evidence, 1, ''), null);
  for (const change of [
    { enabled: false },
    { status: 'pending' },
    { imapSecure: false },
    { provider: 'brevo' },
    { imapUser: 'other@example.test' },
  ]) {
    const tx = { emailAccount: { findUnique: async () => ({ ...account, ...change }) } };
    assert.equal(await applySmtpFailure(tx, evidence, 1, daemon), null);
  }
});

test('ambiguous, stale, delivered, missing or cross-account message matches cannot trigger writes', async () => {
  const evidence = await parse();
  const sent = {
    id: 17,
    leadId: 3,
    emailAccountId: 1,
    emailRecipient: recipient,
    status: 'sent',
    sentAt: new Date(1000),
  };
  for (const matches of [
    [],
    [sent, sent],
    [{ ...sent, emailAccountId: 2 }],
    [{ ...sent, status: 'delivered' }],
    [{ ...sent, sentAt: new Date(3000) }],
    [{ ...sent, emailRecipient: null }],
    [sent],
  ]) {
    const tx = {
      emailAccount: { findUnique: async () => account },
      message: { findMany: async () => matches },
      $queryRaw: async () => [{ id: 4 }],
    };
    assert.equal(await applySmtpFailure(tx, evidence, 1, daemon, new Date(2000)), null);
  }
});
