import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { createPrismaClient } from '../src/utils/createPrismaClient.js';
import { verifyStreamSession } from '../src/auth/clerkAuth.js';
import { clerkSessionIdentity, clerkWorkspaceIdentity, isPartnerViewer, workspaceRoleForMember } from '../src/auth/clerkIdentity.js';
import { workspaceHome } from '../web/src/lib/workspace-path.ts';
import {
  ROLE_PAGE_CAPABILITIES,
  getFirstAccessibleRoute,
  resolveCapabilityForPath,
} from '../web/src/lib/role-shell.ts';
import { bindSessionCache } from '../web/src/lib/session-cache.ts';
import { loginReturnPath } from '../web/src/lib/login-return.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER_SCRIPT = path.join(ROOT_DIR, 'qa', 'fixtures', 'real-workspace-process.mjs');
const PRISMA_BIN = path.join(ROOT_DIR, 'node_modules', '.bin', 'prisma');
const EXPECTED_VERSION = readFileSync(path.join(ROOT_DIR, 'VERSION'), 'utf8').trim();

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CLERK_JWT_KEY = publicKey.export({ type: 'spki', format: 'pem' });
const CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from('clerk.example.test$').toString('base64')}`;
const CLERK_SECRET_KEY = 'sk_test_synthetic-qa-gate-fixture';

function signClerkJwt({ sub = 'user_qa', orgId = 'org_pharma', orgRole = 'org:admin' } = {}) {
  return jwt.sign(
    {
      sid: `sess_${sub}`,
      sub,
      ...(orgId !== undefined ? { org_id: orgId } : {}),
      ...(orgRole !== undefined ? { org_role: orgRole } : {}),
      iss: 'https://clerk.example.test',
    },
    privateKey,
    { algorithm: 'RS256', keyid: 'qa_key_1', expiresIn: '10m' },
  );
}

function migrateDisposableDb(dbPath) {
  execFileSync(PRISMA_BIN, ['migrate', 'deploy'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      DATABASE_URL: `file:${dbPath}`,
      RUST_LOG: 'debug',
    },
    stdio: 'pipe',
  });
}

async function startWorkspaceProcess(env) {
  const child = spawn(process.execPath, [WORKER_SCRIPT], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      AUTH_PROVIDER: 'clerk',
      CLERK_SECRET_KEY,
      CLERK_PUBLISHABLE_KEY,
      CLERK_JWT_KEY,
      JWT_SECRET: 'qa-synthetic-jwt-secret-not-for-production-use-1234',
      LEAD_SYNC_ENCRYPTION_KEY: 'qa-synthetic-encryption-key-not-for-production-1234',
      EMAIL_VERIFICATION_ENABLED: 'false',
      RUNTIME_RECOVERY_ENABLED: 'false',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdoutBuffer = '';
  let stderrBuffer = '';
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Workspace process timed out starting.\nstdout:\n${stdoutBuffer}\nstderr:\n${stderrBuffer}`));
    }, 15_000);

    child.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk.toString('utf8');
      for (const line of stdoutBuffer.split('\n')) {
        if (line.startsWith('READY ')) {
          clearTimeout(timeout);
          resolve(JSON.parse(line.slice(6)).origin);
          return;
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrBuffer += chunk.toString('utf8');
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Workspace process exited early (${code}).\nstdout:\n${stdoutBuffer}\nstderr:\n${stderrBuffer}`));
    });
  });

  const origin = await ready;
  return {
    origin,
    async stop() {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 3000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

let ipCounter = 10;
async function apiCall(origin, route, { method = 'GET', token, body, headers = {} } = {}) {
  const response = await fetch(`${origin}${route}`, {
    method,
    headers: {
      'X-Forwarded-For': `198.51.100.${(ipCounter++ % 200) + 1}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, headers: response.headers, body: json };
}

