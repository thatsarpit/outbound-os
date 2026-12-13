import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { createPrismaClient } from '../src/utils/createPrismaClient.js';
import { workspaceHome } from '../web/src/lib/workspace-path.ts';
import {
  ROLE_PAGE_CAPABILITIES,
  getFirstAccessibleRoute,
  resolveCapabilityForPath,
} from '../web/src/lib/role-shell.ts';
import { loginReturnPath } from '../web/src/lib/login-return.ts';

/**
 * Post-integration acceptance suite for the OutboundOS pivot patches:
 *   1) Capability announcement patch (`GET /api/system/version?capabilities=1`)
 *   2) Mobile Orders read-only list/detail + workspace-switch + capability patch
 *
 * Run against the integrated checkout before release sign-off:
 *   node --test qa/pivot-acceptance.test.js
 */

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER_SCRIPT = path.join(ROOT_DIR, 'qa', 'fixtures', 'real-workspace-process.mjs');
const PRISMA_BIN = path.join(ROOT_DIR, 'node_modules', '.bin', 'prisma');
const EXPECTED_VERSION = readFileSync(path.join(ROOT_DIR, 'VERSION'), 'utf8').trim();

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CLERK_JWT_KEY = publicKey.export({ type: 'spki', format: 'pem' });
const CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from('clerk.example.test$').toString('base64')}`;
const CLERK_SECRET_KEY = 'sk_test_synthetic-pivot-acceptance-fixture';

function signClerkJwt({ sub = 'user_qa', orgId = 'org_pharma', orgRole = 'org:admin' } = {}) {
  return jwt.sign(
    {
      sid: `sess_${sub}`,
      sub,
      org_id: orgId,
      org_role: orgRole,
      iss: 'https://clerk.example.test',
    },
    privateKey,
    { algorithm: 'RS256', keyid: 'qa_accept_1', expiresIn: '10m' },
  );
}

function migrateDisposableDb(dbPath) {
  execFileSync(PRISMA_BIN, ['migrate', 'deploy'], {
    cwd: ROOT_DIR,
    env: { ...process.env, DATABASE_URL: `file:${dbPath}`, RUST_LOG: 'debug' },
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
      JWT_SECRET: 'qa-acceptance-jwt-secret-not-for-production-use-1234',
      LEAD_SYNC_ENCRYPTION_KEY: 'qa-acceptance-enc-key-not-for-production-use-1234',
      EMAIL_VERIFICATION_ENABLED: 'false',
      RUNTIME_RECOVERY_ENABLED: 'false',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdoutBuffer = '';
  let stderrBuffer = '';
  const origin = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Acceptance server timed out.\nstdout:\n${stdoutBuffer}\nstderr:\n${stderrBuffer}`));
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
    child.stderr.on('data', (chunk) => { stderrBuffer += chunk.toString('utf8'); });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Acceptance server exited early (${code}).\n${stderrBuffer}`));
    });
  });

  return {
    origin,
    async stop() {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
        child.once('exit', () => { clearTimeout(timer); resolve(); });
      });
    },
  };
}

let ipCounter = 10;
async function apiCall(origin, route, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${origin}${route}`, {
    method,
    headers: {
      'X-Forwarded-For': `198.51.100.${(ipCounter++ % 200) + 1}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: response.status, headers: response.headers, body: json };
}

describe('Pivot Acceptance: Capability patch & Mobile Orders backend contract', () => {
  let tempDir;
  let primaryServer;
  let secondaryServer;
  let singleServer;

  const pharmaViewerToken = signClerkJwt({ sub: 'user_viewer', orgId: 'org_pharma', orgRole: 'org:viewer' });
  const pharmaAgentToken = signClerkJwt({ sub: 'user_agent', orgId: 'org_pharma', orgRole: 'org:member' });
  const partnerToken = signClerkJwt({ sub: 'user_partner', orgId: 'org_pharma', orgRole: 'org:admin' });
  const voydAgentToken = signClerkJwt({ sub: 'user_voyd', orgId: 'org_voyd', orgRole: 'org:member' });

  before(async () => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'outboundos-qa-accept-'));
    const primaryDbPath = path.join(tempDir, 'primary.db');
    const secondaryDbPath = path.join(tempDir, 'secondary.db');
    const singleDbPath = path.join(tempDir, 'single.db');
    migrateDisposableDb(primaryDbPath);
    migrateDisposableDb(secondaryDbPath);
    migrateDisposableDb(singleDbPath);

    const primaryDb = createPrismaClient(`file:${primaryDbPath}`);
    const secondaryDb = createPrismaClient(`file:${secondaryDbPath}`);
    try {
      const sPartner = await primaryDb.supplier.create({ data: { name: 'Scoped Supplier' } });
      const sOther = await primaryDb.supplier.create({ data: { name: 'Internal Supplier' } });
      await primaryDb.webhookSource.create({
        data: { source: 'partner_goodwill', name: 'Partner Feed', apiKey: 'qa-key-1', importSupplierId: sPartner.id },
      });
      const leadScoped = await primaryDb.lead.create({
        data: { name: 'Scoped Lead', mobile: '+12025550301', source: 'partner_goodwill', originSupplierId: sPartner.id },
      });
      const leadOther = await primaryDb.lead.create({
        data: { name: 'Other Lead', mobile: '+12025550302', source: 'web', originSupplierId: sOther.id },
      });
      await primaryDb.salesOrder.create({
        data: { id: 1, leadId: leadScoped.id, originSupplierId: sPartner.id, orderNumber: 'SO2627-0001', status: 'confirmed', customerName: 'Primary Scoped Buyer', currency: 'USD', subtotal: 10000, total: 10000 },
      });
      await primaryDb.salesOrder.create({
        data: { id: 2, leadId: leadOther.id, originSupplierId: sOther.id, orderNumber: 'SO2627-0002', status: 'confirmed', customerName: 'Primary Internal Buyer', currency: 'USD', subtotal: 20000, total: 20000 },
      });

      const voydLead = await secondaryDb.lead.create({
        data: { name: 'Voyd Lead', mobile: '+12025550303', source: 'web' },
      });
      await secondaryDb.salesOrder.create({
        data: { id: 1, leadId: voydLead.id, orderNumber: 'SO2627-9001', status: 'shipped', customerName: 'Voyd Matching ID Buyer', currency: 'EUR', subtotal: 30000, total: 30000 },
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
      OUTBOUNDOS_PARTNER_VIEWERS: JSON.stringify({ user_partner: 'partner_goodwill' }),
      OUTBOUNDOS_WORKSPACES: JSON.stringify([
        { id: 'voyd', name: 'Voyd Services', organizationId: 'org_voyd', origin: secondaryServer.origin },
      ]),
    });

    singleServer = await startWorkspaceProcess({
      DATABASE_URL: `file:${singleDbPath}`,
      CLERK_ORGANIZATION_ID: 'org_pharma',
    });
  });

  after(async () => {
    await primaryServer?.stop();
    await secondaryServer?.stop();
    await singleServer?.stop();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  test('system/version preserves legacy shape and returns capabilities only when capabilities=1', async () => {
    assert.equal((await apiCall(primaryServer.origin, '/api/system/version?capabilities=1')).status, 401);

    const legacy = await apiCall(primaryServer.origin, '/api/system/version', { token: pharmaViewerToken });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.body.version, EXPECTED_VERSION);
    assert.equal('capabilities' in legacy.body, false, 'legacy /system/version response must omit capabilities');

    const withWorkspaces = await apiCall(primaryServer.origin, '/api/system/version?capabilities=1', { token: pharmaViewerToken });
    assert.equal(withWorkspaces.status, 200);
    assert.equal(withWorkspaces.headers.get('cache-control'), 'private, no-store');
    assert.ok(Array.isArray(withWorkspaces.body.capabilities), 'capabilities=1 must return a capabilities array');
    assert.ok(withWorkspaces.body.capabilities.includes('auth.clerk.v1'), 'auth.clerk.v1 capability must be advertised');
    assert.ok(withWorkspaces.body.capabilities.includes('orders.v1'), 'orders.v1 capability must be advertised');
    assert.ok(withWorkspaces.body.capabilities.includes('workspaces.v1'), 'workspaces.v1 must be advertised when workspaces are configured');

    const withoutWorkspaces = await apiCall(singleServer.origin, '/api/system/version?capabilities=1', { token: pharmaViewerToken });
    assert.equal(withoutWorkspaces.status, 200);
    assert.ok(Array.isArray(withoutWorkspaces.body.capabilities));
    assert.equal(withoutWorkspaces.body.capabilities.includes('workspaces.v1'), false, 'workspaces.v1 must not be advertised when unconfigured');
  });

  test('Mobile Orders API keeps matching Order IDs workspace-isolated and enforces viewer vs partner-viewer scope', async () => {
    const primaryOrder = await apiCall(primaryServer.origin, '/api/orders/1', { token: pharmaAgentToken });
    assert.equal(primaryOrder.status, 200);
    assert.equal(primaryOrder.body.customerName, 'Primary Scoped Buyer');

    const voydOrder = await apiCall(primaryServer.origin, '/api/workspaces/voyd/orders/1', { token: voydAgentToken });
    assert.equal(voydOrder.status, 200);
    assert.equal(voydOrder.body.customerName, 'Voyd Matching ID Buyer');

    // Ordinary viewer denied
    assert.equal((await apiCall(primaryServer.origin, '/api/orders', { token: pharmaViewerToken })).status, 403);
    assert.equal((await apiCall(primaryServer.origin, '/api/orders/1', { token: pharmaViewerToken })).status, 403);

    // Scoped partner viewer allowed on Order 1, 404 on Order 2, 403 on mutations
    assert.equal((await apiCall(primaryServer.origin, '/api/orders/1', { token: partnerToken })).status, 200);
    assert.equal((await apiCall(primaryServer.origin, '/api/orders/2', { token: partnerToken })).status, 404);
    assert.equal((await apiCall(primaryServer.origin, '/api/orders', { method: 'POST', token: partnerToken, body: { customerName: 'Denied' } })).status, 403);
  });
});

describe('Pivot Acceptance: Mobile Orders frontend routing, capability guard, and demo contract', () => {
  test('role-shell guards /m/orders and /m/orders/:orderId with page.orders capability', () => {
    assert.equal(resolveCapabilityForPath('/m/orders'), 'page.orders');
    assert.equal(resolveCapabilityForPath('/m/orders/42'), 'page.orders');
    assert.equal(ROLE_PAGE_CAPABILITIES.viewer.includes('page.orders'), false);
    assert.equal(ROLE_PAGE_CAPABILITIES.agent.includes('page.orders'), true);
    assert.equal(
      getFirstAccessibleRoute('viewer', cap => ROLE_PAGE_CAPABILITIES.viewer.includes(cap)),
      '/overview',
    );
  });

  test('workspaceHome preserves /m/orders list and drops source orderId when switching workspaces', () => {
    assert.equal(workspaceHome('voyd', true, '/m/orders'), '/w/voyd/m/orders');
    assert.equal(workspaceHome('primary', true, '/m/orders'), '/m/orders');
    assert.equal(workspaceHome('voyd', true, '/m/orders/42'), '/w/voyd/m/orders');
    assert.equal(workspaceHome('primary', true, '/m/orders/42'), '/m/orders');
  });

  test('loginReturnPath restores direct /m/orders links while rejecting external redirects', () => {
    assert.equal(loginReturnPath({ pathname: '/m/orders/42', search: '?status=confirmed' }), '/m/orders/42?status=confirmed');
    assert.equal(loginReturnPath({ pathname: '//evil.example.test' }), null);
  });

  test('Mobile Orders page, App route tree, MobileShell tab, and demo fixtures satisfy acceptance contract', () => {
    const mobileOrdersPath = path.join(ROOT_DIR, 'web', 'src', 'pages', 'mobile', 'orders.tsx');
    assert.equal(existsSync(mobileOrdersPath), true, 'web/src/pages/mobile/orders.tsx must exist');
    const ordersSource = readFileSync(mobileOrdersPath, 'utf8');
    assert.match(ordersSource, /export default function /);
    // Read-only mobile orders view must not invoke order/invoice/shipment writes
    assert.equal(/\.(?:create|update|delete|addItem|createInvoice|createShipment)\(/.test(ordersSource), false);

    const appSource = readFileSync(path.join(ROOT_DIR, 'web', 'src', 'App.tsx'), 'utf8');
    assert.ok(
      /path="orders\/:orderId\?"/.test(appSource) ||
        (/path="orders"/.test(appSource) && /path="orders\/:orderId"/.test(appSource)),
      'App.tsx must mount both /m/orders and /m/orders/:orderId',
    );

    const shellSource = readFileSync(path.join(ROOT_DIR, 'web', 'src', 'components', 'mobile', 'mobile-shell.tsx'), 'utf8');
    assert.match(shellSource, /to:\s*'\/m\/orders'/);
    assert.match(shellSource, /capability:\s*'page\.orders'/);

    const fixturesSource = readFileSync(path.join(ROOT_DIR, 'web', 'src', 'demo', 'fixtures.ts'), 'utf8');
    assert.match(fixturesSource, /\/api\/orders/);
    assert.match(fixturesSource, /404/);
  });
});
