import assert from 'node:assert/strict';
import { once } from 'node:events';
import { generateKeyPairSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { clerkMiddleware, getAuth } from '@clerk/express';
import express from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { workspaceHome } from '../web/src/lib/workspace-path.ts';
import { clerkWorkspaceIdentity } from '../src/auth/clerkIdentity.js';
import createSystemVersionRoutes from '../src/routes/systemVersion.js';
import { createWorkspaceRouter, primaryInboundAliases, workspaceChatRoutes, workspaceConfig, workspaceRuntime } from '../src/routes/workspaces.js';
import { readBuildInfo } from '../shared/buildInfo.js';

const primary = { AUTH_PROVIDER: 'clerk', CLERK_ORGANIZATION_ID: 'org_pharma', OUTBOUNDOS_PRIMARY_WORKSPACE_NAME: 'Pharma Sales' };
const member = { id: 'voyd', name: 'Voyd Media', organizationId: 'org_voyd', origin: 'http://workspace-voyd:3001' };
const registry = entries => workspaceConfig({ ...primary, OUTBOUNDOS_WORKSPACES: JSON.stringify(entries) });

test('workspace configuration requires distinct private tenant mappings', () => {
  assert.deepEqual(workspaceConfig(primary), []);
  assert.equal(registry([member]).length, 2);
  for (const entry of [
    { ...member, id: 'primary' },
    { ...member, organizationId: primary.CLERK_ORGANIZATION_ID },
    { ...member, origin: 'http://workspace-voyd:3001/leads' },
    { ...member, origin: 'https://example.test' },
    { ...member, origin: 'http://169.254.169.254:80' },
  ]) {
    assert.throws(() => registry([entry]));
  }
  assert.throws(() => registry([member, { ...member, id: 'other', organizationId: 'org_other' }]));
  assert.throws(() => workspaceConfig({ ...primary, AUTH_PROVIDER: 'local', OUTBOUNDOS_WORKSPACES: '[]' }));
  assert.throws(() => workspaceRuntime({ ...primary, OUTBOUNDOS_WORKSPACE_ID: '../invalid' }));
});

test('a retired workspace alias forwards only explicit authenticated JSON intake', async t => {
  const path = '/api/workspaces/storefronts/webhooks/inbound/shop';
  const env = { ...primary, OUTBOUNDOS_PRIMARY_INBOUND_ALIASES: JSON.stringify([path]) };
  const workspaces = registry([member]);
  assert.throws(() => primaryInboundAliases([...workspaces, { id: 'storefronts' }], env));
  assert.throws(() => primaryInboundAliases(workspaces, { ...env, OUTBOUNDOS_WORKSPACE_ID: 'voyd' }));
  assert.throws(() => primaryInboundAliases(workspaces, { ...env, OUTBOUNDOS_PRIMARY_INBOUND_ALIASES: '["/api/workspaces/storefronts/leads"]' }));
  const app = express();
  app.use(primaryInboundAliases(workspaces, env));
  app.post('/api/webhooks/inbound/shop', express.json(), (req, res) => {
    if (req.headers['x-api-key'] !== 'test-source-key') return res.sendStatus(401);
    res.json(req.body);
  });
  const origin = await listen(t, app);
  const headers = { 'Content-Type': 'application/json' };
  const post = (url, extra, body = '{"test":true}') => fetch(origin + url, {
    method: 'POST', headers: { ...headers, ...extra }, body,
  });
  assert.equal((await post(path, {})).status, 401);
  assert.equal((await post(path, { 'x-api-key': 'wrong' })).status, 401);
  assert.equal((await post(path, { 'Content-Type': 'text/plain' })).status, 415);
  const result = await post(path, { 'x-api-key': 'test-source-key' });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { test: true });
  assert.equal((await post(path + '/other', { 'x-api-key': 'test-source-key' })).status, 404);
  assert.equal((await fetch(origin + path)).status, 404);
});

test('mobile workspace switches keep the top-level tab and discard record-specific paths', () => {
  assert.equal(workspaceHome('voyd', true), '/w/voyd/m/inbox');
  assert.equal(workspaceHome('voyd', true, '/m/tasks'), '/w/voyd/m/tasks');
  assert.equal(workspaceHome('storefronts', true, '/m/account'), '/w/storefronts/m/account');
  assert.equal(workspaceHome('primary', true, '/m/leads'), '/m/leads');
  for (const path of ['/m/inbox?leadId=42', '/m/leads/42', '/m/delivery', '/m/account#security']) {
    assert.equal(workspaceHome('voyd', true, path), '/w/voyd/m/inbox');
  }
  assert.equal(workspaceHome('voyd', false, '/m/tasks'), '/w/voyd/');
});

