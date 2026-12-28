import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveEmailSenderIdentity } from '../src/services/emailSenderIdentity.js';
import { composeInitialEmail, composeFollowupEmail } from '../src/services/messageComposer.js';

const workspace = { BUSINESS_NAME: 'North & West' };
const sender = { senderName: '  Jamie  ', signature: '', whatsappAccountId: null };
const brands = {
  3: { personaName: 'Taylor', companyName: 'Fixture Supply' },
  4: { personaName: 'Lee', companyName: 'Fixture Labs' },
};

function resolve({ account = sender, channels = ['email'], lead = {}, profile = workspace, automated = false, legacy = null } = {}) {
  const db = {
    emailAccount: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, { id: 7, tenantId: lead.tenantId ?? null, enabled: true, status: 'verified' });
        return account;
      },
    },
    whatsAppAccount: {
      findFirst: async ({ where }) => {
        assert.ok(legacy, 'no legacy account query expected');
        assert.equal(where.tenantId, lead.tenantId ?? null);
        return where.id ? legacy[where.id] : Object.values(legacy)[0];
      },
    },
  };
  return resolveEmailSenderIdentity({ db, emailAccountId: 7, lead, channels, workspace: profile, automated });
}

test('email-only workspace drafts without any phone account, even with old references', async () => {
  const profile = await resolve({ account: { ...sender, whatsappAccountId: 3 }, lead: { assignedAccount: 4 }, automated: true });
  const draft = composeInitialEmail({ name: '<Alex>', product: 'A&B' }, profile);
  assert.match(draft.body, /Jamie\nNorth & West/);
  assert.doesNotMatch(draft.body, /destination port/);
  assert.match(draft.htmlBody, /&lt;Alex&gt;/);
  assert.match(draft.htmlBody, /A&amp;B/);
  assert.match(draft.htmlBody, /North &amp; West/);
});

test('custom mailbox signature is appended by the transport only once', async () => {
  const profile = await resolve({
    account: { senderName: '', signature: '<p>Signed</p>' },
    profile: { ...workspace, EMAIL_SIGNATURE_NAME: 'Sam' },
  });
  const draft = composeFollowupEmail({}, 2, profile);
  assert.match(draft.body, /Sam\nNorth & West/);
  assert.match(draft.htmlBody, /Following up/);
  assert.doesNotMatch(draft.htmlBody, /Sam|Signed|Best regards/);
});

test('unconfigured legacy installations honor both existing assignments in priority order', async () => {
  const input = { channels: null, account: { ...sender, whatsappAccountId: 3 }, legacy: brands };
  const profile = await resolve({ ...input, lead: { assignedAccount: 4, tenantId: 9 } });
  assert.equal(profile._sourceAccountId, 4);
  assert.match(composeInitialEmail({}, profile).body, /Lee\nFixture Labs/);
  assert.equal((await resolve(input))._sourceAccountId, 3);
  assert.equal(await resolve({ ...input, lead: { assignedAccount: 66 } }), null);
  assert.equal(await resolve({ ...input, legacy: { 3: { companyName: 'No sender' } } }), null);
});

test('unconfigured multi-brand automation stays paused for unmapped senders', async () => {
  assert.equal(await resolve({ channels: null, automated: true, legacy: brands }), null);
  assert.equal((await resolve({ channels: null, automated: true, legacy: {} })).personaName, 'Jamie');
});

test('disabled email, missing or out-of-scope senders and incomplete identities fail closed', async () => {
  assert.equal(await resolve({ channels: ['whatsapp'] }), null);
  assert.equal(await resolve({ account: null }), null);
  assert.equal(await resolve({ lead: { tenantId: 9 } }), null);
  assert.equal(await resolve({ account: { name: 'Internal label', senderName: '  ' } }), null);
  assert.equal(await resolve({ profile: { BUSINESS_NAME: ' ' } }), null);
  assert.throws(() => composeInitialEmail({}, { companyName: 'Other' }), /sender name and company/);
});
