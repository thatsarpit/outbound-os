import { openBrevo } from '../src/utils/brevoCredential.js';
import { encrypt, decrypt } from '../src/utils/mailPassword.js';
import { maintainBrevoKeys } from '../src/services/brevoCredentialMigration.js';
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
  const previous = { ...process.env };
  t.after(() => {
    for (const k of ['DATABASE_URL', 'LEAD_SYNC_ENCRYPTION_KEY', 'OUTBOUNDOS_WORKSPACE_ID', 'BREVO_CREDENTIAL_KEY', 'NEXT_BREVO_CREDENTIAL_KEY']) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
  });
  process.env.OUTBOUNDOS_WORKSPACE_ID = 'studio';
  delete process.env.BREVO_CREDENTIAL_KEY;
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
  const domains = [];
  const options = { db, service, env, checkDomain: async domain => {
      domains.push(domain);
      return { mx: domain === 'alpha.test' ? 'missing' : 'found', spf: 'missing', dkim: 'found', dmarc: 'found' };
    },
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
  env.BREVO_CREDENTIAL_KEY = 'too-short';
  assert.equal((await post(route, { key })).status, 503);
  env.BREVO_CREDENTIAL_KEY = process.env.LEAD_SYNC_ENCRYPTION_KEY;
  delete env.LEAD_SYNC_ENCRYPTION_KEY;
  process.env.BREVO_CREDENTIAL_KEY = env.BREVO_CREDENTIAL_KEY;
  delete process.env.LEAD_SYNC_ENCRYPTION_KEY;
  assert.ok(!(await (await post(route, { key: 'invalid-key' })).text()).includes('invalid-key'));
  const preview = await (await post(route, { key })).json();
  assert.equal(preview.senders.length, 4);
  assert.equal(preview.senders.filter(s => s.mx === 'missing').length, 2);
  assert.deepEqual(domains.sort(), ['alpha.test', 'beta.test']);
  assert.ok(preview.senders.every(row => row.spf === 'missing' && row.dkim === 'found' && row.dmarc === 'found'));
  const selection = senders.map(({ email }, i) => ({ email, dailyLimit: 20 + i }));
  for (const invalid of [{ email: 'pending@alpha.test', dailyLimit: 25 }, { ...selection[0], dailyLimit: 0 }, selection[1]]) {
    assert.equal((await post(route, { key, selection: [invalid, selection[1]] })).status, 400);
  }
  assert.equal(await db.emailAccount.count(), 0);
  assert.deepEqual(await (await post(route, { key, selection })).json(), { count: 4 });
  assert.equal((await post(route, { key, selection })).status, 400);
  assert.equal(domains.length, 2, 'only discovery reads DNS');
  const saved = await db.emailAccount.findMany({ orderBy: { id: 'asc' } });
  assert.deepEqual(saved.map(a => a.dailyLimit), [20, 21, 22, 23]);
  assert.ok(saved.every(a => !a.smtpPass && !a.imapPass && !a.brevoCredential));
  const records = await db.brevoCredential.findMany({ orderBy: { senderId: 'asc' } });
  assert.equal(records.length, 4);
  const first = records[0];
  assert.equal(openBrevo(first.senderId, first.sealedKey), key);
  assert.throws(() => openBrevo(first.senderId + 1, first.sealedKey));
  assert.throws(() => openBrevo(first.senderId, first.sealedKey, { ...process.env, OUTBOUNDOS_WORKSPACE_ID: 'other' }));
  assert.throws(() => openBrevo(first.senderId, first.sealedKey.slice(0, -1)));
  assert.equal(await service._brevoKey(saved[0]), key);
  const groups = await service.getBrevoAccountGroups(saved.map(a => a.id));
  assert.ok(groups.get(first.senderId));
  assert.equal(new Set(groups.values()).size, 1);
  await assert.rejects(service.updateAccount(first.senderId, { smtpPass: 'replacement' }));
  const visible = await service.listAccounts();
  assert.ok(visible.every(a => !('smtpPass' in a) && !('imapPass' in a)));
  assert.ok(!JSON.stringify([saved, visible, preview, await db.activityLog.findMany()]).includes(key));
  await t.test('SES and Resend credentials stay separate from IMAP', () => checkSmtpPresets(db, service));
  const body = { id: saved[0].id, to: 'other@beta.test' };
  assert.equal((await post('/studio/test', body, 'org_other')).status, 403);
  assert.equal((await post('/studio/test', body)).status, 409);
  paused = false;
  assert.equal((await post('/studio/test', body)).status, 200);
  assert.deepEqual(submitted.map(mail => mail.to), [[{ email: 'me@alpha.test' }]]);
  assert.equal((await db.emailAccount.findFirst({ where: { id: body.id } })).sentToday, 1);

  const optionsForMigration = { workspace: 'studio' };
  const legacy = await db.emailAccount.create({ data: { name: 'legacy', email: 'old@alpha.test',
    provider: 'brevo', smtpHost: 'api.brevo.com', smtpUser: 'legacy', smtpPass: encrypt(key), imapPass: encrypt(key) } });
  const mailbox = await db.emailAccount.create({ data: { name: 'mailbox', email: 'box@alpha.test',
    provider: 'brevo', smtpHost: 'api.brevo.com', smtpUser: 'box', smtpPass: encrypt(key),
    imapHost: 'mail.alpha.test', imapPass: encrypt(key) } });
  await assert.rejects(maintainBrevoKeys(db, { workspace: 'primary', apply: true }));
  await assert.rejects(maintainBrevoKeys(db, { ...optionsForMigration, apply: true }));
  assert.equal(await db.brevoCredential.count(), 4);
  await db.emailAccount.update({ where: { id: mailbox.id }, data: { imapPass: encrypt('mailbox-only') } });
  assert.equal((await maintainBrevoKeys(db, optionsForMigration)).migrated, 2);
  assert.equal(await db.brevoCredential.count(), 4);
  assert.equal((await maintainBrevoKeys(db, { ...optionsForMigration, apply: true })).migrated, 2);
  assert.equal((await maintainBrevoKeys(db, optionsForMigration)).unchanged, 6);
  const old = await db.emailAccount.findUnique({ where: { id: legacy.id } });
  assert.equal(old.smtpPass + old.imapPass, '');
  assert.equal(decrypt((await db.emailAccount.findUnique({ where: { id: mailbox.id } })).imapPass), 'mailbox-only');
  process.env.NEXT_BREVO_CREDENTIAL_KEY = 'next-storage-material-only-for-fixtures';
  const rotate = { ...optionsForMigration, rotate: true };
  assert.equal((await maintainBrevoKeys(db, rotate)).rotated, 6);
  assert.equal(await service._brevoKey(old), key);
  await maintainBrevoKeys(db, { ...rotate, apply: true });
  await assert.rejects(service._brevoKey(old));
  process.env.BREVO_CREDENTIAL_KEY = process.env.NEXT_BREVO_CREDENTIAL_KEY;
  assert.equal(await service._brevoKey(old), key);
  assert.equal((await service.getBrevoAccountGroups([first.senderId])).get(first.senderId), groups.get(first.senderId));
});

