import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEmailAddress, historyVerdict, recipientAddresses } from '../src/utils/emailVerification.js';

const mx = async domain => [{ exchange: 'mx.' + domain, priority: 10 }];
const delivered = { history: { delivered: true } };
const failure = code => async () => { throw Object.assign(new Error('fixture'), { code }); };

test('syntax, suppression, common domain mistakes and temporary address signals stop before DNS', async () => {
  let calls = 0;
  const lookup = async () => { calls++; return []; };
  for (const address of [
    'not an email', 'Example <buyer@example.test>', 'a..b@example.test', '.a@example.test',
    'a@localhost', 'broken@"bad".test', 'a@[127.0.0.1]', '"a\r\nb"@example.test',
    'a'.repeat(65) + '@example.test', 'ü'.repeat(33) + '@example.test',
  ]) assert.equal((await checkEmailAddress(address, lookup)).reason, 'invalid_syntax', address);
  for (const [address, status, reason] of [
    ['owner@mailinator.com', 'disposable', 'disposable_domain'],
    ['owner@sub.mailinator.com', 'disposable', 'disposable_domain'],
    ['buyer@temp-mail476.example.test', 'risky', 'possible_disposable'],
    ['spam-trap@example.test', 'risky', 'address_pattern'],
    ['noreply+tag@example.test', 'risky', 'address_pattern'],
    ['buyer@gmial.com', 'risky', 'possible_typo'],
  ]) {
    const result = await checkEmailAddress(address, lookup, delivered);
    assert.deepEqual([result.status, result.reason, result.canSend], [status, reason, false]);
    assert.equal(result.email, address);
    if (reason === 'possible_typo') assert.equal(result.suggestion, 'buyer@gmail.com');
  }
  for (const [name, reason] of [['hardBounce', 'hard_bounce'], ['suppressed', 'suppressed']]) {
    const history = { [name]: true, delivered: true, smtpCode: 550 };
    const result = await checkEmailAddress('buyer@example.test', lookup, { history });
    assert.deepEqual(result, historyVerdict('buyer@example.test', history));
    assert.deepEqual([result.status, result.reason, result.canSend, result.smtpCode], ['invalid', reason, false, 550]);
  }
  assert.equal(historyVerdict('buyer@example.test', { delivered: true }), null);
  assert.equal(calls, 0);
});

test('quoted and internationalized addresses retain their identity while DNS sees only the ASCII domain', async () => {
  const seen = [];
  const result = await checkEmailAddress('"a@b c"@bücher.example', async domain => {
    seen.push(domain);
    return mx(domain);
  });
  assert.deepEqual(seen, ['xn--bcher-kva.example']);
  assert.equal(result.email, '"a@b c"@bücher.example');
  assert.equal(result.status, 'unknown');
  assert.equal((await checkEmailAddress('"quoted\\"name"@example.test', mx)).reason, 'mailbox_unconfirmed');
  assert.equal((await checkEmailAddress('a+b@example.test', mx)).email, 'a+b@example.test');
});

test('DNS alone never marks an inbox ready, even with mail provider and TXT signals', async () => {
  const result = await checkEmailAddress('buyer@gmail.com', async () => [
    { exchange: 'mx-backup.example.test', priority: 40 }, { exchange: 'ASPMX.L.GOOGLE.COM.', priority: 5 },
    { exchange: 'aspmx.l.google.com', priority: 20 },
  ], { lookupTxt: async name => name === '_dmarc.gmail.com' ? [['v=DM', 'ARC1; p=reject']] : [['v=spf1 ', '-all']] });
  assert.deepEqual(result.mx, ['aspmx.l.google.com', 'mx-backup.example.test']);
  assert.equal(result.provider, 'Google');
  assert.equal(result.freeProvider, true);
  assert.equal(result.spfPresent, true);
  assert.equal(result.dmarcPresent, true);
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'mailbox_unconfirmed');
  assert.equal(result.canSend, false);
  assert.equal(result.mailboxVerified, false);
  assert.equal(result.smtpCode, null);
  assert.equal(result.mxHost, null);
  const unreliable = await checkEmailAddress('buyer@example.test', mx, {
    lookupTxt: async name => name.startsWith('_dmarc.') ? failure('ETIMEOUT')() : [['v=spf123']],
  });
  assert.equal(unreliable.score, result.score);
  assert.equal(unreliable.spfPresent, false);
  assert.equal(unreliable.dmarcPresent, null);
});

test('hosted providers and gateways are routing hints only, with DNS label boundaries', async () => {
  for (const [exchange, provider] of [
    ['mx.protection.outlook.com', 'Microsoft'], ['mx.yahoodns.net', 'Yahoo'],
    ['mx.pphosted.com', 'Proofpoint'], ['mx.mimecast.com', 'Mimecast'],
    ['mx.ess.barracudanetworks.com', 'Barracuda'], ['mx.fakegoogle.com', null],
  ]) {
    const result = await checkEmailAddress('buyer@example.test', async () => [{ exchange }]);
    assert.equal(result.provider, provider);
    assert.equal(result.status, 'unknown');
    assert.equal(result.freeProvider, false);
  }
});

