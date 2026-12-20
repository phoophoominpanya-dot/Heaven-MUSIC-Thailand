import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_BUILD, APP_VERSION, compareSemver, isRemoteVersionNewer } from './appVersion';

test('APP_VERSION and APP_BUILD match v2.6.5 build 263', () => {
  assert.equal(APP_VERSION, '2.6.5');
  assert.ok(APP_BUILD >= 263);
});

test('compareSemver orders semantic version strings properly', () => {
  assert.equal(compareSemver('2.5.1', '2.5.0'), 1);
  assert.equal(compareSemver('v2.5.0', '2.5.0'), 0);
  assert.equal(compareSemver('2.4.9', '2.5.0'), -1);
});

test('isRemoteVersionNewer detects newer build or semver version', () => {
  assert.equal(isRemoteVersionNewer({ version: '2.5.0', build: 250 }, '2.5.0', 250), false);
  assert.equal(isRemoteVersionNewer({ version: '2.5.1', build: 250 }, '2.5.0', 250), true);
  assert.equal(isRemoteVersionNewer({ version: '2.5.0', build: 255 }, '2.5.0', 250), true);
  assert.equal(isRemoteVersionNewer({ version: '2.4.0', build: 240 }, '2.5.0', 250), false);
});
