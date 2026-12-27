import test from 'node:test';
import assert from 'node:assert/strict';
import { EMAIL_SYNC_STALE_AFTER_MS, emailAccountHealth, emailHealthSummary } from '../web/src/lib/email-health.ts';

const now = Date.parse('2026-10-24T00:00:00Z');
const account = { enabled: true, status: 'verified', imapHost: 'imap.example.test', imapUser: 'sales@example.test', hasImapPass: true, lastSyncAt: new Date(now - 60_000).toISOString(), lastError: null };

test('enabled is separate from verified sending and configured receiving', () => {
  assert.equal(emailAccountHealth({ ...account, status: 'pending' }, now).sending, 'unverified');
  assert.equal(emailAccountHealth({ ...account, status: 'error' }, now).sending, 'error');
  assert.equal(emailAccountHealth({ ...account, enabled: false }, now).sending, 'paused');
  assert.equal(emailAccountHealth({ ...account, imapHost: '' }, now).receiving, 'not_configured');
  assert.equal(emailAccountHealth({ ...account, hasImapPass: false }, now).receiving, 'not_configured');
  assert.equal(emailAccountHealth({ ...account, imapUser: ' ' }, now).receiving, 'not_configured');
});

test('old, failed, never-synced and future timestamps cannot appear current', () => {
  assert.equal(emailAccountHealth(account, now).receiving, 'current');
  assert.equal(emailAccountHealth({ ...account, lastSyncAt: new Date(now - EMAIL_SYNC_STALE_AFTER_MS).toISOString() }, now).receiving, 'stale');
  assert.equal(emailAccountHealth({ ...account, lastSyncAt: null }, now).receiving, 'never_synced');
  assert.equal(emailAccountHealth({ ...account, lastSyncAt: 'invalid' }, now).receiving, 'invalid_timestamp');
  assert.equal(emailAccountHealth({ ...account, lastSyncAt: new Date(now + 10 * 60_000).toISOString() }, now).receiving, 'invalid_timestamp');
  assert.equal(emailAccountHealth({ ...account, lastError: 'Authentication failed' }, now).receiving, 'error');
  assert.equal(emailAccountHealth({ ...account, enabled: false, lastError: 'Old error' }, now).receiving, 'paused');
});

test('aggregate reports all mailbox states instead of hiding stale accounts behind one recent sync', () => {
  const old = new Date(now - 30 * 60_000).toISOString();
  const summary = emailHealthSummary([
    account,
    { ...account, lastSyncAt: old },
    { ...account, lastSyncAt: null },
    { ...account, status: 'pending', imapHost: '' },
    { ...account, enabled: false, lastSyncAt: new Date(now).toISOString() },
  ], now);
  assert.deepEqual(summary, { total: 5, enabled: 4, sendingVerified: 3, receivingConfigured: 4, receivingEnabled: 3, receivingCurrent: 1, receivingDirect: 0, receivingStale: 1, receivingUnconfirmed: 1, lastSyncAt: account.lastSyncAt });
  assert.equal(emailHealthSummary([], now).lastSyncAt, null);
  assert.equal(emailHealthSummary([{ ...account, lastSyncAt: old }], now).receivingCurrent, 0);
});


test('Cloudflare configuration is independent of IMAP timestamps and does not claim live delivery health', () => {
  const direct = { ...account, receivingProvider: 'cloudflare', receivingReady: true,
    imapHost: '', lastError: 'Old IMAP error', lastSyncAt: 'invalid' };
  assert.equal(emailAccountHealth(direct, now).receiving, 'direct');
  assert.equal(emailAccountHealth(direct, now).lastSyncAt, null);
  assert.equal(emailAccountHealth({ ...direct, receivingReady: false }, now).receiving, 'error');
  assert.equal(emailAccountHealth({ ...direct, enabled: false }, now).receiving, 'paused');
  const summary = emailHealthSummary([direct], now);
  assert.equal(summary.receivingDirect, 1);
  assert.equal(summary.receivingCurrent, 0);
  assert.equal(summary.lastSyncAt, null);
});

test('sender review uses absolute counts for domain rates, includes idle senders and checks exact alert boundaries', async () => {
  const { byDomain, alertsFor, rate } = await import('../web/src/lib/sender-outcomes.ts');
  const counts = { accepted: 1000, delivered: 900, bounced: 20, complaints: 3, unsubscribed: 5 };
  const idle = { accepted: 0, delivered: 0, bounced: 0, complaints: 0, unsubscribed: 0 };
  assert.deepEqual(alertsFor(idle), []);
  assert.deepEqual(alertsFor(counts), ['Complaints at or above 0.3%']);
  assert.deepEqual(alertsFor({ ...counts, bounced: 21, complaints: 2 }), ['Bounces above 2%']);
  assert.equal(rate(0, 0), '—');
  assert.equal(rate(1, 50000), '<0.01%');
  const groups = byDomain([{ domain: 'a.test', ...counts }, { domain: 'b.test', ...idle },
    { domain: 'a.test', ...idle, accepted: 100, delivered: 72, bounced: 10 }]);
  assert.deepEqual(groups[0], { name: 'a.test', id: 'a.test', accepted: 1100, delivered: 972, bounced: 30, complaints: 3, unsubscribed: 5 });
  assert.deepEqual(groups[1], { name: 'b.test', id: 'b.test', ...idle });
  assert.deepEqual(alertsFor(groups[0]), ['Bounces above 2%']);
});
