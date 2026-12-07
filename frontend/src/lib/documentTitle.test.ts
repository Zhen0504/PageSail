import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatCompactDocumentId,
  formatReadableDocumentTitle,
} from './documentTitle';

test('cleans markdown images, empty links and navigation noise from titles', () => {
  assert.equal(
    formatReadableDocumentTitle(
      '![Image 1](https://example.com/logo.png) [跳至主要内容](#main) SQLite Language',
      'https://sqlite.org/lang.html',
    ),
    'SQLite Language',
  );
  assert.equal(
    formatReadableDocumentTitle('[](javascript:void(0))', 'https://developer.android.com/develop/ui'),
    'Android Developers · develop',
  );
});

test('formats long document ids without losing their distinguishing suffix', () => {
  assert.equal(formatCompactDocumentId('06f8aad1-1234-5678-9012-abcdef005100'), '06f8aad1...5100');
});
