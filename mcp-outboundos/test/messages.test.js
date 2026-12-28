import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { registerSystemTools } from '../src/tools/system.js';
import { registerMessageTools } from '../src/tools/messages.js';

const tools = new Map();
registerMessageTools({
  tool(name, description, schema, handler) {
    tools.set(name, { description, schema: z.object(schema), handler });
  },
});
registerSystemTools({
  tool(name, description, schema, handler) {
    tools.set(name, { description, schema: z.object(schema), handler });
  },
});
const invoke = (name, args) =>
  tools.get(name).handler(tools.get(name).schema.parse(args));
const payload = (result) => JSON.parse(result.content[0].text);

test('team reads accept the real API array, preserve legacy compatibility and omit disabled members', async (t) => {
  const enabled = { id: 1, name: 'Fixture member', enabled: true };
  const disabled = { id: 2, name: 'Disabled fixture member', enabled: false };
  for (const response of [[enabled, disabled], { users: [enabled, disabled] }]) {
    const mock = t.mock.method(globalThis, 'fetch', async url => new URL(url).pathname === '/api/workspace/members'
      ? Response.json({ error: 'Not found' }, { status: 404 }) : Response.json(response));
    assert.deepEqual(payload(await invoke('list_users', {})), [enabled]);
    mock.mock.restore();
  }
  t.mock.method(globalThis, 'fetch', async url => new URL(url).pathname === '/api/workspace/members'
    ? Response.json({ error: 'Not found' }, { status: 404 }) : Response.json({ unexpected: true }));
  const invalid = await invoke('list_users', {});
  assert.equal(invalid.isError, true);
  assert.match(invalid.content[0].text, /team response was incomplete/);
});

test('message history preserves failure, delivery and account facts without leaking unlisted backend fields', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json([
      {
        id: 1,
        channel: 'whatsapp',
        direction: 'outbound',
        content: 'Fixture attempt',
        status: 'failed',
        providerStatusReason: 're_engagement_required',
        waAccount: 7,
        waMessageId: 'wamid.FIXTURE',
        ackStatus: 0,
        billable: false,
        cloudApiToken: 'fixture-private-value',
      },
      {
        id: 2,
        direction: 'outbound',
        content: 'Uncertain fixture',
        status: 'unconfirmed',
        providerStatusReason: 'confirmation_unknown',
      },
    ]),
  );
  const result = payload(await invoke('list_messages', { lead_id: 12 }));
  assert.equal(result[0].providerStatusReason, 're_engagement_required');
  assert.equal(result[0].waAccount, 7);
  assert.equal(result[0].waMessageId, 'wamid.FIXTURE');
  assert.equal(result[0].ackStatus, 0);
  assert.equal(result[0].billable, false);
  assert.equal(result[1].status, 'unconfirmed');
  assert.equal(result[1].providerStatusReason, 'confirmation_unknown');
  assert.equal(result[1].waAccount, null);
  assert.ok(!JSON.stringify(result).includes('fixture-private-value'));
});

test('manual WhatsApp tools pass retry identities and distinguish acceptance from delivery', async (t) => {
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return Response.json({
      success: true,
      reason: 'provider_accepted',
      message: {
        id: 31,
        status: 'sent',
        providerStatusReason: 'provider_accepted',
      },
    });
  });
  const id = 'fixture-request-00001';
  const result = await invoke('send_whatsapp', {
    lead_id: 12,
    message: 'Fixture reply',
    client_message_id: id,
  });
  assert.deepEqual(bodies[0], {
    message: 'Fixture reply',
    clientMessageId: id,
  });
  assert.equal(payload(result).client_message_id, id);
  assert.equal(payload(result).status, 'sent');
  assert.equal(payload(result).providerStatusReason, 'provider_accepted');
  assert.notEqual(result.isError, true);
  assert.match(tools.get('send_whatsapp').description, /acceptance/);
  assert.throws(() =>
    tools.get('send_whatsapp').schema.parse({
      lead_id: 12,
      message: 'Fixture',
      client_message_id: 'short',
    }),
  );
});

test('an interrupted MCP send returns its request identity without automatic retries or raw backend details', async (t) => {
  let calls = 0;
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    throw new Error('Fixture connection interrupted');
  });
  const prepared = await invoke('send_whatsapp', {
    lead_id: 12,
    message: 'Fixture reply',
  });
  assert.equal(calls, 0, 'preparing an ID must not call the backend');
  assert.equal(prepared.isError, true);
  const first = payload(prepared);
  assert.match(first.client_message_id, /^[\w-]{16,100}$/);
  assert.equal(first.reason, 'request_id_required');
  const failed = await invoke('send_whatsapp', {
    lead_id: 12,
    message: 'Fixture reply',
    client_message_id: first.client_message_id,
  });
  assert.equal(calls, 1, 'no automatic second send');
  assert.equal(failed.isError, true);
  assert.equal(payload(failed).client_message_id, first.client_message_id);
  assert.equal(payload(failed).reason, 'confirmation_unknown');
  mock.mock.mockImplementation(async (_url, options) => {
    calls++;
    assert.equal(
      JSON.parse(options.body).clientMessageId,
      first.client_message_id,
    );
    return Response.json(
      {
        error: 'Reply window closed',
        reason: 're_engagement_required',
        code: 'window_closed',
        privateField: 'do-not-expose',
      },
      { status: 409 },
    );
  });
  const retry = await invoke('send_whatsapp', {
    lead_id: 12,
    message: 'Fixture reply',
    client_message_id: first.client_message_id,
  });
  assert.equal(calls, 2);
  assert.equal(retry.isError, true);
  assert.equal(payload(retry).reason, 're_engagement_required');
  assert.equal(payload(retry).httpStatus, 409);
  assert.equal(payload(retry).client_message_id, first.client_message_id);
  assert.ok(!JSON.stringify(retry).includes('do-not-expose'));
});