test('Brevo discovery handles split TXT records and never exposes record contents', async () => {
  const { checkBrevoDomain } = await import('../src/services/brevoDomainChecks.js');
  const resolver = {
    resolveMx: () => [{ exchange: 'mx.example.test' }],
    resolveTxt: name => name === '_dmarc.example.test' ? [['v=DM', 'ARC1; p=none']] : [['other'], ['v=SPF', '1 -all']],
    resolveCname: name => /^brevo[12]\._domainkey\.example\.test$/.test(name) ? ['target.example.test'] : [],
  };
  assert.deepEqual(await checkBrevoDomain('example.test', resolver),
    { mx: 'found', spf: 'found', dkim: 'found', dmarc: 'found' });
});

test('Brevo discovery distinguishes missing records, partial selectors, null MX and DNS timeouts', async () => {
  const { checkBrevoDomain } = await import('../src/services/brevoDomainChecks.js');
  const fail = code => { throw Object.assign(new Error('private resolver error'), { code }); };
  const resolver = {
    resolveMx: () => [{ exchange: '.' }],
    resolveTxt: name => name.startsWith('_dmarc.') ? fail('ETIMEOUT') : [['v=spf10']],
    resolveCname: name => name.startsWith('brevo1.') ? ['target.example.test'] : fail('ENODATA'),
  };
  assert.deepEqual(await checkBrevoDomain('example.test', resolver),
    { mx: 'missing', spf: 'missing', dkim: 'partial', dmarc: 'unknown' });
  resolver.resolveMx = () => fail('ESERVFAIL');
  resolver.resolveTxt = () => fail('ENOTFOUND');
  resolver.resolveCname = () => fail('ETIMEOUT');
  assert.deepEqual(await checkBrevoDomain('example.test', resolver),
    { mx: 'unknown', spf: 'missing', dkim: 'unknown', dmarc: 'missing' });
});

async function checkSmtpPresets(db, service) {
  const smtpPass = 'test-provider-only';
  for (const provider of ['ses', 'resend', 'gmail', 'zoho']) {
    const account = await service.createAccount({ provider, email: provider + '@example.test', smtpPass,
      ...(provider === 'ses' ? { smtpHost: 'email-smtp.ap-south-1.amazonaws.com', smtpUser: 'fixture-user' } : {}) });
    assert.ok(!('smtpPass' in account) && !('imapPass' in account));
  }
  const rows = await db.emailAccount.findMany({ where: { provider: { in: ['ses', 'resend', 'gmail', 'zoho'] } },
    orderBy: { id: 'asc' } });
  const [ses, resend, gmail, zoho] = rows;
  assert.equal(ses.smtpHost, 'email-smtp.ap-south-1.amazonaws.com');
  assert.equal(resend.smtpUser, 'resend');
  assert.equal(resend.smtpHost, 'smtp.resend.com');
  for (const sender of [ses, resend]) {
    assert.equal(sender.smtpPort, 465);
    assert.equal(sender.smtpSecure, true);
    assert.ok(sender.smtpPass.startsWith('enc:v1:'));
    assert.equal(sender.imapPass, '');
    assert.throws(() => service._createImapClient(sender), /separate reply mailbox/);
  }
  for (const mailbox of [gmail, zoho]) {
    assert.equal(mailbox.smtpPort, 587);
    assert.ok(mailbox.imapHost && mailbox.imapPass.startsWith('enc:v1:'));
  }
}
