import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { clerkWorkspaceIdentity } from '../src/auth/clerkIdentity.js';
import { createWorkspaceRouter, workspaceConfig, workspaceRuntime } from '../src/routes/workspaces.js';
import { workspaceHome, workspaceReturnPath } from '../web/src/lib/workspace-path.ts';
import {
  resolveActiveSessionDestination,
  resolveEligibleWorkspaces,
  resolveWorkspaceChooserAction,
} from '../web/src/lib/workspace-sign-in.ts';

const WORKSPACES = [
  { id: 'primary', name: 'Workspace Alpha', organizationId: 'org_Alpha' },
  { id: 'tenant-b', name: 'Workspace Beta', organizationId: 'org_Beta' },
];

test('organization chooser filters memberships by accepted role and maps both neutral workspaces', () => {
  const dual = resolveEligibleWorkspaces(WORKSPACES, [
    { role: 'org:admin', organization: { id: 'org_Alpha' } },
    { role: 'org:member', organization: { id: 'org_Beta' } },
    { role: 'org:unknown', organization: { id: 'org_Other' } },
  ]);
  assert.deepEqual(dual.map((w) => w.id), ['primary', 'tenant-b']);

  const restricted = resolveEligibleWorkspaces(WORKSPACES, [
    { role: 'org:admin', organization: { id: 'org_Alpha' } },
    { role: 'org:unknown', organization: { id: 'org_Beta' } },
  ]);
  assert.deepEqual(restricted.map((w) => w.id), ['primary']);

  assert.equal(workspaceHome('primary', false), '/');
  assert.equal(workspaceHome('primary', true), '/m/inbox');
  assert.equal(workspaceHome('tenant-b', false), '/w/tenant-b/');
  assert.equal(workspaceHome('tenant-b', true), '/w/tenant-b/m/inbox');
  assert.equal(workspaceReturnPath('tenant-b', false, '/leads'), '/w/tenant-b/leads');
  assert.equal(workspaceReturnPath('tenant-b', false, '/w/primary/leads'), '/w/tenant-b/');
});

test('chooser keeps active session destination consistent with active organization and avoids setActive race', () => {
  // While clerk.setActive is in flight, sessionStatus flips to active; chooser must wait for navigate().
  assert.deepEqual(
    resolveWorkspaceChooserAction({
      isLoaded: true,
      hasSession: true,
      hasUser: true,
      sessionStatus: 'active',
      currentTaskKey: null,
      activeOrganizationId: 'org_Beta',
      workspaces: WORKSPACES,
      fallbackWorkspaceId: 'primary',
      mobile: false,
      opening: true,
    }),
    { action: 'wait' },
  );

  // Already-active session on choose-organization must route to the active org's workspace, not primary '/'.
  assert.deepEqual(
    resolveWorkspaceChooserAction({
      isLoaded: true,
      hasSession: true,
      hasUser: true,
      sessionStatus: 'active',
      currentTaskKey: null,
      activeOrganizationId: 'org_Beta',
      workspaces: WORKSPACES,
      fallbackWorkspaceId: 'primary',
      mobile: false,
      opening: false,
    }),
    { action: 'redirect_workspace', destination: '/w/tenant-b/', workspaceId: 'tenant-b' },
  );

  assert.deepEqual(
    resolveActiveSessionDestination({
      workspaces: WORKSPACES,
      activeOrganizationId: 'org_Beta',
      fallbackWorkspaceId: 'primary',
      mobile: true,
    }),
    { action: 'redirect_workspace', destination: '/w/tenant-b/m/inbox', workspaceId: 'tenant-b' },
  );

  // Unrecognized active organization fails closed instead of falling through to primary '/'.
  assert.deepEqual(
    resolveActiveSessionDestination({
      workspaces: WORKSPACES,
      activeOrganizationId: 'org_Unknown',
      fallbackWorkspaceId: 'primary',
      mobile: false,
    }),
    { action: 'error' },
  );

  // Pending choose-organization task loads memberships; signed-out redirects to /login.
  assert.deepEqual(
    resolveWorkspaceChooserAction({
      isLoaded: true,
      hasSession: true,
      hasUser: true,
      sessionStatus: 'pending',
      currentTaskKey: 'choose-organization',
      activeOrganizationId: null,
      workspaces: WORKSPACES,
      fallbackWorkspaceId: 'primary',
      mobile: false,
      opening: false,
    }),
    { action: 'load_memberships' },
  );
  assert.deepEqual(
    resolveWorkspaceChooserAction({
      isLoaded: true,
      hasSession: false,
      hasUser: false,
      workspaces: WORKSPACES,
      mobile: false,
      opening: false,
    }),
    { action: 'redirect_login' },
  );
});

