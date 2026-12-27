import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignInput } from '../src/services/campaignInput.js';

const base = { name: 'Owned fixture', messageTemplate: 'Hello', channel: 'both', emailSubject: 'Enquiry' };
const db = {
  emailAccount: { findUnique: async ({ where }) => ({ id: where.id, enabled: true, status: 'verified' }) },
  whatsAppAccount: { findUnique: async ({ where }) => ({ id: where.id, enabled: true, cloudApiPhoneId: 'fixture-phone-id', cloudApiToken: 'fixture-token' }) },
};
test('mixed campaigns keep email and WhatsApp senders in different ID spaces', async () => {
  const value = await campaignInput({ ...base, senderAccountId: 7, whatsappSenderAccountId: 2, waCampaignName: ' enquiry ' }, { db });
  assert.equal(value.emailSenderAccountId, 7);
  assert.equal(value.whatsappSenderAccountId, 2);
  assert.equal(value.waCampaignName, 'enquiry');
});
test('changing channel cannot reinterpret a legacy WhatsApp ID as an email ID', async () => {
  const value = await campaignInput({ channel: 'email', emailSubject: 'New enquiry' }, { db, existing: { ...base, channel: 'whatsapp', senderAccountId: 4 } });
  assert.equal(value.senderAccountId, null);
  assert.equal(value.emailSenderAccountId, null);
});
test('invalid input and unavailable sender fail before a campaign can be saved', async () => {
  for (const patch of [{ name: ' ' }, { targetFilter: '[]' }, { targetFilter: { poolId: 1 } }, { emailSenderAccountId: '2' }, { channel: 'other' }]) {
    await assert.rejects(campaignInput({ ...base, ...patch }, { db }), error => error.statusCode === 400);
  }
  await assert.rejects(campaignInput({ ...base, emailSenderAccountId: 1 }, { db: { emailAccount: { findUnique: async () => ({ enabled: false }) } } }), /verified email sender/);
});
test('clearing a typed sender does not restore the legacy sender', async () => {
  const email = await campaignInput({ emailSenderAccountId: null }, { db, existing: { ...base, senderAccountId: 7, emailSenderAccountId: 7 } });
  assert.equal(email.senderAccountId, null);
  assert.equal(email.emailSenderAccountId, null);
  const whatsapp = await campaignInput({ whatsappSenderAccountId: null }, { db, existing: { ...base, channel: 'whatsapp', senderAccountId: 4, whatsappSenderAccountId: 4 } });
  assert.equal(whatsapp.senderAccountId, null);
  assert.equal(whatsapp.whatsappSenderAccountId, null);
});


test('campaign caps reject unsupported filters and invalid limits before saving', async () => {
  for (const filter of [{ limit: 0 }, { limit: -1 }, { limit: 1.5 }, { limit: '500' }, { limit: 10001 }, { limti: 500 }, { country: {} }, { status: [] }, { status: ['new', 'bogus'] }, { tags: [1] }, { minScore: 20, maxScore: 10 }]) {
    await assert.rejects(campaignInput({ ...base, targetFilter: filter }, { db }), error => error.statusCode === 400);
  }
  assert.equal(JSON.parse((await campaignInput({ ...base, targetFilter: { limit: 500 } }, { db })).targetFilter).limit, 500);
});

test('WhatsApp review searches eligible fields locally and keeps preview on the filtered page', async () => {
  const { recipientReviewPage } = await import('../web/src/lib/recipient-review.ts');
  const rows = Object.freeze(Array.from({ length: 23 }, (_, i) => Object.freeze({
    id: i + 1, name: 'Lead ' + (i + 1), country: i ? 'Canada' : null,
    mobile: i ? null : '+1 (202) 555-0199', previewBody: 'Private text',
  })));
  const find = (search, page = 0, id) => recipientReviewPage(rows, search, page, id);
  assert.equal(find(' cANada ').count, 22);
  assert.equal(find('canada', 1, 2).recipient.id, 22);
  assert.equal(find('canada', 1, 23).recipient.id, 23);
  assert.equal(find(' LEAD 22 ', 1).page, 0);
  assert.equal(find(' LEAD 22 ', 1).recipient.id, 22);
  assert.equal(find('#2').count, 1);
  assert.equal(find('#2').recipient.id, 2);
  assert.equal(find('202 555-0199').recipient.id, 1);
  assert.equal(find('Private text').recipient, undefined);
  assert.equal(find('   ').count, 23);
  assert.equal(find('', 0, 22).recipient, rows[0]);
});
