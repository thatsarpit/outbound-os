import test from 'node:test';
import assert from 'node:assert/strict';

// The worker imports the shared Prisma adapter. Replace it before the first
// dynamic import, with no provider credentials or actual sender records.
let enabled;
const db = {
  systemConfig: {
    findUnique: async ({ where }) => where.key === 'workspace.enabled_channels_v1' && enabled
      ? { value: JSON.stringify(enabled) } : null,
  },
};
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'file:channel-dispatch-fixture.db';
globalThis.prisma = db;
const { default: cloud } = await import('../src/services/whatsappCloudApi.js');
const { default: email } = await import('../src/services/emailService.js');
const { default: imessage } = await import('../src/services/imessage.js');
const { default: telegram } = await import('../src/services/telegram.js');
const { default: followup } = await import('../src/services/followup.js');
const { CampaignEngine } = await import('../src/services/campaignEngine.js');
const { isChannelEnabled } = await import('../src/services/workspaceChannels.js');
const phone = '15555550100';

test('disabled WhatsApp blocks messages, reactions and media preparation while preserving authentication', async t => {
  enabled = ['email'];
  const transport = t.mock.method(cloud, 'getTransport', async () => ({ account: { enabled: false } }));
  const upload = t.mock.fn();
  const results = [
    await cloud.sendTextMessage(phone, 'test'),
    await cloud.sendReaction(phone, 'fixture-id', '👍', 1),
    await cloud.sendTemplate(phone, 'test'),
    await cloud.sendMediaById(phone, upload),
  ];
  for (const result of results) assert.equal(result.reason, 'channel_disabled');
  await followup.processQueue();
  assert.equal(transport.mock.callCount(), 0);
  assert.equal(upload.mock.callCount(), 0);
  const otp = await cloud.sendAuthenticationTemplate(phone, 'auth', 'en', []);
  assert.equal(otp.reason, 'account_not_ready');
  assert.equal(transport.mock.callCount(), 1);
});

test('disabled iMessage and Telegram do not claim queued messages or invoke providers', async () => {
  enabled = ['email'];
  assert.equal((await imessage.sendMessage(phone, 'test')).reason, 'channel_disabled');
  await imessage.processQueue();
  await assert.rejects(telegram.sendMessage({}), { statusCode: 409, reason: 'channel_disabled' });
  await assert.rejects(telegram.react({}), { statusCode: 409, reason: 'channel_disabled' });
  assert.deepEqual(await telegram.sendMessage({ automated: true }), { paused: true });
});

test('disabled email blocks direct, automated, scheduled and marketing submissions before credentials', async () => {
  enabled = ['whatsapp'];
  await assert.rejects(email.sendEmail({}), { statusCode: 409 });
  await assert.rejects(email.sendEmail({ automated: true }), { statusCode: 409 });
  await assert.rejects(email.queueEmail({}), { statusCode: 409 });
  await assert.rejects(email.brevoRequestForAccount(7, '/emailCampaigns/7/sendNow', { method: 'POST' }), { statusCode: 409 });
  await email.processEmailQueue();
});

test('campaign start, launch claim and active dispatch reject disabled channels, including mixed campaigns', async () => {
  enabled = ['email'];
  for (const channel of ['whatsapp', 'both', 'imessage']) {
    const fixture = { ...db, campaign: { findUnique: async () => ({ channel, status: 'draft', waTemplateConfig: '{}' }) } };
    const engine = new CampaignEngine({ db: fixture });
    await assert.rejects(engine.startCampaign(1), { reason: 'channel_disabled', statusCode: 409 });
    await assert.rejects(engine._claimCampaign(fixture, 1), { reason: 'channel_disabled', statusCode: 409 });
  }
  const engine = new CampaignEngine({ db });
  assert.deepEqual(await engine._dispatchContext({}, 1, 'whatsapp'), { halt: true, reason: 'channel_disabled' });
});

test('workspaces without saved preferences keep existing channel permissions', async () => {
  enabled = null;
  for (const channel of ['email', 'whatsapp', 'telegram', 'imessage']) assert.equal(await isChannelEnabled(channel), true);
  assert.equal(await isChannelEnabled('sms'), false);
});

test('disabled first-contact channels do not claim a lead or create dormant messages', async () => {
  const { default: fresh } = await import('../src/services/freshLeadOutreach.js');
  enabled = ['email'];
  assert.deepEqual(await fresh.queue({ id: 1 }, { channels: ['whatsapp', 'imessage', 'telegram'] }), {
    skipped: true, reason: 'channel_disabled',
  });
  enabled = ['telegram'];
  assert.equal((await followup._queueInitialEmailOutreach({ id: 1 })).reason, 'channel_disabled');
  await followup._scheduleNextFollowup({ id: 1 }, 1);
});

test('disabled steps reject sequence launches and defer existing enrollments without provider access', async () => {
  const { SequenceDelivery } = await import('../src/services/sequenceDelivery.js');
  enabled = ['email'];
  const updates = [];
  const fixture = {
    ...db,
    sequenceDraft: {
      findUnique: async () => ({ version: 1, steps: JSON.stringify([{ channel: 'email' }, { channel: 'whatsapp' }]) }),
    },
    sequenceEnrollment: {
      updateMany: async ({ data }) => { updates.push(data); return { count: 1 }; },
    },
    activityLog: { create: async () => {} },
    $transaction: callback => callback(fixture),
  };
  const service = new SequenceDelivery({ db: fixture });
  const original = process.env;
  try {
    process.env = { ...original, OUTBOUNDOS_REVENUE_TOOLS: 'true', OUTBOUNDOS_WORKSPACE_ID: 'test-workspace' };
    await assert.rejects(service.review(1, { id: 2 }, { version: 1, leadIds: [1] }), /sequence channel is disabled/);
    await service.attempt({ id: 1, draftId: 1, draftVersion: 1, version: 1, stepIndex: 0 });
    assert.equal(updates[1].status, 'scheduled');
    assert.match(updates[1].reason, /sequence channel is disabled/);
  } finally {
    process.env = original;
  }
});

test('disabled email blocks marketing previews and launches, leaving system mail available', async t => {
  enabled = ['whatsapp'];
  const { default: scheduler } = await import('../src/services/dailyEmailScheduler.js');
  const { default: marketing } = await import('../src/services/brevoMarketingCampaigns.js');
  assert.equal((await scheduler.run({ dryRun: true })).reason, 'channel_disabled');
  assert.equal((await scheduler.run({ trigger: 'manual', expectedPreviewHash: 'test' })).reason, 'channel_disabled');
  assert.equal((await marketing.dispatchDailyBatch()).reason, 'channel_disabled');
  const system = t.mock.method(email, '_resolveSystemSenderAccount', async () => null);
  await assert.rejects(email.sendSystemEmail({ to: 'test@example.test', subject: 'Fixture' }), /No email account available for system delivery/);
  assert.equal(system.mock.callCount(), 1);
});
