import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadPhoneHref } from '../shared/leadPhone.js';

test('lead dial links preserve saved prefixes and only dial usable phone numbers', () => {
  assert.equal(leadPhoneHref(' +44 (7700) 900-123 '), 'tel:+447700900123');
  assert.equal(leadPhoneHref('09123456789'), 'tel:09123456789');
  assert.equal(leadPhoneHref('919876500001'), 'tel:919876500001');
  for (const value of [
    undefined, null, '', 'no-phone:email-1234567890', 'UK.abc1234567',
    '123456', '1234567890123456', '0000000000', '++15555550101',
    '+15555550101;ext=9', '+15555550101 dial 9', 'tel:+15555550101',
  ]) assert.equal(leadPhoneHref(value), null, String(value));
});

test('page quality counts overlapping issues once per lead without mutating rows or guessing consent', async () => {
  const { reviewLeadPage } = await import('../web/src/lib/lead-quality.ts');
  const missing = Object.freeze({ mobile: 'no-phone:wa:12345678', waUserId: 'fixture', email: ' ', company: null });
  const incomplete = Object.freeze({ mobile: '000000000', email: 'owner@example.test', company: 'Studio' });
  const complete = Object.freeze({ mobile: '+1 (555) 010-1234', email: 'other@example.test', company: 'Desk', emailOptOut: true });
  const page = Object.freeze([missing, incomplete, complete]);
  assert.deepEqual(reviewLeadPage(page), {
    counts: { email: 1, phone: 2, company: 1 },
    rows: [{ lead: missing, issues: ['email', 'phone', 'company'] }, { lead: incomplete, issues: ['phone'] }],
  });
  for (const nextPage of [[complete], []]) {
    assert.deepEqual(reviewLeadPage(nextPage), { counts: { email: 0, phone: 0, company: 0 }, rows: [] });
  }
});

test('research preview handles legacy SQLite and skips existing records without reporting contact values', async () => {
  const { previewResearch } = await import('../scripts/preview-lead-research.mjs');
  const { DatabaseSync } = await import('node:sqlite');
  const { mkdtempSync, rmSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'research-snapshot-'));
  const path = join(dir, 'fixture.db');
  try {
    const db = new DatabaseSync(path);
    db.exec("CREATE TABLE Lead(id INTEGER PRIMARY KEY, product TEXT); INSERT INTO Lead VALUES (1,'Boxes | Website: https://example.test; Role: Buyer; Role: Owner'), (2, NULL), (3, 'Office supplies')");
    db.close();
    const before = readFileSync(path);
    assert.deepEqual(previewResearch(path), {
      scanned: 3, blank: 1, alreadyRecorded: 0, noLabels: 1,
      candidates: [{ id: 1, fields: ['website', 'decisionMakerRole'], duplicate: true, otherText: true }],
    });
    assert.deepEqual(readFileSync(path), before);
    const upgraded = new DatabaseSync(path);
    upgraded.exec('CREATE TABLE LeadResearch(leadId INTEGER PRIMARY KEY); INSERT INTO LeadResearch VALUES(1)');
    upgraded.close();
    assert.equal(previewResearch(path).alreadyRecorded, 1);
    assert.equal(previewResearch(path).candidates.length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('data quality only requires contact details for channels in use', async () => {
  const { reviewLeadPage } = await import('../web/src/lib/lead-quality.ts');
  const agency = [{ company: 'Studio', mobile: 'no-phone:connector:example', email: 'client@example.test' }];
  assert.equal(reviewLeadPage(agency, { phone: false, email: true }).rows.length, 0);
  assert.deepEqual(reviewLeadPage(agency).rows[0].issues, ['phone']);
  const phoneOnly = [{ company: 'Studio', mobile: '+12025550123', email: '' }];
  assert.equal(reviewLeadPage(phoneOnly, { phone: true, email: false }).rows.length, 0);
});