test('public chat widgets route only to their configured workspace and preserve embed headers', async t => {
  const child = express();
  child.use(['/chat/widget', '/api/guest/browser-chat'], workspaceRuntime({
    ...primary, OUTBOUNDOS_WORKSPACE_ID: 'voyd', CLERK_ORGANIZATION_ID: 'org_voyd',
  }));
  child.get('/chat/widget/store', (_req, res) => res
    .set('Content-Security-Policy', 'frame-ancestors https://store.example.test')
    .send('Widget fixture'));
  child.post('/api/guest/browser-chat/widgets/store/start', express.json(), (req, res) => {
    assert.equal(req.get('authorization'), 'Bearer synthetic-widget-credential');
    res.status(201).json({ accepted: req.body.content });
  });
  const origin = await listen(t, child);
  const workspaces = registry([{ ...member, origin, chatWidgets: ['store'] }]);
  assert.throws(() => workspaceChatRoutes(workspaces, ['store']), /Duplicate chat widget/);
  const routes = workspaceChatRoutes(workspaces, []);
  const gateway = express();
  gateway.use((_req, res, next) => { res.set('X-Frame-Options', 'SAMEORIGIN'); next(); });
  gateway.get('/chat/widget/:key', routes.widget);
  gateway.use('/api/guest/browser-chat', routes.guest);
  const root = await listen(t, gateway);

  const widget = await fetch(root + '/chat/widget/store');
  assert.equal(await widget.text(), 'Widget fixture');
  assert.equal(widget.headers.get('x-frame-options'), null);
  assert.equal(widget.headers.get('cache-control'), 'no-store');
  assert.equal(widget.headers.get('content-security-policy'), 'frame-ancestors https://store.example.test');
  const start = '/api/guest/browser-chat/widgets/store/start';
  assert.equal((await fetch(root + start)).status, 405);
  const submitted = await fetch(root + start, { method: 'POST', headers: {
    'Content-Type': 'application/json', Authorization: 'Bearer synthetic-widget-credential',
  }, body: JSON.stringify({ content: 'Sample message' }) });
  assert.equal(submitted.status, 201);
  assert.deepEqual(await submitted.json(), { accepted: 'Sample message' });
  assert.equal((await fetch(root + '/api/guest/browser-chat/widgets/unknown')).status, 404);
});

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('signed Clerk sessions and source keys isolate reads, writes and lead intake', async t => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const issuer = 'https://clerk.example.test';
  const clerk = () => clerkMiddleware({
    secretKey: 'sk_test_synthetic-workspace-fixture',
    publishableKey: 'pk_test_' + Buffer.from('clerk.example.test$').toString('base64'),
    jwtKey: publicKey.export({ type: 'spki', format: 'pem' }),
  });
  const sign = (orgId, role = 'org:admin') => jwt.sign({
    sid: 'sess_fixture', org_id: orgId, org_role: role, iss: issuer, sub: 'user_fixture',
  }, privateKey, { algorithm: 'RS256', keyid: 'key_fixture', expiresIn: '5m' });
  const authenticate = r => getAuth(r);
  const voydToken = sign('org_voyd');
  const pharmaToken = sign('org_pharma');
  const strangerToken = sign('org_other');

  function crm(env, label, sourceKey, workspacesEnabled = false) {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    db.exec('CREATE TABLE lead (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
    const insert = db.prepare('INSERT INTO lead (name) VALUES (?)');
    insert.run(label);
    const app = express();
    app.use(rateLimit({ windowMs: 60_000, limit: 100 }));
    app.use('/api', workspaceRuntime(env));
    app.use(clerk());
    function guard(req, res, next) {
      if (!clerkWorkspaceIdentity(authenticate(req), env)) return res.status(403).end();
      next();
    }
    app.use(express.json());
    app.get('/api/system/version', guard);
    app.use('/api', createSystemVersionRoutes({ authProvider: env.AUTH_PROVIDER, workspacesEnabled }));
    app.get('/api/leads', guard, (_req, res) => res.json(db.prepare('SELECT name FROM lead ORDER BY id').all()));
    app.post('/api/leads', guard, (req, res) => {
      insert.run(req.body.name);
      res.sendStatus(201);
    });
    app.post('/api/webhooks/inbound/website', (req, res) => {
      if (req.get('x-api-key') !== sourceKey) return res.sendStatus(401);
      insert.run(req.body.name);
      res.sendStatus(201);
    });
    return app;
  }

  const voyd = crm({ ...primary, CLERK_ORGANIZATION_ID: 'org_voyd', OUTBOUNDOS_WORKSPACE_ID: 'voyd' }, 'Studio Lead', 'agency-fixture-key');
  const voydOrigin = await listen(t, voyd);
  const workspaces = registry([{ ...member, origin: voydOrigin }]);
  const crmPrimary = crm(primary, 'Pharma Lead', 'pharma-fixture-key', workspaces.length > 0);
  const gateway = express();
  let membershipLookups = 0;
  gateway.use('/api', workspaceRuntime(primary));
  gateway.use(clerk());
  gateway.use('/api/workspaces', createWorkspaceRouter({
    workspaces,
    getSession: authenticate,
    getMemberships: async ({ userId, offset }) => {
      membershipLookups++;
      assert.equal(userId, 'user_fixture');
      return {
        totalCount: 3,
        data: [[
          { role: 'org:admin', organization: { id: 'org_pharma' } },
          { role: 'org:admin', organization: { id: 'org_voyd' } },
          { role: 'org:admin', organization: { id: 'org_other' } },
        ][offset]],
      };
    },
  }));
  gateway.use(crmPrimary);
  const origin = await listen(t, gateway);
  const tokenHeaders = token => token ? { Authorization: 'Bearer ' + token } : {};
  const get = (path, token) => fetch(origin + path, { headers: tokenHeaders(token) });
  const post = (path, name, token, sourceKey) => fetch(origin + path, {
    method: 'POST',
    headers: { ...tokenHeaders(token), 'Content-Type': 'application/json', ...(sourceKey ? { 'x-api-key': sourceKey } : {}) },
    body: JSON.stringify({ name }),
  });
  const scoped = '/api/workspaces/voyd';

  assert.equal((await get('/api/workspaces')).status, 401);
  const activePath = '/api/workspaces?active=1';
  assert.equal((await get(activePath)).status, 401);
  const current = await get(activePath, voydToken);
  assert.equal(current.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await current.json(), {
    workspaces: [{ id: 'voyd', name: 'Voyd Media', organizationId: 'org_voyd' }],
  });
  const currentPrimary = await get(activePath, pharmaToken);
  assert.deepEqual((await currentPrimary.json()).workspaces.map(item => item.id), ['primary']);
  for (const token of [strangerToken, sign(undefined), sign('org_voyd', 'org:unknown')]) {
    assert.deepEqual(await (await get(activePath, token)).json(), { workspaces: [] });
  }
  assert.equal(membershipLookups, 0);
  const directory = await get('/api/workspaces', sign(undefined));
  assert.equal(directory.status, 200);
  assert.equal(directory.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await directory.json()).workspaces.map(item => Object.keys(item)), [
    ['id', 'name', 'organizationId'], ['id', 'name', 'organizationId'],
  ]);
  assert.equal(membershipLookups, 3);
  const version = '/api/system/version';
  const discovery = '/system/version?capabilities=1';
  assert.equal((await get(scoped + discovery)).status, 401);
  assert.equal((await get(scoped + discovery, pharmaToken)).status, 403);
  const childVersion = await get(scoped + discovery, voydToken);
  assert.equal(childVersion.status, 200);
  assert.equal(childVersion.headers.get('cache-control'), 'private, no-store');
  const build = readBuildInfo();
  const capabilities = ['auth.clerk.v1', 'orders.v1', 'invoices.v1', 'shipments.v1'];
  assert.deepEqual(await childVersion.json(), { ...build, capabilities });
  const primaryVersion = await get(version + '?capabilities=1', pharmaToken);
  assert.equal(primaryVersion.status, 200);
  assert.deepEqual(await primaryVersion.json(), { ...build, capabilities: [...capabilities, 'workspaces.v1'] });
  assert.equal((await get(scoped + '/leads')).status, 401);
  assert.equal((await get(scoped + '/leads', strangerToken)).status, 403);
  assert.equal((await get(scoped + '/leads', pharmaToken)).status, 403);
  assert.equal((await get(scoped + '/leads', sign('org_voyd', 'org:unknown'))).status, 403);
  assert.equal((await get('/api/leads', voydToken)).status, 403);
  assert.equal((await get(scoped + '/workspaces', voydToken)).status, 404);
  assert.equal((await get(scoped + '/%2Fleads', voydToken)).status, 404);
  assert.equal((await get('/api/workspaces/does-not-exist/leads', voydToken)).status, 404);
  assert.equal((await fetch(voydOrigin + '/api/leads', { headers: tokenHeaders(voydToken) })).status, 404);
  assert.equal((await post(scoped + '/leads', 'Rejected', pharmaToken)).status, 403);
  assert.equal((await post(scoped + '/leads', 'New Studio Lead', voydToken)).status, 201);
  const webhook = scoped + '/webhooks/inbound/website';
  assert.equal((await post(webhook, 'Wrong source', null, 'pharma-fixture-key')).status, 401);
  assert.equal((await post(webhook, 'No source', voydToken)).status, 401);
  assert.equal((await post(webhook, 'Agency Enquiry', null, 'agency-fixture-key')).status, 201);
  assert.deepEqual(await (await get('/api/leads', pharmaToken)).json(), [{ name: 'Pharma Lead' }]);
  assert.deepEqual(await (await get(scoped + '/leads', voydToken)).json(), [
    { name: 'Studio Lead' }, { name: 'New Studio Lead' }, { name: 'Agency Enquiry' },
  ]);
});
