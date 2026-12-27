import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { workspaceBrevoEvents } from '../src/routes/workspaceBrevoEvents.js';

test('Brevo gateway isolates providers and signs exact bytes, workspace and timestamp', async t => {
  async function serve(options) {
    const app = express();
    app.use(express.json({ verify: (req, _res, body) => { req.rawBody = body; } }));
    app.use(workspaceBrevoEvents(options));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    return 'http://127.0.0.1:' + server.address().port;
  }
  const routes = { blue: { token: 'a'.repeat(40), signingKey: 'b'.repeat(40) },
    green: { token: 'c'.repeat(40), signingKey: 'd'.repeat(40) } };
  const calls = [];
  let time = Date.now();
  let fail = false;
  const children = [];
  for (const [id, config] of Object.entries(routes)) {
    const origin = await serve({
      env: { OUTBOUNDOS_WORKSPACE_ID: id, BREVO_WORKSPACE_SIGNING_KEY: config.signingKey, BREVO_WORKSPACE_SENDER_ID: '7' },
      now: () => time,
      reconcile: async (event, scope) => {
        if (fail) throw new Error('private error');
        calls.push([id, event, scope]);
      },
    });
    children.push({ id, origin, name: id, organizationId: 'org_' + id });
  }
  const env = { AUTH_PROVIDER: 'clerk', CLERK_ORGANIZATION_ID: 'org_primary',
    OUTBOUNDOS_WORKSPACES: JSON.stringify(children), BREVO_WORKSPACE_ROUTES: JSON.stringify(routes) };
  assert.throws(() => workspaceBrevoEvents({ env: { ...env,
    BREVO_WORKSPACE_ROUTES: JSON.stringify({ blue: routes.blue, green: routes.blue }) } }));
  let forwarded;
  const gateway = await serve({ env, now: () => time, transport: (url, options) => {
    forwarded = options.headers;
    return fetch(url, options);
  } });
  const post = async (origin, id, headers, body = '{ "event": "delivered" }') => (await fetch(origin + '/webhooks/brevo/' + id, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body,
  })).status;
  const blue = { 'x-brevo-webhook-secret': routes.blue.token, authorization: 'Bearer mock', 'x-outboundos-workspace': 'green' };
  assert.equal(await post(gateway, 'primary', blue), 404);
  assert.equal(await post(gateway, 'blue?accountId=12', blue), 404);
  assert.equal(await post(gateway, 'blue', {}), 401);
  assert.equal(await post(gateway, 'green', blue), 401);
  assert.equal(await post(gateway, 'blue', blue), 200);
  assert.equal(forwarded.authorization, undefined);
  assert.equal(forwarded['x-brevo-webhook-secret'], undefined);
  assert.equal(await post(children[0].origin, 'blue', forwarded, '{"event":"delivered"}'), 401);
  assert.equal(await post(children[1].origin, 'green', { ...forwarded, 'x-outboundos-workspace': 'green' }), 401);
  assert.equal(await post(children[0].origin, 'blue', blue), 404);
  time += 300001;
  assert.equal(await post(children[0].origin, 'blue', forwarded), 401);
  fail = true;
  assert.equal(await post(gateway, 'blue', blue), 503);
  fail = false;
  assert.equal(await post(gateway, 'green', { 'x-brevo-webhook-secret': routes.green.token }), 200);
  assert.deepEqual(calls, ['blue', 'green'].map(id => [id, { event: 'delivered' }, { accountId: 7 }]));
});
