import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { markVerifiedMcpActor } from '../src/auth/verifiedMcpActor.js';
import { registerBuiltinMail } from '../src/routes/builtinMail.js';
import { builtinMailConfig, checkBuiltinMail } from '../src/services/builtinMail.js';

const hostname = 'mail.example.test';
const ip = '8.8.4.4'; // Public-shaped fixture only. DNS, TCP and health requests are injected.
const env = {
  BUILTIN_MAIL_ENABLED: 'true', BUILTIN_MAIL_HOSTNAME: ' Mail.Example.Test. ',
  BUILTIN_MAIL_PUBLIC_IP: ip, BUILTIN_MAIL_BOOTSTRAP_SECRET: '0123456789abcdef' + randomBytes(24).toString('hex'),
  LEAD_SYNC_ENCRYPTION_KEY: randomBytes(32).toString('hex'), BUILTIN_MAIL_DNSBL: 'true',
};
const dnsError = code => Object.assign(new Error('private upstream diagnostic'), { code });

async function inspect(settings = {}, { a = [ip], ptr = [hostname + '.'], list, probe, http = 200, tcp = true, detected = ip, ipStatus = 200 } = {}) {
  const calls = [];
  const dns = {
    async resolve4(name) {
      calls.push(name);
      if (name === hostname) return a;
      if (name.startsWith('2.0.0.127.')) return probe ? probe(name) : ['127.0.0.2'];
      if (list) return list(name);
      throw dnsError('ENOTFOUND');
    },
    async reverse(address) { calls.push('PTR ' + address); return ptr; },
  };
  const checks = await checkBuiltinMail(builtinMailConfig({ ...env, ...settings }), {
    dns,
    async request(url, options) {
      calls.push([url, options.redirect]);
      if (url === 'https://api.ipify.org/') return new Response(detected, { status: ipStatus });
      if (!http) throw dnsError('ECONNREFUSED');
      return new Response(null, { status: http });
    },
    async connect() { calls.push('TCP'); return tcp; },
  });
  assert.doesNotMatch(JSON.stringify(checks), /private upstream diagnostic|[a-f0-9]{64}/);
  return { calls, status: Object.fromEntries(checks.map(row => [row.label, row.status])) };
}

test('mail setup requires explicit opt-in and a dedicated runtime', () => {
  assert.equal(builtinMailConfig({}), null);
  assert.equal(builtinMailConfig({ ...env, BUILTIN_MAIL_ENABLED: '1' }), null);
  assert.equal(builtinMailConfig({ ...env, OUTBOUNDOS_WORKSPACES: '["other"]' }), null);
  assert.equal(builtinMailConfig(env).hostname, hostname);
  assert.equal(builtinMailConfig(env).configured, true);
  assert.equal(builtinMailConfig({ ...env, BUILTIN_MAIL_BOOTSTRAP_SECRET: 'a'.repeat(64) }).configured, false);
  assert.equal(builtinMailConfig({ ...env, LEAD_SYNC_ENCRYPTION_KEY: env.BUILTIN_MAIL_BOOTSTRAP_SECRET }).configured, false);
  assert.equal(builtinMailConfig({ ...env, BUILTIN_MAIL_BOOTSTRAP_SECRET: 'short' }).configured, false);
  assert.equal(builtinMailConfig({ ...env, LEAD_SYNC_ENCRYPTION_KEY: '' }).configured, false);
});

test('invalid host or non-public IPv4 prevents public DNS and port checks', async () => {
  for (const address of [undefined, 'bad', '::1', '10.2.0.1', '172.16.8.1', '192.168.1.3', '100.64.1.4',
    '127.0.0.1', '169.254.169.254', '0.0.0.0', '192.0.2.3', '198.18.0.2', '224.0.0.2', '255.255.255.255']) {
    assert.equal(builtinMailConfig({ ...env, BUILTIN_MAIL_PUBLIC_IP: address }).ip, null);
  }
  for (const settings of [{ BUILTIN_MAIL_PUBLIC_IP: '127.0.0.1' }, { BUILTIN_MAIL_HOSTNAME: 'https://outside.example.test' }]) {
    const { calls, status } = await inspect(settings);
    assert.equal(status['Public address'], 'fail');
    assert.deepEqual(calls, [['http://mail:8080/healthz/live', 'error']]);
  }
});