describe('QA Gate: Synthetic multi-workspace isolation on existing product', () => {
  let tempDir;
  let primaryDbPath;
  let secondaryDbPath;
  let primaryServer;
  let secondaryServer;

  const pharmaAdminToken = signClerkJwt({ sub: 'user_pharma_admin', orgId: 'org_pharma', orgRole: 'org:admin' });
  const pharmaAgentToken = signClerkJwt({ sub: 'user_pharma_agent', orgId: 'org_pharma', orgRole: 'org:member' });
  const pharmaManagerToken = signClerkJwt({ sub: 'user_pharma_mgr', orgId: 'org_pharma', orgRole: 'org:manager' });
  const pharmaViewerToken = signClerkJwt({ sub: 'user_pharma_viewer', orgId: 'org_pharma', orgRole: 'org:viewer' });
  const voydAdminToken = signClerkJwt({ sub: 'user_voyd_admin', orgId: 'org_voyd', orgRole: 'org:admin' });
  const strangerToken = signClerkJwt({ sub: 'user_stranger', orgId: 'org_other', orgRole: 'org:admin' });
  const unknownRoleToken = signClerkJwt({ sub: 'user_unknown', orgId: 'org_voyd', orgRole: 'org:unknown' });

  before(async () => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'outboundos-qa-ws-'));
    primaryDbPath = path.join(tempDir, 'primary.db');
    secondaryDbPath = path.join(tempDir, 'secondary.db');
    migrateDisposableDb(primaryDbPath);
    migrateDisposableDb(secondaryDbPath);

    const primaryDb = createPrismaClient(`file:${primaryDbPath}`);
    const secondaryDb = createPrismaClient(`file:${secondaryDbPath}`);
    try {
      const pharmaLead = await primaryDb.lead.create({
        data: { name: 'Pharma Synthetic Buyer', mobile: '+12025550101', email: 'pharma@example.test', source: 'web' },
      });
      await primaryDb.salesOrder.create({
        data: {
          id: 1,
          leadId: pharmaLead.id,
          orderNumber: 'SO2627-0001',
          status: 'confirmed',
          customerName: 'Pharma Buyer',
          currency: 'USD',
          subtotal: 25000,
          total: 25000,
        },
      });

      const voydLead = await secondaryDb.lead.create({
        data: { name: 'Voyd Synthetic Client', mobile: '+12025550102', email: 'voyd@example.test', source: 'web' },
      });
      await secondaryDb.salesOrder.create({
        data: {
          id: 1,
          leadId: voydLead.id,
          orderNumber: 'SO2627-9001',
          status: 'in_production',
          customerName: 'Voyd Buyer',
          currency: 'EUR',
          subtotal: 42000,
          total: 42000,
        },
      });
    } finally {
      await primaryDb.$disconnect();
      await secondaryDb.$disconnect();
    }

    secondaryServer = await startWorkspaceProcess({
      DATABASE_URL: `file:${secondaryDbPath}`,
      CLERK_ORGANIZATION_ID: 'org_voyd',
      OUTBOUNDOS_WORKSPACE_ID: 'voyd',
    });

    primaryServer = await startWorkspaceProcess({
      DATABASE_URL: `file:${primaryDbPath}`,
      CLERK_ORGANIZATION_ID: 'org_pharma',
      OUTBOUNDOS_PRIMARY_WORKSPACE_NAME: 'Pharma Workspace',
      OUTBOUNDOS_WORKSPACES: JSON.stringify([
        {
          id: 'voyd',
          name: 'Voyd Services',
          organizationId: 'org_voyd',
          origin: secondaryServer.origin,
        },
      ]),
    });
  });

  after(async () => {
    await primaryServer?.stop();
    await secondaryServer?.stop();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  test('auth config advertises public workspaces without exposing internal origins', async () => {
    const res = await apiCall(primaryServer.origin, '/api/auth/config');
    assert.equal(res.status, 200);
    assert.equal(res.body.provider, 'clerk');
    assert.equal(res.body.workspacesEnabled, true);
    assert.deepEqual(res.body.signInWorkspaces, [
      { id: 'primary', name: 'Pharma Workspace', organizationId: 'org_pharma' },
      { id: 'voyd', name: 'Voyd Services', organizationId: 'org_voyd' },
    ]);
    assert.equal(JSON.stringify(res.body).includes(secondaryServer.origin), false);
  });

  test('workspace discovery resolves active workspace per org and fails closed for strangers or unknown roles', async () => {
    assert.equal((await apiCall(primaryServer.origin, '/api/workspaces?active=1')).status, 401);

    const pharma = await apiCall(primaryServer.origin, '/api/workspaces?active=1', { token: pharmaAdminToken });
    assert.equal(pharma.status, 200);
    assert.equal(pharma.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(pharma.body, {
      workspaces: [{ id: 'primary', name: 'Pharma Workspace', organizationId: 'org_pharma' }],
    });

    const voyd = await apiCall(primaryServer.origin, '/api/workspaces?active=1', { token: voydAdminToken });
    assert.equal(voyd.status, 200);
    assert.deepEqual(voyd.body, {
      workspaces: [{ id: 'voyd', name: 'Voyd Services', organizationId: 'org_voyd' }],
    });

    for (const token of [strangerToken, unknownRoleToken]) {
      const denied = await apiCall(primaryServer.origin, '/api/workspaces?active=1', { token });
      assert.equal(denied.status, 200);
      assert.deepEqual(denied.body, { workspaces: [] });
    }
  });

  test('matching Order IDs stay strictly isolated across primary and secondary workspaces', async () => {
    const primaryOrder = await apiCall(primaryServer.origin, '/api/orders/1', { token: pharmaAdminToken });
    assert.equal(primaryOrder.status, 200);
    assert.equal(primaryOrder.body.orderNumber, 'SO2627-0001');
    assert.equal(primaryOrder.body.customerName, 'Pharma Buyer');

    const voydOrder = await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders/1', { token: voydAdminToken });
    assert.equal(voydOrder.status, 200);
    assert.equal(voydOrder.body.orderNumber, 'SO2627-9001');
    assert.equal(voydOrder.body.customerName, 'Voyd Buyer');

    // Cross-workspace token rejection on both primary and secondary routes
    assert.equal((await apiCall(primaryServer.origin, '/api/orders/1', { token: voydAdminToken })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders/1', { token: pharmaAdminToken })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders/1', { token: strangerToken })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders/1', { token: unknownRoleToken })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders/1')).status, 401);

    // Direct bypass to secondary without x-outboundos-workspace header fails closed
    const directBypass = await apiCall(secondaryServer.origin, '/api/orders/1', { token: voydAdminToken });
    assert.equal(directBypass.status, 404);
  });

  test('workspace proxy blocks non-canonical, traversal, and internal control paths', async () => {
    for (const badPath of [
      '/api/workspaces/voyd/%2Forders',
      '/api/workspaces/voyd/../orders',
      '/api/workspaces/voyd/workspaces',
      '/api/workspaces/voyd/mcp-control',
      '/api/workspaces/voyd/push',
      '/api/workspaces/voyd/public',
      '/api/workspaces/missing/orders',
    ]) {
      const res = await apiCall(primaryServer.origin, badPath, { token: voydAdminToken });
      assert.equal(res.status, 404, `Expected 404 for ${badPath}, got ${res.status}`);
    }
  });

  test('workspace writes stay isolated to target DB and recompute order totals server-side', async () => {
    const created = await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders', {
      method: 'POST',
      token: voydAdminToken,
      body: {
        customerName: 'Voyd Second Buyer',
        currency: 'EUR',
        total: 1, // spoofed total must be ignored
        items: [{ productName: 'Retainer Package', quantity: 2, unitPrice: 15000 }],
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.total, 30000);

    const voydList = await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders', { token: voydAdminToken });
    assert.equal(voydList.status, 200);
    assert.equal(voydList.body.total, 2);

    const primaryList = await apiCall(primaryServer.origin, '/api/orders', { token: pharmaAdminToken });
    assert.equal(primaryList.status, 200);
    assert.equal(primaryList.body.total, 1);
  });

  test('system version requires sign-in and exposes build metadata without unauthenticated leaks', async () => {
    assert.equal((await apiCall(primaryServer.origin, '/api/system/version')).status, 401);
    const signed = await apiCall(primaryServer.origin, '/api/system/version', { token: pharmaViewerToken });
    assert.equal(signed.status, 200);
    assert.equal(signed.headers.get('cache-control'), 'private, no-store');
    assert.equal(signed.body.version, EXPECTED_VERSION);
    assert.match(signed.body.revision, /^[0-9a-f]{40}$/);
  });

  test('standard role hierarchy enforces agent, manager, and admin boundaries on orders and workspace settings', async () => {
    // Viewer cannot read orders/settlement/customers/products/members
    for (const route of ['/api/orders', '/api/orders/1', '/api/orders/stats', '/api/shipments', '/api/orders/1/settlement', '/api/customers', '/api/products', '/api/workspace/members']) {
      assert.equal((await apiCall(primaryServer.origin, route, { token: pharmaViewerToken })).status, 403, `viewer should be 403 on ${route}`);
    }

    // Standard agent can read/create orders and view settlement, but cannot delete orders or create suppliers
    assert.equal((await apiCall(primaryServer.origin, '/api/orders/1', { token: pharmaAgentToken })).status, 200);
    assert.equal((await apiCall(primaryServer.origin, '/api/orders/1/settlement', { token: pharmaAgentToken })).status, 200);
    const agentOrder = await apiCall(primaryServer.origin, '/api/orders', {
      method: 'POST',
      token: pharmaAgentToken,
      body: { customerName: 'Agent Created', items: [{ productName: 'Sample Kit', quantity: 1, unitPrice: 5000 }] },
    });
    assert.equal(agentOrder.status, 201);
    assert.equal((await apiCall(primaryServer.origin, `/api/orders/${agentOrder.body.id}`, { method: 'DELETE', token: pharmaAgentToken })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/suppliers', { method: 'POST', token: pharmaAgentToken, body: { name: 'Denied Supplier' } })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/system/status', { token: pharmaAgentToken })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/workspace/live-owner', { token: pharmaAgentToken })).status, 403);

    // Manager can manage suppliers, system status, and delete orders, but cannot read admin-only live-owner
    assert.equal((await apiCall(primaryServer.origin, '/api/system/status', { token: pharmaManagerToken })).status, 200);
    assert.equal((await apiCall(primaryServer.origin, '/api/suppliers', { method: 'POST', token: pharmaManagerToken, body: { name: 'Manager Supplier' } })).status, 201);
    assert.equal((await apiCall(primaryServer.origin, `/api/orders/${agentOrder.body.id}`, { method: 'DELETE', token: pharmaManagerToken })).status, 200);
    assert.equal((await apiCall(primaryServer.origin, '/api/workspace/live-owner', { token: pharmaManagerToken })).status, 403);

    // Admin can access admin-only live-owner
    assert.equal((await apiCall(primaryServer.origin, '/api/workspace/live-owner', { token: pharmaAdminToken })).status, 200);
  });
});

