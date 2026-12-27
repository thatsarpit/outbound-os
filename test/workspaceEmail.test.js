import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { workspaceEmail } from '../src/routes/workspaceEmail.js';

test('secondary email discovery, import and self-test stay within the selected runtime', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'workspace-email-'));
  const path = join(dir, 'test.db');
  const sqlite = new DatabaseSync(path);
  for (const folder of readdirSync('prisma/migrations').filter(f => /^\d/.test(f)).sort()) {
    sqlite.exec(readFileSync(join('prisma/migrations', folder, 'migration.sql'), 'utf8'));
  }
  sqlite.close();
  process.env.DATABASE_URL = 'file:' + path;
  process.env.LEAD_SYNC_ENCRYPTION_KEY = 'test-only-workspace-encryption-material';
  const { default: db } = await import('../src/utils/prismaClient.js');
  const { default: service } = await import('../src/services/emailService.js');
  const env = { OUTBOUNDOS_WORKSPACE_ID: 'studio', CLERK_ORGANIZATION_ID: 'org_studio',
    WORKSPACE_EMAIL_SETUP: 'true', LEAD_SYNC_ENCRYPTION_KEY: process.env.LEAD_SYNC_ENCRYPTION_KEY };
  const key = 'fake-key-for-tests';
  const senders = ['alpha.test', 'beta.test'].flatMap(domain =>
    ['owner', 'hello'].map(name => ({ name, email: name + '@' + domain, active: true })));
  const submitted = [];
  t.mock.method(service, '_brevoRequest', async (account, url, options) => {
    if (url === '/senders') {
      if (account.smtpPass !== key) throw new Error(account.smtpPass);
      return { senders: [...senders, { email: 'pending@alpha.test', active: false }] };
    }
    if (url === '/account') return { email: 'admin@alpha.test' };
    assert.equal(url, '/smtp/email');
    submitted.push(options.body);
    return { messageId: 'fixture' };
  });
  let paused = true;
  const options = { db, service, env, mx: async domain => domain === 'alpha.test' ? 'missing' : 'found',
    guard: role => (req, res, next) => {
      assert.equal(role, 'admin');
      req.user = { id: 'admin', orgId: req.get('org') };
      next();
    },
    userById: async () => ({ primaryEmailAddress: { emailAddress: 'me@alpha.test', verification: { status: 'verified' } } }),
    paused: async () => paused };
  const app = express();
  app.use(express.json());
  app.use('/primary', workspaceEmail({ ...options, env: {} }));
  app.use('/studio', workspaceEmail(options));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await db.$disconnect();
    rmSync(dir, { recursive: true });
  });
  const post = (endpoint, body, org = 'org_studio') => fetch('http://127.0.0.1:' + server.address().port + endpoint, {
    method: 'POST', headers: { org, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const route = '/studio/brevo';
  assert.equal((await post('/primary/brevo', { key })).status, 404);
  assert.equal((await post(route, { key }, 'org_other')).status, 403);
  env.WORKSPACE_EMAIL_SETUP = 'false';
  assert.equal((await post(route, { key })).status, 503);
  env.WORKSPACE_EMAIL_SETUP = 'true';
  assert.ok(!(await (await post(route, { key: 'invalid-key' })).text()).includes('invalid-key'));
  const preview = await (await post(route, { key })).json();
  assert.equal(preview.senders.length, 4);
  assert.equal(preview.senders.filter(s => s.mx === 'missing').length, 2);
  const selection = senders.map(({ email }, i) => ({ email, dailyLimit: 20 + i }));
  for (const invalid of [{ email: 'pending@alpha.test', dailyLimit: 25 }, { ...selection[0], dailyLimit: 0 }, selection[1]]) {
    assert.equal((await post(route, { key, selection: [invalid, selection[1]] })).status, 400);
  }
  assert.equal(await db.emailAccount.count(), 0);
  assert.deepEqual(await (await post(route, { key, selection })).json(), { count: 4 });
  assert.equal((await post(route, { key, selection })).status, 400);
  const saved = await db.emailAccount.findMany({ orderBy: { id: 'asc' } });
  assert.deepEqual(saved.map(a => a.dailyLimit), [20, 21, 22, 23]);
  assert.ok(saved.every(a => a.smtpPass.startsWith('enc:v1:') && !a.imapPass));
  const visible = await service.listAccounts();
  assert.ok(visible.every(a => !('smtpPass' in a) && !('imapPass' in a)));
  assert.ok(!JSON.stringify([saved, visible, preview, await db.activityLog.findMany()]).includes(key));
  const body = { id: saved[0].id, to: 'other@beta.test' };
  assert.equal((await post('/studio/test', body, 'org_other')).status, 403);
  assert.equal((await post('/studio/test', body)).status, 409);
  paused = false;
  assert.equal((await post('/studio/test', body)).status, 200);
  assert.deepEqual(submitted.map(mail => mail.to), [[{ email: 'me@alpha.test' }]]);
  assert.equal((await db.emailAccount.findFirst({ where: { id: body.id } })).sentToday, 1);
});
