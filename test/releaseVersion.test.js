import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('release metadata follows VERSION', () => {
  const read = path => readFileSync(path, 'utf8');
  const version = read('VERSION').trim();
  const lock = JSON.parse(read('package-lock.json'));
  for (const actual of [JSON.parse(read('package.json')).version, lock.version, lock.packages[''].version]) {
    assert.equal(actual, version);
  }
  assert.ok(read('README.md').includes('The source version is v' + version + '.'));
  assert.ok(read('CHANGELOG.md').includes('## [' + version + ']'));
});
