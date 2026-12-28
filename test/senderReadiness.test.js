import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkSenderDomain, senderDomainRecords } from '../src/services/brevoDomainChecks.js';
import { loadEmailReceiptEvidence } from '../src/utils/emailReceiving.js';
import { createPrismaClient } from '../src/utils/createPrismaClient.js';
import { senderReadiness } from '../web/src/lib/sender-readiness.ts';

const now = Date.parse('2026-12-28T00:00:00Z');
const recent = new Date(now - 30_000).toISOString();
const sender = { id: 8, status: 'verified', enabled: true, email: 'sales@example.test', provider: 'custom' };
const records = { domain: 'example.test', mx: 'found', spf: 'found', dkim: 'found', dmarc: 'found', checkedAt: recent };

test('verified credentials and a send counter cannot confirm delivery or a working inbox', () => {
  const account = { ...sender, sentToday: 20, receivingProvider: 'cloudflare', receivingReady: true };
  const status = senderReadiness(account, [], undefined, now);
  assert.equal(status.connected, true);
  assert.equal(status.receiving, false);
  assert.equal(status.delivery, null);
  assert.equal(status.reply, null);
  assert.match(status.next, /domain records/);
  const withReceipts = senderReadiness({ ...account, lastCloudflareReceiptAt: recent,
    lastConfirmedDeliveryAt: recent, lastMatchedReplyAt: recent }, [], records, now);
  assert.equal(withReceipts.receiving, true);
  assert.equal(withReceipts.delivery, recent);
  assert.equal(withReceipts.reply, recent);
  assert.match(withReceipts.next, /Confirm.*test/);
});

test('activation errors override previous delivery and remain scoped to the sender', () => {
  const issues = [{ code: 'smtp_activation_required', senderIds: [8] }];
  const account = { ...sender, lastConfirmedDeliveryAt: recent };
  assert.match(senderReadiness(account, issues, records, now).next, /activate sending/);
  assert.equal(senderReadiness({ ...account, id: 1 }, issues, records, now).blocked, false);
  assert.equal(senderReadiness({ ...account, lastError: 'SMTP account is not yet activated' }).blocked, true);
  assert.match(senderReadiness({ ...account, enabled: false }, issues, records, now).next, /Enable/);
});

test('stale syncs, unrelated DNS results and invalid or future observations stay unconfirmed', () => {
  const account = { ...sender, imapHost: 'mail.example.test', imapUser: sender.email, hasImapPass: true,
    lastSyncAt: new Date(now - 3600_000).toISOString(), lastConfirmedDeliveryAt: 'invalid', lastImapReceiptAt: 'invalid',
    lastMatchedReplyAt: new Date(now + 300_000).toISOString() };
  const status = senderReadiness(account, [], { ...records, domain: 'other.example.test' }, now);
  assert.equal(status.delivery, null);
  assert.equal(status.reply, null);
  assert.equal(status.receiving, false);
  assert.equal(status.domain, undefined);
  assert.equal(status.inbox, 'Sync overdue');
  assert.equal(status.received, null);
  assert.equal(senderReadiness({ ...account, lastSyncAt: recent }, [], records, now).receiving, true);
});

test('domain checks accept only verified saved senders, omit TXT contents and never guess a DKIM selector', async () => {
  const db = { emailAccount: { findUnique: async ({ where }) => where.id === 8 ? sender : { ...sender, status: 'pending' } } };
  let calls = 0;
  const check = async (domain, provider) => {
    calls++;
    assert.equal(domain, 'example.test');
    assert.equal(provider, 'custom');
    return checkSenderDomain(domain, provider, {
      resolveTxt: async host => host.startsWith('_dmarc') ? [['v=DMARC1;', ' p=none']] : [['v=spf1 include:private.example.test -all']],
      resolveMx: async () => { throw Object.assign(new Error(), { code: 'ETIMEOUT' }); },
      resolveCname: async () => { calls++; return ['unexpected']; },
    });
  };
  for (const id of [0, 5, 'example.test', 1.2]) assert.equal(await senderDomainRecords(db, id, check), null);
  const result = await senderDomainRecords(db, 8, check);
  assert.equal(calls, 1);
  assert.equal(result.mx, 'unknown');
  assert.equal(result.spf, 'found');
  assert.equal(result.dmarc, 'found');
  assert.equal(result.dkim, 'unknown');
  assert.ok(!JSON.stringify(result).includes('private.example.test'));
});

test('a shared webhook credits the sender of the matched outbound message only', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'sender-history-'));
  const file = join(folder, 'test.db');
  const sql = new DatabaseSync(file);
  for (const name of readdirSync('prisma/migrations').filter(name => /^\d/.test(name)).sort()) {
    sql.exec(readFileSync(join('prisma/migrations', name, 'migration.sql'), 'utf8'));
  }
  sql.close();
  const db = createPrismaClient('file:' + file);
  t.after(async () => { await db.$disconnect(); rmSync(folder, { recursive: true }); });
  const lead = await db.lead.create({ data: { mobile: 'no-phone:fixture-sender', name: 'Fixture', email: 'casey@example.test' } });
  const message = await db.message.create({ data: { leadId: lead.id, channel: 'email', direction: 'outbound',
    emailAccountId: 8, content: 'Test fixture' } });
  const receivedAt = new Date(recent);
  for (const [event, messageId] of [['delivered', message.id], ['delivered', null], ['sent', message.id]]) {
    await db.emailDeliveryEvent.create({ data: { eventKey: event + messageId, emailAccountId: 5, event, recipient: lead.email,
      outcome: messageId ? 'applied' : 'unmatched', messageId, receivedAt } });
  }
  const evidence = await loadEmailReceiptEvidence(db, [5, 8]);
  assert.deepEqual(evidence.get(8).lastConfirmedDeliveryAt, receivedAt);
  assert.equal(evidence.get(5).lastConfirmedDeliveryAt, null);
  assert.deepEqual((await loadEmailReceiptEvidence(db, [8])).get(8).lastConfirmedDeliveryAt, receivedAt);
});
