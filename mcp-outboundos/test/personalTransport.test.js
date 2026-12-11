import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { MCP_READ_OPERATIONS, MCP_WRITE_OPERATIONS } from '../../shared/mcpOperations.js';

const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url));

test('personal MCP filters writes and isolates concurrent clients through operation-bound backend delegation', { timeout: 20000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'outbound-mcp-personal-transport-'));
  const controlSecret = 'obviously-fake-fixture-control-'.repeat(2);
  const backend = express();
  backend.use(express.json());
  const calls = [];
  backend.post('/api/mcp-control/:operation', async (req, res) => {
    assert.equal(req.headers.authorization, `Bearer ${controlSecret}`);
    if (req.params.operation === 'inspect') return res.json({ grantId: req.body.token.slice(-1), scope: req.body.token.endsWith('w') ? 'mcp:read mcp:write' : 'mcp:read' });
    if (req.params.operation === 'delegate') {
      if (req.body.token.endsWith('w')) {
        assert.equal(req.body.tool, 'create_campaign'); assert.equal(req.body.method, 'POST'); assert.equal(req.body.path, '/api/campaigns');
      } else {
        const paths = { system_status: '/api/system/status', list_inbox_threads: '/api/inbox/threads', list_follow_up_tasks: '/api/tasks' };
        assert.ok(Object.hasOwn(paths, req.body.tool));
        assert.equal(req.body.method, 'GET');
        assert.equal(req.body.path, paths[req.body.tool]);
      }
      await new Promise(resolve => setTimeout(resolve, req.body.token.endsWith('a') ? 25 : 2));
      return res.json({ assertion: `fixture-delegation-${req.body.token.slice(-1)}` });
    }
    res.sendStatus(404);
  });
  backend.get('/api/system/status', (req, res) => {
    calls.push(req.headers.authorization);
    res.json({ fixtureActor: req.headers.authorization.slice(-1) });
  });
  backend.get('/api/inbox/threads', (req, res) => {
    calls.push(req.headers.authorization);
    assert.equal(req.query.assignedToMe, 'true');
    res.json({ threads: [{ leadId: 2, leadName: 'Inbox fixture', unread: true }], page: 1, pages: 1, total: 1, unread: 1 });
  });
  backend.get('/api/tasks', (req, res) => {
    calls.push(req.headers.authorization);
    assert.equal(req.query.scope, 'mine');
    res.json({ tasks: [{ id: 3, leadId: 2, title: 'Fixture callback' }], page: 1, pages: 1, total: 1 });
  });
  backend.post('/api/campaigns', (req, res) => { calls.push(req.headers.authorization); res.json({ id: 7, name: req.body.name, status: 'draft' }); });
  const apiServer = backend.listen(0, '127.0.0.1');
  await once(apiServer, 'listening');
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const child = spawn(process.execPath, [serverPath], {
    cwd: directory,
    env: { PATH: process.env.PATH, NODE_ENV: 'test', PORT: String(port),
      MCP_AUTH_MODE: 'personal', MCP_PUBLIC_URL: 'https://mcp.example.test/mcp',
      MCP_DASHBOARD_ORIGIN: 'https://app.example.test', MCP_CONTROL_SECRET: controlSecret,
      BACKEND_URL: `http://127.0.0.1:${apiServer.address().port}`,
      OAUTH_STORE_PATH: path.join(directory, 'legacy.json') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', value => { logs += value; });
  child.stderr.on('data', value => { logs += value; });
  const clients = ['a', 'b', 'w'].map(id => new Client({ name: `fixture-${id}`, version: '1.0.0' }));
  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      try { ready = (await fetch(`http://127.0.0.1:${port}/healthz`)).ok; } catch { /* Listener starts asynchronously. */ }
      if (ready) break;
      if (child.exitCode !== null) throw new Error(logs);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, logs);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer mcp_personal_${['a','b','w'][index]}` } },
    }))));
    const catalogue = await clients[0].listTools();
    assert.deepEqual(catalogue.tools.map(tool => tool.name).sort(), Object.keys(MCP_READ_OPERATIONS).sort());
    assert.ok(catalogue.tools.every(tool => !['send_whatsapp', 'send_email', 'start_campaign', 'create_lead', 'system_pause_resume'].includes(tool.name)));
    const results = await Promise.all(clients.slice(0,2).map(client => client.callTool({ name: 'system_status', arguments: {} })));
    assert.deepEqual(results.map(result => JSON.parse(result.content[0].text).fixtureActor), ['a', 'b']);
    assert.deepEqual(new Set(calls), new Set(['Bearer fixture-delegation-a', 'Bearer fixture-delegation-b']));
    const inbox = catalogue.tools.find(tool => tool.name === 'list_inbox_threads');
    const tasks = catalogue.tools.find(tool => tool.name === 'list_follow_up_tasks');
    assert.equal(inbox.annotations.readOnlyHint, true);
    assert.equal(tasks.annotations.readOnlyHint, true);
    const triage = await Promise.all([
      clients[0].callTool({ name: inbox.name, arguments: { assignment: 'mine' } }),
      clients[1].callTool({ name: tasks.name, arguments: { scope: 'mine' } }),
    ]);
    assert.equal(JSON.parse(triage[0].content[0].text).threads[0].unread, true);
    assert.equal(JSON.parse(triage[1].content[0].text).tasks[0].title, 'Fixture callback');
    const writeTools = await clients[2].listTools();
    assert.deepEqual(writeTools.tools.map(tool => tool.name).sort(), [...Object.keys(MCP_READ_OPERATIONS), ...Object.keys(MCP_WRITE_OPERATIONS)].sort());
    assert.ok(writeTools.tools.some(tool => tool.name === 'schedule_campaign'));
    assert.ok(!catalogue.tools.some(tool => tool.name === 'schedule_campaign'));
    const written = await clients[2].callTool({ name: 'create_campaign', arguments: { name: 'Synthetic write test', messageTemplate: 'Synthetic message' } });
    assert.equal(JSON.parse(written.content[0].text).created, true);
    assert.equal(calls.at(-1), 'Bearer fixture-delegation-w');
    const denied = await clients[0].callTool({ name: 'send_whatsapp', arguments: { lead_id: 1, message: 'Never sent' } });
    assert.equal(denied.isError, true);
    assert.equal(calls.length, 5, 'direct calls to hidden writes cannot reach the backend');
  } finally {
    await Promise.all(clients.map(client => client.close().catch(() => {})));
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await new Promise(resolve => apiServer.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

for (const writeEnabled of [false, true]) {
test(`the Voyd sidecar pins backend requests and enforces ${writeEnabled ? 'opted-in write grants' : 'read-only defaults'}`, { timeout: 12000 }, async t => {
  const resource = 'https://mcp-voyd.example.test/mcp';
  const controlSecret = 'fixture-voyd-control-'.repeat(3);
  const calls = [];
  const backend = express();
  backend.use(express.json());
  backend.use((req, res, next) => {
    calls.push([req.method, req.path, req.get('x-outboundos-workspace'), req.get('authorization')]);
    if (req.get('x-outboundos-workspace') !== 'voyd') return res.sendStatus(404);
    next();
  });
  backend.post('/api/mcp-control/inspect', (req, res) => {
    const token = req.body.token;
    res.json({
      scope: /wide|foreign$/.test(token) ? 'mcp:read mcp:write' : 'mcp:read',
      resource: token.endsWith('foreign') ? 'https://mcp-pharma.example.test/mcp' : resource,
    });
  });
  backend.post('/api/mcp-control/delegate', (req, res) => res.json({ assertion: `fixture-voyd-${req.body.method === 'POST' ? 'write' : 'read'}` }));
  backend.get('/api/system/status', (_req, res) => res.json({ workspace: 'voyd' }));
  backend.post('/api/campaigns', (req, res) => {
    assert.equal(req.get('authorization'), 'Bearer fixture-voyd-write');
    res.json({ id: 1, name: req.body.name, status: 'draft' });
  });
  const apiServer = backend.listen(0, '127.0.0.1');
  await once(apiServer, 'listening');
  t.after(() => new Promise(resolve => apiServer.close(resolve)));

  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const child = spawn(process.execPath, [serverPath], {
    env: {
      PATH: process.env.PATH, NODE_ENV: 'test', PORT: String(port),
      MCP_AUTH_MODE: 'personal', MCP_PUBLIC_URL: resource, MCP_DASHBOARD_ORIGIN: 'https://app.example.test',
      MCP_CONTROL_SECRET: controlSecret, MCP_WORKSPACE_ID: 'voyd', OUTBOUNDOS_WORKSPACE_ID: 'voyd',
      MCP_BEARER_TOKEN: 'fixture-legacy-must-not-work', MCP_LEGACY_COMPAT: 'false',
      MCP_WORKSPACE_WRITE_ENABLED: writeEnabled ? 'true' : 'false',
      BACKEND_URL: `http://127.0.0.1:${apiServer.address().port}`,
    },
    stdio: 'ignore',
  });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
  });
  const origin = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 50 && !ready; attempt++) {
    try { ready = (await fetch(`${origin}/healthz`)).ok; } catch { /* Listener starts asynchronously. */ }
    if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready);

  const client = new Client({ name: 'fixture-voyd', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
    requestInit: { headers: { Authorization: 'Bearer mcp_personal_good', 'X-Outboundos-Workspace': 'pharma' } },
  }));
  const tool = await client.callTool({ name: 'system_status', arguments: {} });
  assert.equal(JSON.parse(tool.content[0].text).workspace, 'voyd');
  assert.ok(calls.every(([, , workspace]) => workspace === 'voyd'));
  assert.ok(calls.some(([, path, , auth]) => path === '/api/mcp-control/delegate' && auth === `Bearer ${controlSecret}`));
  assert.ok(calls.some(([, path, , auth]) => path === '/api/system/status' && auth === 'Bearer fixture-voyd-read'));
  assert.ok(!(await client.listTools()).tools.some(tool => tool.name === 'create_campaign'));
  if (writeEnabled) {
    const writer = new Client({ name: 'fixture-voyd-writer', version: '1.0.0' });
    t.after(() => writer.close());
    await writer.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { Authorization: 'Bearer mcp_personal_wide', 'X-Outboundos-Workspace': 'pharma' } },
    }));
    assert.ok((await writer.listTools()).tools.some(tool => tool.name === 'create_campaign'));
    const campaign = await writer.callTool({ name: 'create_campaign', arguments: { name: 'Synthetic fixture', messageTemplate: 'Synthetic message' } });
    assert.equal(JSON.parse(campaign.content[0].text).created, true);
    assert.equal(calls.filter(([, path]) => path === '/api/campaigns').length, 1);
    assert.ok(calls.every(([, , workspace]) => workspace === 'voyd'));
  }
  const CRMCallCount = calls.filter(([, path]) => path === '/api/system/status').length;

  const deniedTokens = ['mcp_personal_foreign', 'fixture-legacy-must-not-work'];
  if (!writeEnabled) deniedTokens.push('mcp_personal_wide');
  for (const token of deniedTokens) {
    const denied = await fetch(`${origin}/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(denied.status, 401);
    assert.ok(denied.headers.get('www-authenticate').includes(`scope="${writeEnabled ? 'mcp:read mcp:write' : 'mcp:read'}"`));
  }
  assert.equal(calls.filter(([, path]) => path === '/api/system/status').length, CRMCallCount);
  assert.equal(calls.filter(([, path]) => path === '/api/campaigns').length, writeEnabled ? 1 : 0);
});
}