test('null MX, NXDOMAIN and temporary resolver failures are distinct from implicit MX', async () => {
  let calls = 0;
  const options = { lookupAddress: async () => { calls++; return true; }, ...delivered };
  const check = lookup => checkEmailAddress('buyer@example.test', lookup, options);
  for (const exchange of ['', '.']) {
    const result = await check(async () => [{ exchange, priority: 0 }]);
    assert.deepEqual([result.status, result.reason], ['invalid', 'null_mx']);
  }
  assert.equal((await check(async () => [{ exchange: '.', priority: 0 }, { exchange: 'mx.example.test' }])).status, 'unknown');
  assert.equal((await check(async () => [{ exchange: 'bad/host' }])).status, 'unknown');
  assert.equal((await check(failure('ENOTFOUND'))).status, 'invalid');
  assert.equal((await check(failure('ETIMEOUT'))).status, 'unknown');
  assert.equal(calls, 0);
  for (const lookup of [async () => [], failure('ENODATA')]) {
    const fallback = await check(lookup);
    assert.equal(fallback.implicitMx, true);
    assert.equal(fallback.status, 'ready');
    assert.deepEqual(fallback.mx, []);
    assert.equal((await checkEmailAddress('buyer@example.test', lookup, delivered)).status, 'unknown');
    assert.equal((await checkEmailAddress('buyer@example.test', lookup, { lookupAddress: failure('ETIMEOUT') })).reason, 'dns_unavailable');
  }
  assert.equal(calls, 2);
});

test('only confirmed recent delivery to a personal address can be ready, and every score is explained', async () => {
  for (const [local, history, status, reason] of [
    ['buyer', { delivered: true }, 'ready', 'recent_delivery'],
    ['buyer', { smtpCode: 250 }, 'unknown', 'mailbox_unconfirmed'],
    ['buyer', { smtpCode: 451, delivered: true }, 'unknown', 'temporary_failure'],
    ['buyer', { smtpCode: 550 }, 'unknown', 'delivery_refused'],
    ['buyer', { temporary: true }, 'unknown', 'temporary_failure'],
    ['buyer', { hardBounce: true }, 'invalid', 'hard_bounce'],
    ['buyer', { catchAll: true, delivered: true }, 'catch_all', 'catch_all'],
    ['Sales+tag', { delivered: true }, 'role', 'role_account'],
    ['"admin"', {}, 'role', 'role_account'],
    ['honeypot', {}, 'risky', 'address_pattern'],
  ]) {
    const result = await checkEmailAddress(' ' + local + '@Example.test ', mx, { history });
    assert.deepEqual([result.status, result.reason], [status, reason]);
    assert.equal(result.roleAccount, status === 'role');
    assert.equal(result.canSend, status === 'ready');
    assert.equal(result.mailboxVerified, Boolean(history.delivered) && (status === 'ready' || status === 'role'));
    assert.ok(result.reasonText && result.score >= 0 && result.score <= 100);
    assert.equal(result.score, result.breakdown.reduce((sum, entry) => sum + entry.points, 0));
  }
});

test('verification includes display-name and group recipients in To, CC and BCC', () => {
  assert.deepEqual(recipientAddresses(['Taylor <taylor@example.test>', 'Team: a@example.test, b@example.test;', 'hidden@example.test']),
    ['taylor@example.test', 'a@example.test', 'b@example.test', 'hidden@example.test']);
});

test('MCP read scope cannot start a verification job or use the status tool for writes', async () => {
  const { mcpOperationAllowed, mcpToolAllowed } = await import('../shared/mcpOperations.js');
  for (const name of ['verify_email', 'verify_emails', 'verify_email_addresses']) {
    assert.equal(mcpToolAllowed(name, 'mcp:read'), false);
    assert.equal(mcpOperationAllowed(name, 'POST', '/api/email/verification/jobs', 'mcp:read'), false);
    assert.equal(mcpOperationAllowed(name, 'POST', '/api/email/verification/jobs', 'mcp:read mcp:write'), true);
    assert.equal(mcpOperationAllowed(name, 'POST', '/api/leads/1/email/send', 'mcp:read mcp:write'), false);
    assert.equal(mcpOperationAllowed(name, 'GET', '/api/email/verification/jobs', 'mcp:read mcp:write'), false);
  }
  assert.equal(mcpOperationAllowed('email_verification_status', 'POST', '/api/email/verification/jobs', 'mcp:read'), false);
  assert.equal(mcpOperationAllowed('email_verification_status', 'GET', '/api/email/verification/jobs', 'mcp:read'), true);
});


test('email verification demo has complete fictional results and cannot launch real checks', async () => {
  const { handleEmailVerificationRequest: handle } = await import('../web/src/demo/email-verification.ts');
  const list = await handle('/api/email/verification/jobs').json();
  assert.equal(list.jobs[0].total, 3);
  const detail = await handle(`/api/email/verification/jobs/${list.jobs[0].id}`).json();
  assert.deepEqual(detail.results.map(row => row.status), ['ready', 'invalid', 'unknown']);
  assert.deepEqual(detail.results.map(row => row.mailboxVerified), [true, false, false]);
  assert.equal(handle('/api/email/verification/jobs', { method: 'POST' }).status, 403);
  assert.equal(handle('/api/email/verification/jobs/not-a-batch').status, 404);
  assert.equal(handle('/api/other'), null);
});
