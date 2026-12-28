import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignInput } from '../src/services/campaignInput.js';
import { nextDue, planSequence } from '../src/services/sequencePlan.js';

test('sequence drafts validate each step and keep new plans independent', async () => {
  const { blankPlan, planIssues } = await import('../web/src/lib/sequences.ts');
  const draft = blankPlan();
  assert.equal(planIssues(draft).length, 3);
  draft.name = 'After the quote';
  const email = draft.steps[0];
  Object.assign(email, { subject: 'For {{company}}', body: 'Hi {{ firstName }}' });
  const wa = { ...email, channel: 'whatsapp', subject: '', templateName: 'after_quote', delayHours: 2160 };
  draft.steps.push(wa);
  assert.deepEqual(planIssues(draft), []);
  assert.equal(blankPlan().steps[0].subject, '');
  assert.ok(planIssues({ ...draft, steps: Array(13).fill(email) }).length);
  for (const change of [{ delayHours: 1.2 }, { delayHours: 2161 }, { body: '{{unknown}}' },
    { templateName: 'After quote' }, { language: 'en-us' }]) {
    assert.match(planIssues({ ...draft, steps: [email, { ...wa, ...change }] })[0], /^Step 2/);
  }
});

test('sequence previews add delays, render both subjects and flag unresolved fields once', async () => {
  const { previewSequence, formatPreviewDelay } = await import('../web/src/lib/sequence-preview.ts');
  const email = { channel: 'email', delayHours: 3, subject: '{{ company }}', subjectB: 'Hi {{firstName}}',
    body: '{{product}} and {{product}} in {{country}}' };
  const wa = { ...email, channel: 'whatsapp', delayHours: 48, body: '{{name}} {{constructor}}' };
  const sample = { name: 'Maya Singh', company: '$&', firstName: 'Maya', country: 'India', product: '  ' };
  const preview = previewSequence([email, wa], sample);
  assert.deepEqual(preview[0], { offsetHours: 3, subject: '$&', subjectB: 'Hi Maya',
    body: '{{product}} and {{product}} in India', missing: ['product'] });
  assert.deepEqual(preview[1], { offsetHours: 51, subject: '', subjectB: '',
    body: 'Maya Singh {{constructor}}', missing: ['constructor'] });
  assert.equal(formatPreviewDelay(preview[1].offsetHours), '2d 3h');
  assert.equal(formatPreviewDelay(0), '0h');
});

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

const sequenceLead = {
  status: 'new', name: 'Maya Singh', company: '$& Studio', country: 'India', product: 'Sample',
  email: 'maya@example.test', emailMarketingConsent: true, mobile: 'no-phone:fixture',
  waUserId: 'IN.DEMO42', tags: 'whatsapp_opt_in_attested', hasInbound: false,
};
const sequenceEmail = {
  channel: 'email', delayHours: 0, subject: 'Hello {{ firstName }}', subjectB: 'For {{company}}',
  body: '{{name}} in {{country}}', templateName: '', language: 'en',
};
const sequenceWa = {
  channel: 'whatsapp', delayHours: 9, subject: '', subjectB: '',
  body: 'About {{product}}', templateName: 'sample_quote', language: 'en_US',
};
const sequenceStart = new Date('2026-10-23T02:00:00.000Z');

test('sequence reviews render literal values and compound delays from adjusted due times', () => {
  const plan = planSequence([sequenceEmail, sequenceWa], sequenceLead, sequenceStart);
  assert.deepEqual(plan, { reasons: [], steps: [
    { channel: 'email', subject: 'Hello Maya', subjectB: 'For $& Studio', body: 'Maya Singh in India',
      templateName: '', language: '', dueAt: '2026-10-23T04:00:00.000Z' },
    { channel: 'whatsapp', subject: '', subjectB: '', body: 'About Sample',
      templateName: 'sample_quote', language: 'en_US', dueAt: '2026-10-24T04:00:00.000Z' },
  ] });
  assert.equal(sequenceStart.toISOString(), '2026-10-23T02:00:00.000Z');
});

test('sequence due times use fixed country offsets, including fractional hours and UTC fallback', () => {
  const time = (iso, country) => nextDue(new Date(iso), 0, country).toISOString();
  assert.equal(time('2026-10-23T04:00Z', 'IN'), '2026-10-23T04:00:00.000Z');
  assert.equal(time('2026-10-23T12:29Z', 'India'), '2026-10-23T12:29:00.000Z');
  assert.equal(time('2026-10-23T12:30Z', 'India'), '2026-10-24T04:00:00.000Z');
  assert.equal(time('2026-10-23T03:00Z', 'Nepal'), '2026-10-23T03:45:00.000Z');
  assert.equal(time('2026-10-23T01:00Z', null), '2026-10-23T09:30:00.000Z');
  assert.throws(() => nextDue(sequenceStart, -1, 'India'), RangeError);
  assert.throws(() => nextDue(sequenceStart, 0.5, 'India'), RangeError);
});

test('sequence reviews enforce each destination and consent before offering any steps', () => {
  for (const change of [
    { email: null }, { email: 'maya@-example.test' }, { email: 'maya,other@example.test' }, { emailMarketingConsent: false },
    { emailMarketingConsent: 'true' }, { tags: null }, { isOnWhatsApp: false },
    { waUserId: null }, { mobile: '123456' }, { status: 'wa_undelivered' },
  ]) {
    const result = planSequence([sequenceEmail, sequenceWa], { ...sequenceLead, ...change }, sequenceStart);
    assert.ok(result.reasons.length, JSON.stringify(change));
    assert.deepEqual(result.steps, []);
  }
  assert.equal(planSequence([sequenceEmail], { ...sequenceLead, tags: null }, sequenceStart).steps.length, 1);
  assert.equal(planSequence([sequenceWa], { ...sequenceLead, emailMarketingConsent: false }, sequenceStart).steps.length, 1);
});

test('a reply, opt-out, bounce or stop state blocks the entire review', () => {
  for (const change of [
    { hasInbound: true }, { repliedAt: sequenceStart }, { emailOptOut: true },
    { tags: 'whatsapp_opt_in_attested, dnc' }, { tags: 'whatsapp_opt_in_attested, whatsapp_opted_out' },
    { imessageStatus: 'replied' }, { telegramStatus: 'replied' },
    ...['bounced', 'suppressed', 'unsubscribed', 'complained', 'replied'].map(emailStatus => ({ emailStatus })),
    ...['replied', 'engaged', 'paused', 'closed'].map(status => ({ status })),
  ]) {
    const result = planSequence([sequenceWa], { ...sequenceLead, ...change }, sequenceStart);
    assert.ok(result.reasons.length, JSON.stringify(change));
    assert.deepEqual(result.steps, []);
  }
});

test('sequence personalization blocks missing fields, malformed tokens and unsafe rendered subjects', () => {
  for (const company of ['  ', null, 'A\r\nBcc: demo@example.test', 'A\u2028B', 'x'.repeat(201), '{{name}}']) {
    const result = planSequence([sequenceEmail], { ...sequenceLead, company }, sequenceStart);
    assert.ok(result.reasons.length);
    assert.deepEqual(result.steps, []);
  }
  for (const body of ['{{constructor}}', '{{unknown}}', '{{name}', '{{{name}}}', '{{company}}'.repeat(500)]) {
    assert.ok(planSequence([{ ...sequenceEmail, body }], sequenceLead, sequenceStart).reasons.length);
  }
});
