import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resolveHostedWorkspace, standaloneEntry } from './fixtures/resolve-workspace-installation.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/workspace-installation.json', import.meta.url), 'utf8'));

function resolve(input = {}, observation = {}) {
  return resolveHostedWorkspace({
    ...fixture,
    observation: { ...fixture.observation, ...observation },
    ...input,
  });
}

test('resolves the secondary installation and reports the Orders capability', () => {
  assert.deepEqual(resolve(), { status: 'resolved', installationId: 'install-second', ordersAvailable: true });
});

test('resolves primary only with its own explicit binding, claims and observation', () => {
  const primary = fixture.directory[0];
  assert.deepEqual(
    resolve({ workspaceId: primary.workspaceId, session: { ...fixture.session, organizationId: primary.organizationId } }, primary),
    { status: 'resolved', installationId: 'install-primary', ordersAvailable: true },
  );
});

test('requires a verified session for hosted entry', () => {
  assert.deepEqual(resolve({ session: null }), { status: 'sign_in_required' });
});

for (const [label, input] of [
  ['different organization', { session: { ...fixture.session, organizationId: 'org_PrimaryFixture' } }],
  ['same organization under a different issuer', { session: { ...fixture.session, issuer: 'https://other.example.test' } }],
  ['unsupported role', { session: { ...fixture.session, organizationRole: 'org:unknown' } }],
  ['unknown workspace', { workspaceId: 'missing-shop' }],
]) {
  test('hosted entry hides the installation for ' + label, () => {
    assert.deepEqual(resolve(input), { status: 'workspace_unavailable' });
  });
}

for (const key of ['workspaceId', 'organizationId', 'installationId']) {
  test('rejects a duplicate directory ' + key, () => {
    const [primary, secondary] = fixture.directory;
    assert.deepEqual(resolve({ directory: [primary, { ...secondary, [key]: primary[key] }] }), {
      status: 'invalid_directory',
    });
  });
}

test('checks the whole directory before using a binding', () => {
  assert.deepEqual(resolve({ directory: [...fixture.directory, null] }), { status: 'invalid_directory' });
});

for (const [key, value] of Object.entries({
  workspaceId: 'primary',
  organizationId: 'org_PrimaryFixture',
  issuer: 'https://other.example.test',
  installationId: 'install-primary',
})) {
  test('rejects a runtime observation with a different ' + key, () => {
    assert.deepEqual(resolve({}, { [key]: value }), { status: 'binding_mismatch' });
  });
}

for (const [label, observation] of [
  ['missing binding version from a legacy runtime', { bindingVersion: undefined }],
  ['older binding version', { bindingVersion: 0 }],
  ['future binding version', { bindingVersion: 2 }],
  ['string binding version', { bindingVersion: '1' }],
  ['missing discovery', { capabilities: undefined }],
  ['malformed discovery', { capabilities: ['auth.clerk.v1', null] }],
  ['local-only auth', { capabilities: ['auth.local.v1', 'orders.v1'] }],
]) {
  test('rejects ' + label + ' on hosted entry', () => {
    assert.deepEqual(resolve({}, observation), { status: 'unsupported_installation' });
  });
}

test('keeps Orders off when its capability is absent and ignores unknown capabilities', () => {
  assert.deepEqual(resolve({}, { capabilities: ['auth.clerk.v1', 'future.v2'] }), {
    status: 'resolved', installationId: 'install-second', ordersAvailable: false,
  });
});

test('rejects missing, offline, stale or future-dated observations', () => {
  for (const result of [
    resolve({ observation: null }),
    resolve({}, { state: 'offline' }),
    resolve({}, { observedAtMs: fixture.nowMs - 60_001 }),
    resolve({}, { observedAtMs: fixture.nowMs + 1 }),
  ]) {
    assert.deepEqual(result, { status: 'installation_unavailable' });
  }
  assert.equal(resolve({}, { observedAtMs: fixture.nowMs - 60_000 }).status, 'resolved');
});

test('explicit standalone entry offers local sign-in independently during a hosted outage', () => {
  assert.deepEqual(resolve({}, { state: 'offline' }), { status: 'installation_unavailable' });
  assert.deepEqual(standaloneEntry(fixture.standalone), { status: 'local_sign_in', installationId: 'install-local' });
  assert.deepEqual(standaloneEntry({ ...fixture.standalone, authProvider: 'clerk' }), { status: 'standalone_unavailable' });
});