test('file sends preserve the request identity and flag failed or uncertain attempts', async (t) => {
  const id = 'fixture-file-request-01';
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), {
      mediaFileId: 4,
      caption: 'Fixture caption',
      clientMessageId: id,
    });
    return Response.json({
      success: false,
      messages: [
        {
          id: 32,
          mediaFilename: 'fixture.pdf',
          status: 'unconfirmed',
          providerStatusReason: 'confirmation_unknown',
        },
      ],
    });
  });
  const result = await invoke('send_whatsapp_file', {
    lead_id: 12,
    media_file_id: 4,
    caption: 'Fixture caption',
    client_message_id: id,
  });
  assert.equal(result.isError, true);
  assert.equal(payload(result).client_message_id, id);
  assert.equal(
    payload(result).messages[0].providerStatusReason,
    'confirmation_unknown',
  );
});

test('account diagnostics retain the current API name, connection state and provider', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json([
      {
        id: 7,
        name: 'Fixture sender',
        status: 'connected',
        provider: 'meta',
        enabled: true,
        isReady: true,
        dailyLimit: 50,
        messagesSentToday: 0,
        cloudApiToken: 'private-fixture',
      },
    ]),
  );
  const rows = payload(await invoke('whatsapp_accounts', {}));
  assert.equal(rows[0].label, 'Fixture sender');
  assert.equal(rows[0].status, 'connected');
  assert.equal(rows[0].provider, 'meta');
  assert.equal(rows[0].messagesSentToday, 0);
  assert.ok(!JSON.stringify(rows).includes('private-fixture'));
});

test('a rejected authenticated request is not described as an uncertain provider send', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'Not signed in.' }, { status: 401 }),
  );
  const result = await invoke('send_whatsapp', {
    lead_id: 12,
    message: 'Fixture reply',
    client_message_id: 'fixture-rejected-0001',
  });
  assert.equal(result.isError, true);
  assert.equal(payload(result).httpStatus, 401);
  assert.equal(payload(result).reason, 'request_rejected');
});

test('preparing a file request never contacts the backend or sends before the caller knows its ID', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    throw new Error('No request expected');
  });
  const prepared = await invoke('send_whatsapp_file', {
    lead_id: 12,
    media_file_id: 4,
  });
  assert.equal(calls, 0);
  assert.equal(payload(prepared).reason, 'request_id_required');
  assert.match(payload(prepared).client_message_id, /^[\w-]{16,100}$/);
});

test('email verification tools create a bounded background job and read paginated results without sending', async t => {
  const job = 'f954d7fb-b384-46b0-b767-9f944de14ec8';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url: new URL(url), method: opts.method, body: opts.body && JSON.parse(opts.body) });
    return Response.json({ id: job, status: 'queued', total: 2, mailboxVerified: false });
  });
  assert.equal(payload(await invoke('verify_email_addresses', { lead_ids: [1, 2] })).id, job);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url.pathname, '/api/email/verification/jobs');
  assert.deepEqual(calls[0].body, { leadIds: [1, 2] });
  await invoke('email_verification_status', { job_id: job, page: 2 });
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].url.pathname, `/api/email/verification/jobs/${job}`);
  assert.equal(calls[1].url.searchParams.get('page'), '2');
  assert.throws(() => tools.get('email_verification_status').schema.parse({ job_id: '../private' }));
});


test('single and bulk aliases use the existing verification job response and reject ambiguous batches', async t => {
  const requests = [];
  const job = { id: 'f954d7fb-b384-46b0-b767-9f944de14ec8', status: 'queued', mailboxVerified: false };
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(new URL(url).pathname, '/api/email/verification/jobs');
    assert.equal(opts.method, 'POST');
    requests.push(JSON.parse(opts.body));
    return Response.json(job);
  });
  const email = 'contact@example.test';
  assert.deepEqual(payload(await invoke('verify_email', { email, force: true })), job);
  for (const tool of ['verify_emails', 'verify_email_addresses']) {
    assert.deepEqual(payload(await invoke(tool, { emails: [email], force: true })), job);
    assert.equal((await invoke(tool, { all_leads: true, lead_ids: [1] })).isError, true);
    assert.equal((await invoke(tool, {})).isError, true);
    assert.throws(() => tools.get(tool).schema.parse({ emails: Array(20001).fill(email) }));
  }
  assert.throws(() => tools.get('verify_email').schema.parse({ email: '  ' }));
  assert.throws(() => tools.get('verify_email').schema.parse({ email, force: 'false' }));
  assert.deepEqual(requests, Array(3).fill({ emails: [email], force: true }));
  await invoke('verify_emails', { all_leads: true });
  assert.deepEqual(requests.at(-1), { allLeads: true });
});

test('manual WhatsApp template uses the existing send route with explicit sender and stable identity', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return Response.json({ success: true, message: { id: 42, status: 'sent', providerStatusReason: 'provider_accepted' } });
  });
  const template = { name: 'fixture_reconnect', language: 'en', parameters: ['Taylor', 'Fixture country'] };
  await invoke('send_whatsapp', { lead_id: 12, account_id: 7, whatsapp_template: template, client_message_id: 'fixture-template-mcp-001' });
  assert.match(calls[0].url, /api\/leads\/12\/send$/);
  assert.deepEqual(calls[0].body, { accountId: 7, whatsappTemplate: template, clientMessageId: 'fixture-template-mcp-001' });
  await invoke('send_whatsapp', { lead_id: 12 });
  assert.equal(calls.length, 1, 'missing text/template must never reach the API');
});