test('selected organization, active Clerk session and gateway workspace routes stay isolated for two neutral tenants', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const sign = (orgId) =>
    jwt.sign({ sub: 'user_Synthetic1', org_id: orgId, org_role: 'org:admin' }, privateKey, {
      algorithm: 'RS256',
      expiresIn: '5m',
    });

  const primaryEnv = {
    AUTH_PROVIDER: 'clerk',
    CLERK_JWT_KEY: pem,
    CLERK_ORGANIZATION_ID: 'org_Alpha',
    OUTBOUNDOS_PRIMARY_WORKSPACE_NAME: 'Workspace Alpha',
  };
  const secondaryEnv = {
    AUTH_PROVIDER: 'clerk',
    CLERK_JWT_KEY: pem,
    CLERK_ORGANIZATION_ID: 'org_Beta',
    OUTBOUNDOS_WORKSPACE_ID: 'tenant-b',
  };

  function makeRuntime(env, initialLead) {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    db.exec('CREATE TABLE lead (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
    db.prepare('INSERT INTO lead (name) VALUES (?)').run(initialLead);
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(rateLimit({ windowMs: 60_000, limit: 100 }));
    app.get('/api/leads', (req, res) => {
      const token = req.get('authorization')?.slice(7);
      if (!token) return res.status(401).json({ error: 'Authentication required' });
      const claims = jwt.verify(token, pem, { algorithms: ['RS256'] });
      const identity = clerkWorkspaceIdentity({ userId: claims.sub, orgId: claims.org_id, orgRole: claims.org_role }, env);
      if (!identity) return res.status(403).json({ error: 'Wrong organization' });
      return res.json(db.prepare('SELECT name FROM lead').all());
    });
    return app;
  }

  const secondaryServer = makeRuntime(secondaryEnv, 'Tenant B Lead').listen(0, '127.0.0.1');
  t.after(() => secondaryServer.close());
  await new Promise((resolve) => secondaryServer.once('listening', resolve));
  const secondaryOrigin = `http://127.0.0.1:${secondaryServer.address().port}`;

  const workspaces = [
    { id: 'tenant-b', name: 'Workspace Beta', organizationId: 'org_Beta', origin: secondaryOrigin },
  ];
  assert.equal(
    workspaceConfig({
      ...primaryEnv,
      OUTBOUNDOS_WORKSPACES: JSON.stringify([{ ...workspaces[0], origin: 'http://workspace-beta:3001' }]),
    }).length,
    2,
  );

  const gateway = express();
  gateway.use(rateLimit({ windowMs: 60_000, limit: 100 }));
  gateway.use('/api', workspaceRuntime(primaryEnv));
  gateway.use((req, res, next) => {
    const token = req.get('authorization')?.slice(7);
    req.auth = token ? () => jwt.verify(token, pem, { algorithms: ['RS256'] }) : () => ({});
    next();
  });
  gateway.use(
    '/api/workspaces',
    createWorkspaceRouter({
      workspaces,
      getSession: (req) => {
        const claims = req.auth();
        return claims.sub
          ? { userId: claims.sub, sessionId: 'sess_Synthetic1', orgId: claims.org_id, orgRole: claims.org_role }
          : {};
      },
      getMemberships: async () => ({
        data: [
          { role: 'org:admin', organization: { id: 'org_Alpha' } },
          { role: 'org:admin', organization: { id: 'org_Beta' } },
        ],
        totalCount: 2,
      }),
    }),
  );
  gateway.use(makeRuntime(primaryEnv, 'Tenant A Lead'));

  const gatewayServer = gateway.listen(0, '127.0.0.1');
  t.after(() => gatewayServer.close());
  await new Promise((resolve) => gatewayServer.once('listening', resolve));
  const base = `http://127.0.0.1:${gatewayServer.address().port}`;

  const alphaToken = sign('org_Alpha');
  const betaToken = sign('org_Beta');

  const get = (path, token) =>
    fetch(base + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

  assert.deepEqual(await (await get('/api/leads', alphaToken)).json(), [{ name: 'Tenant A Lead' }]);
  assert.equal((await get('/api/workspaces/tenant-b/leads', alphaToken)).status, 403);

  assert.deepEqual(await (await get('/api/workspaces/tenant-b/leads', betaToken)).json(), [{ name: 'Tenant B Lead' }]);
  assert.equal((await get('/api/leads', betaToken)).status, 403);
});