describe('QA Gate: Scoped partner viewer & private sales isolation on real migrated SQLite', () => {
  let tempDir;
  let dbPath;
  let server;
  let scopedOrderId;
  let otherOrderId;
  let scopedShipmentId;
  let leadAId;
  let leadBId;

  const partnerAdminClaimToken = signClerkJwt({ sub: 'user_partner', orgId: 'org_pharma', orgRole: 'org:admin' });
  const agentAToken = signClerkJwt({ sub: 'user_agent_a', orgId: 'org_pharma', orgRole: 'org:member' });
  const ordinaryViewerToken = signClerkJwt({ sub: 'user_viewer', orgId: 'org_pharma', orgRole: 'org:viewer' });

  before(async () => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'outboundos-qa-roles-'));
    dbPath = path.join(tempDir, 'roles.db');
    migrateDisposableDb(dbPath);

    const db = createPrismaClient(`file:${dbPath}`);
    try {
      const partnerSupplier = await db.supplier.create({ data: { name: 'Partner Supplier' } });
      const otherSupplier = await db.supplier.create({ data: { name: 'Internal Supplier' } });

      await db.webhookSource.createMany({
        data: [
          {
            source: 'partner_goodwill',
            name: 'Partner Goodwill Feed',
            apiKey: 'qa-synthetic-key-1',
            importSupplierId: partnerSupplier.id,
          },
          {
            source: 'internal_web',
            name: 'Internal Web Feed',
            apiKey: 'qa-synthetic-key-2',
            importSupplierId: otherSupplier.id,
          },
        ],
      });

      await db.workspaceMember.createMany({
        data: [
          {
            key: 'clerk:org_pharma:user_agent_a',
            provider: 'clerk',
            externalId: 'user_agent_a',
            orgId: 'org_pharma',
            name: 'Synthetic Agent A',
            email: 'agenta@example.test',
            role: 'agent',
            lastVerifiedAt: new Date(),
          },
          {
            key: 'clerk:org_pharma:user_agent_b',
            provider: 'clerk',
            externalId: 'user_agent_b',
            orgId: 'org_pharma',
            name: 'Synthetic Agent B',
            email: 'agentb@example.test',
            role: 'agent',
            lastVerifiedAt: new Date(),
          },
        ],
      });

      const leadA = await db.lead.create({
        data: {
          name: 'Scoped Partner Lead',
          mobile: '+12025550201',
          email: 'scoped@example.test',
          source: 'partner_goodwill',
          originSupplierId: partnerSupplier.id,
          assignedMemberKey: 'clerk:org_pharma:user_agent_a',
        },
      });
      const leadB = await db.lead.create({
        data: {
          name: 'Unscoped Internal Lead',
          mobile: '+12025550202',
          email: 'internal@example.test',
          source: 'internal_web',
          originSupplierId: otherSupplier.id,
          assignedMemberKey: 'clerk:org_pharma:user_agent_b',
        },
      });
      leadAId = leadA.id;
      leadBId = leadB.id;

      const scopedOrder = await db.salesOrder.create({
        data: {
          leadId: leadA.id,
          originSupplierId: partnerSupplier.id,
          orderNumber: 'SO2627-1001',
          status: 'confirmed',
          customerName: 'Partner Scoped Customer',
          currency: 'USD',
          subtotal: 12000,
          total: 12000,
        },
      });
      const otherOrder = await db.salesOrder.create({
        data: {
          leadId: leadB.id,
          originSupplierId: otherSupplier.id,
          orderNumber: 'SO2627-1002',
          status: 'confirmed',
          customerName: 'Internal Only Customer',
          currency: 'USD',
          subtotal: 88000,
          total: 88000,
        },
      });
      scopedOrderId = scopedOrder.id;
      otherOrderId = otherOrder.id;

      const s1 = await db.shipment.create({
        data: { orderId: scopedOrder.id, carrier: 'dhl', trackingNumber: 'PARTNER-TRK-1', status: 'in_transit' },
      });
      await db.shipment.create({
        data: { orderId: otherOrder.id, carrier: 'fedex', trackingNumber: 'INTERNAL-TRK-2', status: 'in_transit' },
      });
      scopedShipmentId = s1.id;

      await db.customer.create({ data: { name: 'Confidential Customer', email: 'conf@example.test' } });
      await db.product.create({ data: { name: 'Confidential Product', sellCurrency: 'USD' } });
    } finally {
      await db.$disconnect();
    }

    server = await startWorkspaceProcess({
      DATABASE_URL: `file:${dbPath}`,
      CLERK_ORGANIZATION_ID: 'org_pharma',
      OUTBOUNDOS_PARTNER_VIEWERS: JSON.stringify({ user_partner: 'partner_goodwill' }),
      OUTBOUNDOS_AGENT_INBOUND_SINCE: '2026-01-01T00:00:00.000Z',
    });
  });

  after(async () => {
    await server?.stop();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  test('partner viewer mapping caps role to viewer and blocks SSE stream access', async () => {
    const env = {
      CLERK_ORGANIZATION_ID: 'org_pharma',
      OUTBOUNDOS_PARTNER_VIEWERS: JSON.stringify({ user_partner: 'partner_goodwill' }),
    };
    assert.equal(workspaceRoleForMember('org:admin', 'user_partner', 'org_pharma', env), 'viewer');
    assert.deepEqual(
      clerkWorkspaceIdentity({ userId: 'user_partner', orgId: 'org_pharma', orgRole: 'org:admin' }, env),
      { userId: 'user_partner', orgId: 'org_pharma', role: 'viewer' },
    );
    assert.equal(isPartnerViewer('user_partner', 'org_pharma', env), true);
    assert.deepEqual(
      clerkSessionIdentity({ sub: 'user_partner', org_id: 'org_pharma', org_role: 'org:admin' }, env),
      { userId: 'user_partner', orgId: 'org_pharma', role: 'viewer' },
    );

    const before = {
      key: process.env.CLERK_SECRET_KEY,
      org: process.env.CLERK_ORGANIZATION_ID,
      partners: process.env.OUTBOUNDOS_PARTNER_VIEWERS,
    };
    Object.assign(process.env, {
      CLERK_SECRET_KEY,
      CLERK_ORGANIZATION_ID: 'org_pharma',
      OUTBOUNDOS_PARTNER_VIEWERS: env.OUTBOUNDOS_PARTNER_VIEWERS,
    });
    try {
      // verifyStreamSession uses symmetric/secret Clerk verification; invalid/partner sessions fail closed
      assert.equal(await verifyStreamSession(partnerAdminClaimToken), null);
    } finally {
      for (const [k, v] of [
        ['CLERK_SECRET_KEY', before.key],
        ['CLERK_ORGANIZATION_ID', before.org],
        ['OUTBOUNDOS_PARTNER_VIEWERS', before.partners],
      ]) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    const me = await apiCall(server.origin, '/api/auth/me', { token: partnerAdminClaimToken });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.role, 'viewer');
  });

  test('partner viewer sees only supplier-scoped orders, shipments, and leads with zero mutation or settlement leakage', async () => {
    const orders = await apiCall(server.origin, '/api/orders', { token: partnerAdminClaimToken });
    assert.equal(orders.status, 200);
    assert.equal(orders.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(orders.body.data.map(o => o.id), [scopedOrderId]);
    assert.equal(orders.body.total, 1);

    const stats = await apiCall(server.origin, '/api/orders/stats', { token: partnerAdminClaimToken });
    assert.equal(stats.status, 200);
    assert.equal(stats.body.orderCount, 1);
    assert.equal(stats.body.totalRevenue, 12000);

    const allowedDetail = await apiCall(server.origin, `/api/orders/${scopedOrderId}`, { token: partnerAdminClaimToken });
    assert.equal(allowedDetail.status, 200);
    assert.equal(allowedDetail.body.customerName, 'Partner Scoped Customer');

    const crossSupplierDetail = await apiCall(server.origin, `/api/orders/${otherOrderId}`, { token: partnerAdminClaimToken });
    assert.equal(crossSupplierDetail.status, 404);

    const shipments = await apiCall(server.origin, '/api/shipments', { token: partnerAdminClaimToken });
    assert.equal(shipments.status, 200);
    assert.deepEqual(shipments.body.data.map(s => s.trackingNumber), ['PARTNER-TRK-1']);

    const leads = await apiCall(server.origin, '/api/leads', { token: partnerAdminClaimToken });
    assert.equal(leads.status, 200);
    assert.deepEqual(leads.body.leads.map(l => l.id), [leadAId]);
    assert.equal((await apiCall(server.origin, `/api/leads/${leadBId}`, { token: partnerAdminClaimToken })).status, 404);

    for (const [method, route, body] of [
      ['POST', '/api/orders', { customerName: 'Blocked' }],
      ['PATCH', `/api/orders/${scopedOrderId}`, { status: 'cancelled' }],
      ['DELETE', `/api/orders/${scopedOrderId}`, undefined],
      ['POST', `/api/orders/${scopedOrderId}/shipments`, { carrier: 'dhl' }],
      ['PATCH', `/api/shipments/${scopedShipmentId}`, { status: 'delivered' }],
      ['GET', '/api/customers', undefined],
      ['GET', '/api/products', undefined],
      ['GET', `/api/orders/${scopedOrderId}/settlement`, undefined],
      ['GET', '/api/payment-methods', undefined],
      ['GET', '/api/suppliers', undefined],
      ['GET', '/api/workspace/members', undefined],
    ]) {
      const denied = await apiCall(server.origin, route, { method, token: partnerAdminClaimToken, body });
      assert.equal(denied.status, 403, `Expected partner viewer 403 on ${method} ${route}, got ${denied.status}`);
    }
  });

  test('ordinary viewer cannot bypass into orders even when partner viewer is configured on the instance', async () => {
    assert.equal((await apiCall(server.origin, '/api/orders', { token: ordinaryViewerToken })).status, 403);
    assert.equal((await apiCall(server.origin, `/api/orders/${scopedOrderId}`, { token: ordinaryViewerToken })).status, 403);
    assert.equal((await apiCall(server.origin, '/api/shipments', { token: ordinaryViewerToken })).status, 403);
  });

  test('private sales agent can read owned lead only and is isolated from unowned leads and orders', async () => {
    const list = await apiCall(server.origin, '/api/leads', { token: agentAToken });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.leads.map(l => l.id), [leadAId]);
    assert.equal((await apiCall(server.origin, `/api/leads/${leadAId}`, { token: agentAToken })).status, 200);
    assert.equal((await apiCall(server.origin, `/api/leads/${leadBId}`, { token: agentAToken })).status, 404);
    assert.equal((await apiCall(server.origin, '/api/orders', { token: agentAToken })).status, 403);
  });
});