test('incomplete setup stays local and rejects unknown or mismatched public addresses', async () => {
  const missing = await inspect({ BUILTIN_MAIL_BOOTSTRAP_SECRET: '' });
  assert.equal(missing.status['Setup credentials'], 'fail');
  assert.deepEqual(missing.calls, [['http://mail:8080/healthz/live', 'error']]);
  for (const options of [{ detected: '' }, { detected: '10.0.0.2' }, { detected: 'bad' }, { ipStatus: 503 }]) {
    const { status } = await inspect({}, options);
    assert.equal(status['Public address'], 'unknown');
  }
  const mismatch = await inspect({}, { detected: '8.8.8.8' });
  assert.equal(mismatch.status['Public address'], 'fail');
  assert.ok(mismatch.calls.some(call => call[0] === 'https://api.ipify.org/' && call[1] === 'error'));
});

test('health is private, PTR must resolve forward and inbound reachability stays unproven', async () => {
  const { calls, status } = await inspect({}, { ptr: ['MAIL.EXAMPLE.TEST.'] });
  assert.deepEqual(calls[0], ['http://mail:8080/healthz/live', 'error']);
  assert.ok(calls.includes('PTR ' + ip));
  assert.ok(calls.includes('4.4.8.8.zen.spamhaus.org'));
  assert.ok(calls.includes('4.4.8.8.b.barracudacentral.org'));
  assert.deepEqual(status, { 'Setup credentials': 'pass', Stalwart: 'pass', 'Public address': 'pass',
    'Reverse DNS': 'pass', 'Outbound port 25': 'pass', 'Inbound port 25': 'unknown',
    'Spamhaus ZEN': 'pass', Barracuda: 'pass' });
  const failure = await inspect({}, { a: ['8.8.8.8'], http: 503, tcp: false });
  for (const label of ['Stalwart', 'Public address', 'Reverse DNS', 'Outbound port 25']) {
    assert.equal(failure.status[label], 'fail', label);
  }
  const missing = await inspect({}, { a: [ip, '8.8.8.8'], ptr: [], http: null });
  assert.equal(missing.status['Public address'], 'fail');
  assert.equal(missing.status['Reverse DNS'], 'fail');
  assert.equal(missing.status.Stalwart, 'unknown');
});

test('blocklist results distinguish listings, access errors and failed control queries', async () => {
  const listed = await inspect({}, { list: name => name.endsWith('spamhaus.org') ? ['127.0.0.10'] : ['127.0.0.2'] });
  assert.equal(listed.status['Spamhaus ZEN'], 'fail');
  assert.equal(listed.status.Barracuda, 'fail');
  for (const options of [
    { list: () => ['127.255.255.254'] },
    { list: () => { throw dnsError('EREFUSED'); } },
    { probe: () => { throw dnsError('ENOTFOUND'); } },
    { probe: () => ['127.0.0.9'] },
  ]) {
    const result = await inspect({}, options);
    assert.equal(result.status['Spamhaus ZEN'], 'unknown');
    assert.equal(result.status.Barracuda, 'unknown');
    if (options.probe) assert.ok(!result.calls.some(call => String(call).startsWith('4.4.8.8.')));
  }
  const disabled = await inspect({ BUILTIN_MAIL_DNSBL: 'false' });
  assert.ok(!disabled.calls.some(call => String(call).endsWith('.org')));
  assert.equal(disabled.status['Spamhaus ZEN'], 'unknown');
  assert.equal(disabled.status.Barracuda, 'unknown');
});

