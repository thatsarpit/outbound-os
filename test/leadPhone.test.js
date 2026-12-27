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
