import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getWorkspaceChannels, isChannelEnabled, saveWorkspaceChannels, validateChannels } from '../src/services/workspaceChannels.js';

function fixture(value) {
  const count = async () => 0;
  return {
    systemConfig: {
      findUnique: async () => value === undefined ? null : { value },
      upsert: async ({ update }) => { value = update.value; },
    },
    emailAccount: { count: async () => 1 },
    whatsAppAccount: { findMany: async () => [{
      provider: 'ycloud', ycloudApiKey: 'test-only', ycloudPhoneNumber: '+12025550123', ycloudWabaId: 'test',
    }] },
    telegramAccount: { count }, iMessageAccount: { count },
  };
}

test('email-only routing is isolated and does not expose provider credentials or claim SMS is connected', async () => {
  const agency = fixture(), existing = fixture();
  assert.deepEqual(await saveWorkspaceChannels(['email','sms'], agency), {
    enabled: ['email','sms'], connected: ['email'], configured: true,
  });
  assert.equal(await isChannelEnabled('whatsapp', agency), false);
  assert.deepEqual(await getWorkspaceChannels(existing), {
    enabled: ['whatsapp','email'], connected: ['whatsapp','email'], configured: false,
  });
  assert.equal(await isChannelEnabled('whatsapp', existing), true);
  await saveWorkspaceChannels(['email','whatsapp'], agency);
  assert.deepEqual((await getWorkspaceChannels(agency)).connected, ['email','whatsapp']);
});

test('invalid and unreadable choices never silently re-enable a channel', async () => {
  for (const invalid of [[], null, 'email', ['email','email'], ['email','other']]) {
    assert.throws(() => validateChannels(invalid), { statusCode: 400 });
  }
  await assert.rejects(isChannelEnabled('whatsapp', fixture('broken')), /could not be read/);
});

test('preview and creation choose the same available channel and never repurpose a sender ID', async () => {
  const { campaignChannel } = await import('../src/services/campaignInput.js');
  const db = fixture();
  assert.equal(await campaignChannel(db, {}), 'whatsapp');
  await saveWorkspaceChannels(['sms', 'email', 'whatsapp'], db);
  assert.equal(await campaignChannel(db, {}), 'email');
  await saveWorkspaceChannels(['email','sms'], db);
  await assert.rejects(campaignChannel(db, { channel: 'both' }), { statusCode: 409 });
  await assert.rejects(campaignChannel(db, { channel: 'whatsapp' }), { statusCode: 409 });
  await assert.rejects(campaignChannel(db, { senderAccountId: 1 }), /specifying a sender/);
  db.emailAccount.count = async () => 0;
  await assert.rejects(campaignChannel(db, {}), /Connect a sender/);
});