// A real loopback router exercises both role middleware and request limits.
// Each fixture owns one in-memory preference and a simulated health service.
async function runtime(t, settings = {}) {
  const app = express();
  app.use(express.json());
  const state = { checks: 0, reads: 0, writes: 0, value: null };
  const db = { systemConfig: {
    async findUnique() { state.reads++; return state.value; },
    async upsert({ create }) { state.writes++; state.value = create; },
  } };
  const admin = { id: 'user', orgId: 'org-a', role: 'admin' };
  const requireRole = role => {
    assert.equal(role, 'admin');
    return (req, res, next) => {
      if (!state.user) return res.sendStatus(401);
      if (state.user.role !== role) return res.sendStatus(403);
      req.user = state.user;
      next();
    };
  };
  registerBuiltinMail(app, requireRole, {
    db, env: { ...env, CLERK_ORGANIZATION_ID: 'org-a', ...settings },
    check: async config => {
      state.checks++;
      if (state.fail) throw new Error('private upstream diagnostic');
      return [{ label: 'Stalwart', status: config.configured ? 'pass' : 'fail' }];
    },
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/email/builtin';
  async function request(body, status = 200, user = admin) {
    state.user = user;
    const response = await fetch(url, body === undefined ? {} : {
      method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(response.status, status);
    const text = await response.text();
    assert.doesNotMatch(text, /private upstream diagnostic|[a-f0-9]{64}/);
    if (status === 200) assert.equal(response.headers.get('cache-control'), 'private, no-store');
    if (response.headers.get('content-type')?.includes('application/json')) return JSON.parse(text);
  }
  return { admin, state, request };
}

test('profile off does no checks or database access, even on a direct write', async t => {
  const { request, state } = await runtime(t, { BUILTIN_MAIL_ENABLED: 'false' });
  assert.deepEqual(await request(), { available: false });
  await request({ enabled: true }, 404);
  assert.equal(state.checks + state.reads + state.writes, 0);
});

test('only the pinned workspace administrator can read or update setup', async t => {
  const { request, state, admin } = await runtime(t);
  for (const body of [undefined, { enabled: true }]) {
    await request(body, 401, null);
    for (const user of [{ ...admin, role: 'manager' }, { ...admin, orgId: 'org-b' }, { ...admin, id: 'mcp-service' },
      markVerifiedMcpActor({ ...admin })]) await request(body, 403, user);
  }
  assert.equal(state.checks + state.reads + state.writes, 0);
});

test('unpinned installations admit only local sessions', async t => {
  const { admin, request, state } = await runtime(t, { CLERK_ORGANIZATION_ID: '' });
  await request({ enabled: true }, 403);
  await request(undefined, 403, { ...admin, orgId: undefined });
  assert.equal(state.checks + state.reads + state.writes, 0);
  assert.equal((await request(undefined, 200, { ...admin, orgId: 'local' })).enabled, false);
});

test('toggle persists per workspace, rejects extra fields and stops checks when disabled', async t => {
  const a = await runtime(t);
  const b = await runtime(t, { CLERK_ORGANIZATION_ID: 'org-b' });
  assert.equal((await a.request()).enabled, false);
  await a.request({ enabled: 'true' }, 400);
  await a.request({ enabled: true, hostname: 'outside.example.test' }, 400);
  assert.equal(a.state.checks + a.state.writes, 0);
  const setup = await a.request({ enabled: true });
  assert.equal(setup.hostname, hostname);
  assert.equal(setup.ip, ip);
  assert.deepEqual(await a.request(), setup);
  assert.equal((await b.request(undefined, 200, { ...b.admin, orgId: 'org-b' })).enabled, false);
  assert.equal(b.state.checks, 0);
  assert.equal((await a.request({ enabled: false })).enabled, false);
  assert.equal((await a.request()).enabled, false);
  assert.equal(a.state.checks, 2);
});

test('health errors are redacted and repeated checks are limited per admin', async t => {
  const { request, admin, state } = await runtime(t);
  state.fail = true;
  const failure = await request({ enabled: true }, 503);
  assert.ok(failure.error);
  state.fail = false;
  for (let i = 0; i < 7; i++) await request();
  await request(undefined, 429);
  await request(undefined, 200, { ...admin, id: 'other' });
});
