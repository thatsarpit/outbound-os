import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { oneClickUrl, isOneClickConfigured } from '../src/utils/oneClick.js';
import { outreachEmail, recipientPolicy } from '../src/services/outreachEmail.js';

const lead = { id: 42, email: 'casey@example.test' };
const sender = 'studio@example.test';
const env = {
  OUTBOUNDOS_REVENUE_TOOLS: 'true', OUTBOUNDOS_WORKSPACE_ID: 'agency',
  OUTBOUNDOS_UNSUBSCRIBE_SECRET: randomBytes(32).toString('hex'),
  OUTBOUNDOS_UNSUBSCRIBE_ORIGIN: 'https://agency.example.test',
  OUTBOUNDOS_UNSUBSCRIBE_URL: 'https://example.test/leave?team=example&desk=2',
  OUTBOUNDOS_POSTAL_ADDRESS: 'Studio & Co <North>',
  JWT_SECRET: randomBytes(32).toString('hex'),
};
const url = oneClickUrl(lead, env);
const body = { text: 'Hi', html: '<p>Hi</p>' };
function delivery(config = env, copy = body, shared = false) {
  const policy = recipientPolicy(shared, config);
  return outreachEmail({ ...copy, lead, sender, shared, policy }, config);
}

test('primary, disabled and unconfigured workspaces retain original bodies and mailto fallback', () => {
  for (const config of [{}, { ...env, OUTBOUNDOS_WORKSPACE_ID: 'primary' }, { ...env, OUTBOUNDOS_REVENUE_TOOLS: 'false' }]) {
    assert.equal(isOneClickConfigured(config), false);
    const { text, html, headers } = delivery(config);
    assert.deepEqual({ text, html }, body);
    assert.match(headers['List-Unsubscribe'], /^<mailto:/);
    assert.equal(headers['List-Unsubscribe-Post'], undefined);
  }
});

test('one-click and browser link agree without changing the stored copy or duplicating its footer', () => {
  const copy = { text: 'Hi', html: '<html><body><p>Hi</p></body></html>' };
  const sent = delivery(env, copy);
  assert.ok(sent.headers['List-Unsubscribe'].startsWith('<' + url + '>'));
  assert.equal(sent.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal(sent.text, 'Hi\n\nStudio & Co <North>\n\nUnsubscribe · ' + url);
  assert.ok(sent.html.endsWith('<p>Studio &amp; Co &lt;North&gt;<br><a href="' + url + '">Unsubscribe</a></p></body></html>'));
  assert.deepEqual(delivery(env, sent), sent);
  assert.ok(!JSON.stringify(copy).includes(url));
  assert.notEqual(oneClickUrl({ ...lead, email: 'other@example.test' }, env), url);
});

test('sequence placeholders and manual unsubscribe lines become the same recipient URL exactly once', () => {
  for (const link of ['{{ unsubscribe }}', env.OUTBOUNDOS_UNSUBSCRIBE_URL]) {
    const copy = {
      text: 'Hello\n\nStudio & Co <North>\n\nUnsubscribe · ' + link,
      html: 'Hello<br><br>Studio &amp; Co &lt;North&gt;<br><br>Unsubscribe · ' + link.replaceAll('&', '&amp;'),
    };
    const sent = delivery(env, copy);
    assert.equal(sent.text, copy.text.replace(link, url));
    assert.equal(sent.html, 'Hello<br><br>Studio &amp; Co &lt;North&gt;<br><br><a href="' + url + '">Unsubscribe</a>');
  }
});

test('only exact unsubscribe destinations are rewritten and unrelated markup is preserved', () => {
  const link = env.OUTBOUNDOS_UNSUBSCRIBE_URL.replaceAll('&', '&amp;');
  const prefix = '<a href="https://example.test/other?next=' + link + '">Review</a><!--' + link + '-->';
  const sent = delivery(env, { text: 'See ' + link, html: prefix + '<a href="' + link + '">Leave</a>' });
  assert.ok(sent.html.startsWith(prefix + '<a href="' + url + '">Unsubscribe</a>'));
  assert.equal(sent.html.split(url).length, 2);
  const multiline = delivery(env, { text: 'Thanks', html: '<p>Thanks\nUnsubscribe · ' + link + '</p>' });
  assert.ok(multiline.html.includes('<p>Thanks\n<a href="' + url + '">Unsubscribe</a></p>'));
  assert.ok(!multiline.html.includes(link));
  assert.ok(sent.text.startsWith('See ' + link + '\n'));
});

test('static HTTPS fallback works for unsigned or shared messages without disclosing an individual token', () => {
  const fallback = delivery({ ...env, OUTBOUNDOS_UNSUBSCRIBE_ORIGIN: 'http://example.test' });
  assert.ok(fallback.text.endsWith(env.OUTBOUNDOS_UNSUBSCRIBE_URL));
  assert.match(fallback.html, /team=example&amp;desk=2/);
  assert.equal(fallback.headers['List-Unsubscribe-Post'], undefined);
  const shared = delivery(env, body, true);
  assert.ok(shared.text.endsWith(env.OUTBOUNDOS_UNSUBSCRIBE_URL));
  assert.doesNotMatch(JSON.stringify(shared), /[a-f0-9]{64}/);
  const unsignedCopy = delivery({ ...env, OUTBOUNDOS_UNSUBSCRIBE_SECRET: '' }, body, true);
  assert.doesNotMatch(JSON.stringify(unsignedCopy), /[a-f0-9]{64}/);
  assert.throws(() => delivery({ ...env, OUTBOUNDOS_UNSUBSCRIBE_URL: '' }, body, true), /separate emails/);
});
