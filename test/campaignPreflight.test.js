import test from 'node:test';
import assert from 'node:assert/strict';
import {
  campaignPreflight,
  contactIssue,
  emailPolicy,
  enforcePreflight,
} from '../src/services/campaignPreflight.js';

const sender = {
  id: 5,
  email: 'sales@Example.test',
  enabled: true,
  status: 'verified',
  sentToday: 0,
  lastResetAt: new Date(),
  dailyLimit: 20,
  hourlyLimit: 10,
};
const lead = {
  id: 9,
  status: 'new',
  email: 'buyer@example.test',
  emailMarketingConsent: true,
  emailMarketingConsentAt: new Date(),
  emailMarketingConsentSource: 'fixture',
  mobile: '12025550145',
  tags: 'whatsapp_opt_in_attested',
};
const postal = '12 Fixture Rd';
const link = 'https://example.test/unsubscribe';
const campaign = {
  id: 8,
  channel: 'email',
  emailSenderAccountId: sender.id,
  messageTemplate: postal + '\n' + link,
};

function configure(t) {
  const original = process.env;
  process.env = {
    ...original,
    OUTBOUNDOS_WORKSPACE_ID: 'sales',
    OUTBOUNDOS_REVENUE_TOOLS: 'true',
    OUTBOUNDOS_UNSUBSCRIBE_SECRET: '',
    OUTBOUNDOS_UNSUBSCRIBE_ORIGIN: '',
    OUTBOUNDOS_POSTAL_ADDRESS: postal,
    OUTBOUNDOS_UNSUBSCRIBE_URL: link,
    OUTBOUNDOS_VERIFIED_EMAIL_DOMAINS: 'other.test, EXAMPLE.TEST',
  };
  t.after(() => {
    process.env = original;
  });
}

test('preflight leaves primary and disabled workspaces untouched', async (t) => {
  configure(t);
  for (const [id, flag] of [
    ['primary', 'true'],
    ['', 'true'],
    ['sales', 'false'],
  ]) {
    process.env.OUTBOUNDOS_WORKSPACE_ID = id;
    process.env.OUTBOUNDOS_REVENUE_TOOLS = flag;
    assert.deepEqual(await campaignPreflight(null, campaign), { enabled: false, issues: [] });
    await enforcePreflight(null, campaign);
  }
});

test('email policy requires exact verified domains, valid HTTPS unsubscribe and a postal address', (t) => {
  configure(t);
  assert.deepEqual(emailPolicy(sender), { postal, link });
  for (const change of [{ status: 'pending' }, { enabled: false }, { email: 'sales@notexample.test' }]) {
    assert.ok(emailPolicy({ ...sender, ...change }).error);
  }
  assert.ok(emailPolicy(null).error);
  for (const value of ['', 'http://example.test/', 'https://example.test/a b']) {
    process.env.OUTBOUNDOS_UNSUBSCRIBE_URL = value;
    assert.ok(emailPolicy(sender).error);
  }
  process.env.OUTBOUNDOS_UNSUBSCRIBE_URL = link;
  process.env.OUTBOUNDOS_POSTAL_ADDRESS = '  ';
  assert.ok(emailPolicy(sender).error);
});

test('channel consent and suppression are independent of a usable destination', () => {
  for (const channel of ['email', 'whatsapp']) {
    assert.equal(contactIssue(lead, channel), null);
    for (const change of [
      { status: 'paused' },
      { status: 'closed' },
      { status: 'replied' },
      { repliedAt: new Date() },
      { convertedAt: new Date() },
      { emailOptOut: true },
      { emailStatus: 'bounced' },
      { tags: 'dnc' },
    ]) {
      assert.ok(contactIssue({ ...lead, ...change }, channel));
    }
  }
  for (const change of [
    { emailMarketingConsent: false },
    { emailMarketingConsentAt: null },
    { emailMarketingConsentSource: '  ' },
  ]) {
    assert.ok(contactIssue({ ...lead, ...change }, 'email'));
  }
  assert.ok(contactIssue({ ...lead, tags: null }, 'whatsapp'));
  assert.ok(contactIssue({ ...lead, mobile: 'no-phone:fixture' }, 'whatsapp'));
});

test('preflight checks both variants, duplicate destinations, verification, pause and hourly capacity before launch', async (t) => {
  configure(t);
  const db = {
    $queryRaw: async () => [],
    systemConfig: { findUnique: async () => null },
    campaignLead: { findMany: async () => [{ lead }] },
    emailAccount: { findUnique: async () => sender },
    message: { count: async () => 0, findMany: async () => [{ emailRecipient: lead.email,
      providerDeliveryStatus: 'delivered', providerDeliveryAt: new Date(confirmed) }] },
    emailDeliveryEvent: { findMany: async () => [] },
    emailVerification: { findMany: async () => [{ email: lead.email, status: 'ready', checkedAt: new Date(),
      expiresAt: new Date(Date.now()+3600000), result: JSON.stringify({ version: 2, email: lead.email, status: 'ready',
        mailboxVerified: true, canSend: true, evidenceAt: confirmed }) }] },
  };
  const confirmed = Date.now();
  const report = await campaignPreflight(db, campaign);
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.verification.counts, {ready:1});
  assert.deepEqual(await campaignPreflight(db, { ...campaign, messageTemplate: 'Hi', variantBTemplate: 'Hello' }),
    report);
  db.systemConfig.findUnique = async ({ where }) => (where.key === 'sending_paused' ? { value: 'true' } : null);
  db.campaignLead.findMany = async () => [{ lead }, { lead: { ...lead, id: 10, email: 'BUYER@example.test' } }];
  db.message.count = async () => 9;
  db.emailVerification.findMany = async () => [];
  const bad = { ...campaign, variantBTemplate: '   ' };
  const result = await campaignPreflight(db, bad);
  const codes = result.issues.map((issue) => issue.code);
  for (const code of ['paused', 'email_duplicate', 'email_capacity', 'email_content', 'verification'])
    assert.ok(codes.includes(code), code);
  await assert.rejects(enforcePreflight(db, bad), { statusCode: 409 });
});

test('a signed footer needs no static page and changes to its destination invalidate review', async t => {
  configure(t);
  const { campaignLaunchReview, requireCampaignLaunchReview } = await import('../src/services/campaignLaunchReview.js');
  const { randomUUID } = await import('node:crypto');
  const db = { campaignLead: { findMany: async () => [{ id: 1, lead }] } };
  process.env.OUTBOUNDOS_UNSUBSCRIBE_ORIGIN = 'https://outreach.example.test';
  process.env.OUTBOUNDOS_UNSUBSCRIBE_SECRET = randomUUID();
  delete process.env.OUTBOUNDOS_UNSUBSCRIBE_URL;
  assert.deepEqual(emailPolicy(sender), { postal, link: null, oneClickOrigin: 'https://outreach.example.test' });
  const before = await campaignLaunchReview(db, campaign);
  process.env.OUTBOUNDOS_UNSUBSCRIBE_ORIGIN = 'https://other.example.test';
  const after = await campaignLaunchReview(db, campaign);
  assert.notEqual(after.audienceHash, before.audienceHash);
  await assert.rejects(requireCampaignLaunchReview(db, campaign, before.token), { statusCode: 409 });
  delete process.env.OUTBOUNDOS_POSTAL_ADDRESS;
  assert.ok(emailPolicy(sender).error);
});
