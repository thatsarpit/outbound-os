import assert from 'node:assert/strict';
import test from 'node:test';
import { leadSourceOptions } from '../web/src/lib/lead-source-options.ts';

const catalog = Object.freeze(['typeform', 'justdial', 'tradeindia', 'facebook', 'website']);
test('generic webhooks stay visible before regional presets outside India and during loading', () => {
  for (const country of ['Canada', 'CA', 'United Kingdom', '', undefined]) {
    const groups = leadSourceOptions(catalog, country, id => id);
    assert.deepEqual(groups.main, ['typeform', 'facebook', 'website']);
    assert.deepEqual(groups.additional, ['justdial', 'tradeindia']);
  }
});

test('Indian workspaces retain all recommendations in their original order', () => {
  for (const country of [' India ', 'IN', 'ind']) {
    const groups = leadSourceOptions(catalog, country, id => id);
    assert.deepEqual(groups.main, catalog);
    assert.deepEqual(groups.additional, []);
  }
});

test('setup cards retain distinct integrations sharing a preset, including future sources', () => {
  const items = [{ preset: 'website', name: 'Form' }, { preset: 'tradeindia' },
    { preset: 'website', name: 'Zapier' }, { preset: 'new-connector' }];
  const groups = leadSourceOptions(items, 'Canada', card => card.preset);
  assert.deepEqual(groups.main, [items[0], items[2], items[3]]);
  assert.deepEqual(groups.additional, [items[1]]);
  assert.equal(groups.main[1], items[2]);
});