describe('QA Gate: Frontend capability, workspace routing, login-return, and session-cache isolation', () => {
  test('role-shell capability matrix keeps orders/commerce/settings isolated by role', () => {
    assert.equal(ROLE_PAGE_CAPABILITIES.viewer.includes('page.orders'), false);
    assert.equal(ROLE_PAGE_CAPABILITIES.viewer.includes('page.settings'), false);
    assert.equal(ROLE_PAGE_CAPABILITIES.agent.includes('page.orders'), true);
    assert.equal(ROLE_PAGE_CAPABILITIES.agent.includes('page.revenue'), false);
    assert.equal(ROLE_PAGE_CAPABILITIES.manager.includes('page.revenue'), true);
    assert.equal(ROLE_PAGE_CAPABILITIES.manager.includes('page.team'), false);

    assert.equal(resolveCapabilityForPath('/orders'), 'page.orders');
    assert.equal(resolveCapabilityForPath('/settings'), 'page.settings');

    const viewerHasCap = cap => ROLE_PAGE_CAPABILITIES.viewer.includes(cap);
    assert.equal(getFirstAccessibleRoute('viewer', viewerHasCap), '/overview');
  });

  test('workspaceHome drops record-specific paths and preserves top-level mobile tabs', () => {
    assert.equal(workspaceHome('voyd', true, '/m/inbox'), '/w/voyd/m/inbox');
    assert.equal(workspaceHome('voyd', true, '/m/leads'), '/w/voyd/m/leads');
    assert.equal(workspaceHome('primary', true, '/m/tasks'), '/m/tasks');
    for (const deep of ['/m/leads/15', '/m/inbox?leadId=15', '/m/delivery']) {
      assert.equal(workspaceHome('voyd', true, deep), '/w/voyd/m/inbox');
    }
  });

  test('bindSessionCache clears on workspace/user switch, role downgrade, and sign-out only', () => {
    let listener;
    let clears = 0;
    const unbind = bindSessionCache(
      { subscribe(fn) { listener = fn; return () => {}; } },
      { clear() { clears++; } },
    );
    const base = { dashboardScope: 'clerk:org_pharma:user_1', user: { role: 'admin' } };
    listener({ ...base }, base);
    assert.equal(clears, 0);
    listener({ ...base, dashboardScope: 'clerk:org_voyd:user_1' }, base);
    listener({ ...base, dashboardScope: 'clerk:org_pharma:user_2' }, base);
    listener({ ...base, user: { role: 'viewer' } }, base);
    listener({ dashboardScope: 'signed-out', user: null }, base);
    assert.equal(clears, 4);
    unbind();
  });

  test('loginReturnPath keeps safe internal mobile links and rejects external redirects', () => {
    assert.equal(loginReturnPath({ pathname: '/m/leads', search: '?leadId=42' }), '/m/leads?leadId=42');
    for (const bad of ['//evil.example.test', 'https://evil.example.test', '/\\evil.example.test', '/login', '']) {
      assert.equal(loginReturnPath({ pathname: bad }), null);
    }
  });
});
