import assert from 'node:assert/strict';
import test from 'node:test';

import { formatCompactVectorVersion } from './vector-display';

test('formatCompactVectorVersion keeps short versions unchanged', () => {
  assert.equal(formatCompactVectorVersion('v12'), 'v12');
});

test('formatCompactVectorVersion compacts long versions for card display', () => {
  assert.equal(
    formatCompactVectorVersion('2026-04-15T10:22:33.123Z'),
    '2026-04-…123Z',
  );
});

test('formatCompactVectorVersion falls back for empty values', () => {
  assert.equal(formatCompactVectorVersion(''), '未同步');
  assert.equal(formatCompactVectorVersion(undefined), '未同步');
});
