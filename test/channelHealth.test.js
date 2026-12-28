import test from 'node:test';
import assert from 'node:assert/strict';
import { channelHealth, describeChannels } from '../src/services/channelHealth.js';
import { ACTIVATION_REQUIRED, isEmailActivationError } from '../src/utils/emailActivation.js';
import { dismissed, dismissalDuration, dismissalKey } from '../web/src/lib/health-dismissal.ts';

const channels = { enabled: ['email', 'whatsapp'], connected: ['email'] };
const waAccounts = [{ id: 12, enabled: true, isReady: false }];
const emailAccounts = [{ id: 2 }, { id: 4 }];
const count = (channel, n) => ({ channel, _count: { _all: n } });
const campaigns = [
  { id: 1, channel: 'email', senderAccountId: 2 },
  { id: 2, channel: 'both', emailSenderAccountId: 4, whatsappSenderAccountId: 12 },
];
const step = { draftId: 9, draftVersion: 2, draft: { version: 2, steps: '[{"channel":"email"}]' },
  stepIndex: 0, deliveryConfig: '{"emailId":2}' };

test('opted out and never connected senders do not trigger warnings', async () => {
  const options = { channels: { enabled: ['email'], connected: [] }, waAccounts, emailAccounts: [] };
  const db = { message: { groupBy({ by, where }) {
    assert.deepEqual(by, ['channel']);
    assert.deepEqual(where.channel.in, ['email']);
    return [];
  } } };
  const result = await channelHealth(db, options);
  assert.equal(result.states.whatsapp, 'not_used');
  assert.equal(result.states.email, 'not_connected');
  assert.deepEqual(result.issues, []);
  assert.deepEqual(describeChannels({ channels, waAccounts, campaigns }).issues, []);
  assert.deepEqual(describeChannels({ channels, waAccounts, previousWa: [12], booting: true }).issues, []);
});

test('a previously working sender warns until an active campaign depends on it', () => {
  const base = { channels, waAccounts, previousWa: [12] };
  assert.equal(describeChannels(base).issues[0].severity, 'warn');
  const issue = describeChannels({ ...base, campaigns }).issues[0];
  assert.equal(issue.severity, 'down');
  assert.deepEqual(issue.campaignIds, [2]);
  assert.equal(describeChannels({ ...base, waAccounts: [{...waAccounts[0], enabled: false }] }).issues.length, 0);
});

test('a first setup error is silent until a mailbox has worked', () => {
  const mailbox = { id: 2, status: 'error', lastError: 'Authentication failed' };
  const base = { channels: { enabled: ['email'], connected: [] }, emailAccounts: [mailbox] };
  assert.deepEqual(describeChannels(base).issues, []);
  assert.equal(describeChannels({ ...base, previousMail: [2] }).issues[0].severity, 'warn');
});

test('a reviewed sender rotation is included in a campaign outage', () => {
  const rotation = { id: 45, emailRotation: '{"ids":[2,3]}', channel: 'email' };
  const [issue] = describeChannels({ channels, emailAccounts, activationIds: [2], campaigns: [rotation] }).issues;
  assert.deepEqual(issue.campaignIds, [45]);
});

test('material delivery failures show only the enabled channel total', () => {
  const result = describeChannels({ channels, totals: [count('email', 2426), count('sms', 50)] });
  assert.equal(result.failedCount, 2426);
  assert.equal(result.issues[0].severity, 'warn');
  assert.match(result.issues[0].message, /2,426/);
});

test('SMTP activation is actionable, scoped to the right sender, and never leaks credentials', () => {
  const lastError = '550 Your SMTP account is not yet activated. private@invalid.test';
  assert.equal(isEmailActivationError(lastError), true);
  assert.equal(isEmailActivationError('Your SMTP account is activated'), false);
  const result = describeChannels({ channels, emailAccounts: [{ id: 2, lastError }, { id: 4 }],
    campaigns, steps: [step, step, { ...step, draftId: 15, draftVersion: 1 }],
    today: [count('email', 6)], totals: [count('email', 6)] });
  assert.equal(result.issues.length, 1);
  const [issue] = result.issues;
  assert.equal(issue.code, ACTIVATION_REQUIRED);
  assert.equal(issue.severity, 'down');
  assert.deepEqual(issue.campaignIds, [1]);
  assert.equal(issue.sequenceCount, 1);
  assert.match(issue.message, /6 failed emails today/);
  assert.doesNotMatch(JSON.stringify(result), /private@/);
});

