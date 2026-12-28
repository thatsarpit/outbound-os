import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  campaignChannels, groupChannelHistory, pickReply, replyChannels, usableConnections,
} from '../web/src/lib/outreach-channels.ts';

const health = {
  email: { status: 'limited', verified: 1, inbound: 0 },
  whatsapp: { status: 'ready', campaignReady: 1, projectReady: 1 },
  imessage: { status: 'offline' },
  telegram: { status: 'ready' },
};

test('Email + SMS workspace with verified sending and incomplete receiving defaults to email only', () => {
  const connected = usableConnections(['email', 'sms'], health);
  assert.deepEqual(campaignChannels(connected, health), ['email']);
  const options = replyChannels(connected, { email: 'a@example.org', mobile: '+15555550111' });
  assert.deepEqual(options, ['email']);
  assert.equal(pickReply(options, 'whatsapp'), 'email');
});

test('Loading and disconnected channels never produce a campaign or reply destination', () => {
  assert.deepEqual(usableConnections(['email', 'whatsapp']), []);
  const connected = usableConnections(['imessage', 'email'], {
    ...health, email: { status: 'offline', verified: 0 },
  });
  assert.deepEqual(campaignChannels(connected, health), []);
  assert.equal(pickReply(replyChannels(connected, { email: 'a@example.org' })), null);
});

test('Pharma-like workspace preserves WhatsApp priority and combined campaigns', () => {
  const connected = usableConnections(['whatsapp', 'email', 'telegram'], health);
  assert.deepEqual(campaignChannels(connected, health), ['whatsapp', 'email', 'both']);
  const replies = replyChannels(connected, { mobile: '+15555550111', email: 'a@example.org' });
  assert.equal(pickReply(replies), 'whatsapp');
  assert.equal(pickReply(replies, 'email'), 'email');
  assert.deepEqual(replyChannels(connected, { telegramPeer: '@testing' }), ['telegram']);
});

test('WhatsApp session credentials alone allow replies but cannot enable template campaigns', () => {
  const session = { ...health, whatsapp: { status: 'offline', campaignReady: 0, projectReady: 1 } };
  const connected = usableConnections(['whatsapp', 'email'], session);
  assert.deepEqual(campaignChannels(connected, session), ['email']);
  assert.deepEqual(replyChannels(connected, { waUserId: 'known-user' }), ['whatsapp']);
});

test('A placeholder phone never enables a mobile reply', () => {
  const lead = { email: 'a@example.org', mobile: 'no-phone:connector:uuid' };
  const options = replyChannels(['imessage', 'whatsapp', 'email'], lead);
  assert.deepEqual(options, ['email']);
  assert.equal(pickReply(options, 'whatsapp'), 'email');
});

test('Overview preserves historical volume when a workspace disables a channel', () => {
  const day = { email: 5, whatsapp: 3, telegram: 1, imessage: 0, other: 2, count: 11 };
  assert.deepEqual(groupChannelHistory(day, ['email']), {
    email: 5, whatsapp: 0, telegram: 0, imessage: 0, other: 6, count: 11,
  });
  assert.equal(day.whatsapp, 3);
});

test('Sequence defaults, added steps and launch checks share the available campaign channels', async () => {
  const { blankPlan, sequenceAvailable, sequenceChannels } = await import('../web/src/lib/sequences.ts');
  const emailOnly = sequenceChannels(['imessage', 'email', 'both']);
  assert.deepEqual(emailOnly, ['email']);
  const plan = blankPlan(emailOnly[0]);
  assert.equal(sequenceAvailable(plan, emailOnly), true);
  assert.equal(sequenceAvailable(plan, []), false);
  assert.equal(sequenceAvailable({ name: '', steps: [] }, emailOnly), false);
  const pharma = sequenceChannels(['whatsapp', 'email', 'both']);
  plan.steps.push(blankPlan(pharma[0]).steps[0]);
  assert.equal(plan.steps[1].channel, 'whatsapp');
  assert.equal(sequenceAvailable(plan, emailOnly), false);
  assert.equal(sequenceAvailable(plan, pharma), true);
  assert.equal(plan.steps[1].channel, 'whatsapp', 'A disabled step must not silently change channel');
});

test('Mobile private sales cannot add disabled channels, including via stale links or history', async () => {
  const { mobileChannels, mobileReplyChannel } = await import('../web/src/components/mobile/channel-options.ts');
  const connected = mobileChannels(['telegram', 'email', 'imessage'], true);
  assert.deepEqual(connected, ['email']);
  const lead = { mobile: 'no-phone:connector:uuid', email: 'a@example.org' };
  const history = [{ channel: 'whatsapp' }, { channel: 'webchat' }];
  assert.equal(mobileReplyChannel(replyChannels(connected, lead), 'whatsapp', history), 'email');
  assert.equal(mobileReplyChannel([], 'whatsapp', history), null);
  assert.equal(mobileReplyChannel(['email', 'whatsapp'], null, history), 'whatsapp');
  assert.equal(mobileReplyChannel(['email', 'whatsapp'], 'email', history), 'email');
});

test('email preview exposes only configured postal details and the actual unsubscribe method', async () => {
  const { outreachFooterPreview } = await import('../web/src/lib/outreach-footer.ts');
  const config = {
    automatic: true, postal: ' 1 Example Street ', oneClick: true, manualLink: true,
    recipientLink: 'https://example.test/private-link',
  };
  assert.deepEqual(outreachFooterPreview(config), { mode: 'one-click', postal: '1 Example Street' });
  assert.deepEqual(outreachFooterPreview({ ...config, manualLink: false }), { mode: 'one-click', postal: '1 Example Street' });
  assert.deepEqual(outreachFooterPreview({ ...config, oneClick: false }), { mode: 'link', postal: '1 Example Street' });
  for (const patch of [{ automatic: false }, { postal: null }, { postal: ' ' }, { oneClick: false, manualLink: false }]) {
    assert.deepEqual(outreachFooterPreview({ ...config, ...patch }), { mode: 'manual' });
  }
  for (const invalid of [undefined, {}, { ...config, oneClick: 'yes' }, { ...config, postal: {} }]) {
    assert.equal(outreachFooterPreview(invalid), null);
  }
});
