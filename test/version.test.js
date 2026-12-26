import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RELEASE_URL, VERSION } from '../js/version.js';

test('the version is MAJOR.MINOR.PATCH', () => {
  assert.match(VERSION, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
});

test('the release link names the version tag', () => {
  assert.ok(RELEASE_URL.endsWith(`/releases/tag/v${VERSION}`));
});
