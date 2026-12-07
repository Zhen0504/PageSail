import assert from 'node:assert/strict';
import test from 'node:test';

import { getBackTarget } from './navigation';

test('restore view navigates back to resources', () => {
  assert.equal(getBackTarget('restore', null), 'resources');
});

test('audio-resources view navigates back to resources', () => {
  assert.equal(getBackTarget('audio-resources', null), 'resources');
});

test('settings view navigates back to home', () => {
  assert.equal(getBackTarget('settings', null), 'home');
});

test('reader and resources views navigate back to home', () => {
  assert.equal(getBackTarget('reader', null), 'home');
  assert.equal(getBackTarget('resources', null), 'home');
});