test('later acceptance clears activation on that sender only and paused work is not marked down', async () => {
  let accepted = 4;
  const db = {
    message: { groupBy({ by, _max }) {
      if (by[0] === 'channel') return [];
      if (_max.updatedAt) return [{ emailAccountId: 2, _max: { updatedAt: new Date(10) } }];
      return [{ emailAccountId: accepted, _max: { sentAt: new Date(20) } }];
    } },
    campaign: { findMany: () => campaigns }, sequenceEnrollment: { findMany: () => [step] },
  };
  const options = { channels, emailAccounts, waAccounts: [] };
  assert.equal((await channelHealth(db, options)).issues[0].severity, 'down');
  assert.equal((await channelHealth(db, { ...options, paused: true })).issues[0].severity, 'warn');
  accepted = 2;
  assert.deepEqual((await channelHealth(db, options)).issues, []);
});

test('seven day dismissal is scoped to user, workspace, issue and severity', () => {
  const issue = { area: 'email', code: ACTIVATION_REQUIRED, severity: 'warn', senderIds: [2] };
  const key = dismissalKey('a', 'one', issue);
  const memory = { [key]: 10 + dismissalDuration };
  assert.equal(dismissed(key, memory, 10), true);
  assert.equal(dismissed(key, memory, 10 + 7 * 86400000), false);
  assert.notEqual(key, dismissalKey('b', 'one', issue));
  assert.notEqual(key, dismissalKey('a', 'two', issue));
  assert.notEqual(key, dismissalKey('a', 'one', { ...issue, severity: 'down' }));
});

test('SQLite evidence is outbound-only, timezone bounded and resolved by later delivery', async t => {
  const { mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { createPrismaClient } = await import('../src/utils/createPrismaClient.js');
  const directory = mkdtempSync(join(tmpdir(), 'outbound-channel-health-'));
  const filename = join(directory, 'fixture.db');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const sql = new DatabaseSync(filename);
  const migrations = new URL('../prisma/migrations/', import.meta.url);
  try {
    for (const name of readdirSync(migrations).sort()) {
      const migration = new URL(name + '/migration.sql', migrations);
      if (existsSync(migration)) sql.exec(readFileSync(migration, 'utf8'));
    }
  } finally { sql.close(); }
  const db = createPrismaClient('file:' + filename);
  t.after(async () => db.$disconnect());
  const todayStart = new Date('2026-12-27T18:30:00Z');
  const options = { channels: { ...channels, enabled: [...channels.enabled, 'imessage', 'telegram'] },
    waAccounts, emailAccounts, todayStart };
  const { id: leadId } = await db.lead.create({ data: { name: 'Fixture', mobile: '15555550123' } });
  const base = { leadId, content: 'test', channel: 'email', emailAccountId: 2, status: 'failed', direction: 'outbound' };
  await db.message.createMany({ data: [
    { ...base, updatedAt: new Date(todayStart.getTime() - 1) },
    { ...base, updatedAt: todayStart, providerErrorMessage: 'Your SMTP account is not yet activated.' },
    { ...base, direction: 'inbound' },
  ] });
  const { id } = await db.campaign.create({ data: { name: 'Test', channel: 'email', messageTemplate: 'fixture', senderAccountId: 2, status: 'running' } });
  const offline = await db.iMessageAccount.create({ data: { name: 'Fixture', status: 'offline',
    serverUrl: 'https://fixture.invalid', password: 'fixture' } });
  const summary = await channelHealth(db, options);
  assert.equal(summary.states.imessage, 'not_connected');
  assert.equal(summary.failedCount, 2);
  assert.equal(summary.issues[0].code, ACTIVATION_REQUIRED);
  assert.deepEqual(summary.issues[0].campaignIds, [id]);
  assert.match(summary.issues[0].message, /1 failed email today/);
  await db.message.create({ data: { ...base, status: 'sent', sentAt: new Date(todayStart.getTime() + 100) } });
  assert.equal((await channelHealth(db, options)).issues[0].code, 'delivery_failed');
  await db.message.create({ data: { ...base, status: 'sent', channel: 'imessage', emailAccountId: null,
    imessageAccountId: offline.id, sentAt: todayStart } });
  const result = await channelHealth(db, options);
  assert.equal(result.states.imessage, 'error');
  assert.equal(result.issues.find(issue => issue.area === 'imessage').severity, 'warn');
});
