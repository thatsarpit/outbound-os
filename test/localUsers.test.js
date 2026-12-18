import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createLocalUsersRouter } from '../src/routes/localUsers.js';
import { createWorkspaceMemberRouter } from '../src/routes/workspaceMembers.js';
import { WorkspaceMembers } from '../src/services/workspaceMembers.js';

const levels = { viewer: 0, agent: 1, manager: 2, admin: 3 };

function syntheticRoleGuard(minRole) {
  return (req, res, next) => {
    const role = req.headers['x-fixture-role'];
    if (!Object.hasOwn(levels, role)) return res.status(401).json({ error: 'Not signed in.' });
    if (levels[role] < levels[minRole]) return res.status(403).json({ error: `Requires ${minRole} role or above.` });
    const subHeader = req.headers['x-fixture-sub'];
    req.user = {
      id: req.headers['x-fixture-id'] || 'user_fixture',
      sub: subHeader ? Number(subHeader) : 99,
      orgId: req.headers['x-fixture-org'] || 'org_fixture',
      role,
    };
    next();
  };
}

async function withUsersServer({ authProvider = 'local', db } = {}, run) {
  const app = express();
  app.use(express.json());
  app.use('/api/users', createLocalUsersRouter({
    db,
    requireRole: syntheticRoleGuard,
    authProvider,
    hashPasswordFn: pw => `hashed:${pw}`,
    normalizePhoneFn: phone => (String(phone).replace(/\D/g, '').length >= 7 ? String(phone).replace(/\D/g, '') : null),
    passwordErrorFn: pw => (typeof pw === 'string' && pw.length >= 12 ? null : 'Password must be at least 12 characters.'),
  }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const request = async (path = '', { method = 'GET', role = 'admin', sub, body } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (role) headers['x-fixture-role'] = role;
    if (sub !== undefined) headers['x-fixture-sub'] = String(sub);
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/users${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  try { await run(request); } finally { await new Promise(resolve => server.close(resolve)); }
}

test('Clerk auth blocks all /api/users CRUD before any database access across all roles', async () => {
  let dbCalls = 0;
  const db = {
    user: {
      findMany: async () => { dbCalls++; return []; },
      create: async () => { dbCalls++; return {}; },
      update: async () => { dbCalls++; return {}; },
      delete: async () => { dbCalls++; return {}; },
    },
  };
  await withUsersServer({ authProvider: 'clerk', db }, async request => {
    for (const role of [null, 'viewer', 'agent', 'manager']) {
      const expectedStatus = role ? 403 : 401;
      assert.equal((await request('', { method: 'GET', role })).status, expectedStatus);
      assert.equal((await request('', { method: 'POST', role, body: {} })).status, expectedStatus);
      assert.equal((await request('/1', { method: 'PATCH', role, body: {} })).status, expectedStatus);
      assert.equal((await request('/1', { method: 'DELETE', role })).status, expectedStatus);
    }
    for (const [path, method, body] of [
      ['', 'GET'],
      ['', 'POST', { name: 'Test', email: 'test@example.test', password: 'synthetic-password-123' }],
      ['/1', 'PATCH', { name: 'Updated' }],
      ['/1', 'DELETE'],
    ]) {
      const res = await request(path, { method, role: 'admin', body });
      assert.equal(res.status, 409);
      assert.equal(res.body.code, 'CLERK_MANAGED_USERS');
    }
    assert.equal(dbCalls, 0, 'Clerk mode must never touch local prisma.user');
  });
});

test('Local auth preserves /api/users admin CRUD and enforces role boundaries', async () => {
  const rows = [
    { id: 1, name: 'Admin Fixture', email: 'admin@example.test', role: 'admin', phone: null, enabled: true, lastLoginAt: null, createdAt: '2026-01-01T00:00:00.000Z' },
  ];
  let nextId = 2;
  const db = {
    user: {
      findMany: async () => rows,
      create: async ({ data }) => {
        const created = { id: nextId++, ...data, enabled: true, lastLoginAt: null, createdAt: '2026-01-02T00:00:00.000Z' };
        rows.push(created);
        return created;
      },
      update: async ({ where, data }) => {
        const idx = rows.findIndex(r => r.id === where.id);
        if (idx === -1) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        rows[idx] = { ...rows[idx], ...data };
        return rows[idx];
      },
      delete: async ({ where }) => {
        const idx = rows.findIndex(r => r.id === where.id);
        if (idx === -1) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        rows.splice(idx, 1);
        return { ok: true };
      },
    },
  };
  await withUsersServer({ authProvider: 'local', db }, async request => {
    for (const role of [null, 'viewer', 'agent', 'manager']) {
      assert.equal((await request('', { method: 'GET', role })).status, role ? 403 : 401);
    }
    const list = await request('', { method: 'GET', role: 'admin' });
    assert.equal(list.status, 200);
    assert.equal(Array.isArray(list.body), true);
    assert.equal(list.body[0].email, 'admin@example.test');

    const created = await request('', {
      method: 'POST',
      role: 'admin',
      body: { name: 'Sales Agent', email: 'Agent@Example.test', password: 'synthetic-password-123', role: 'agent', phone: '+1 555 010 0199' },
    });
    assert.equal(created.status, 200);
    assert.equal(created.body.email, 'agent@example.test');
    assert.equal(created.body.phone, '15550100199');

    const patched = await request('/2', { method: 'PATCH', role: 'admin', body: { enabled: false } });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.enabled, false);

    const selfDelete = await request('/1', { method: 'DELETE', role: 'admin', sub: 1 });
    assert.equal(selfDelete.status, 400);

    const deleted = await request('/2', { method: 'DELETE', role: 'admin', sub: 1 });
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { ok: true });
  });
});

test('Clerk assignment list (/api/workspace/members) allows agents+ and isolates tenant orgs without local DB', async () => {
  const orgMembers = {
    org_alpha: [
      { role: 'org:member', publicUserData: { userId: 'user_alpha_1', firstName: 'Alpha', lastName: 'Agent', identifier: 'alpha@example.test' } },
    ],
    org_beta: [
      { role: 'org:admin', publicUserData: { userId: 'user_beta_1', firstName: 'Beta', lastName: 'Admin', identifier: 'beta@example.test' } },
    ],
  };
  let localDbCalls = 0;
  const db = {
    user: { findMany: async () => { localDbCalls++; return []; }, findUnique: async () => { localDbCalls++; return null; } },
  };
  const client = {
    organizations: {
      getOrganizationMembershipList: async ({ organizationId, userId }) => {
        const list = orgMembers[organizationId] || [];
        const data = userId ? list.filter(m => userId.includes(m.publicUserData.userId)) : list;
        return { data, totalCount: data.length };
      },
    },
    users: {
      getUser: async id => ({ id, firstName: id, lastName: 'Fixture', primaryEmailAddress: { emailAddress: `${id}@example.test` }, banned: false, locked: false }),
    },
  };
  const service = new WorkspaceMembers({
    db,
    client,
    env: { AUTH_PROVIDER: 'clerk', CLERK_SECRET_KEY: 'sk_test_fixture', CLERK_ORGANIZATION_ID: 'org_alpha' },
    now: () => new Date('2026-12-19T00:00:00Z'),
  });
  const app = express();
  app.use('/api', createWorkspaceMemberRouter({ service, roleGuard: syntheticRoleGuard }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}/api/workspace/members`;
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { 'x-fixture-role': 'viewer', 'x-fixture-id': 'user_alpha_1', 'x-fixture-org': 'org_alpha' } })).status, 403);
    const agentRes = await fetch(url, { headers: { 'x-fixture-role': 'agent', 'x-fixture-id': 'user_alpha_1', 'x-fixture-org': 'org_alpha' } });
    assert.equal(agentRes.status, 200);
    const payload = await agentRes.json();
    assert.equal(payload.members.length, 1);
    assert.equal(payload.members[0].key, 'clerk:org_alpha:user_alpha_1');
    const crossTenant = await fetch(url, { headers: { 'x-fixture-role': 'admin', 'x-fixture-id': 'user_beta_1', 'x-fixture-org': 'org_beta' } });
    assert.equal(crossTenant.status, 403);
    assert.equal(localDbCalls, 0);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
