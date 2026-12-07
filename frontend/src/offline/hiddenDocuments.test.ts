import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetHiddenDocumentsForTests,
  hideDocumentLocally,
  isDocumentHiddenLocally,
  readHiddenDocumentIds,
  readHiddenDocumentRecords,
  restoreDocumentLocally,
} from './hiddenDocuments';

const createLocalStorageMock = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
};

test.beforeEach(() => {
  const localStorage = createLocalStorageMock();
  (globalThis as { window?: unknown }).window = { localStorage };
  __resetHiddenDocumentsForTests();
});

test.afterEach(() => {
  __resetHiddenDocumentsForTests();
});

test('hideDocumentLocally records a device-scoped hidden document once', () => {
  hideDocumentLocally('doc-1');
  hideDocumentLocally('doc-1');
  hideDocumentLocally('doc-2');

  assert.deepEqual(readHiddenDocumentIds(), ['doc-2', 'doc-1']);
  assert.equal(readHiddenDocumentRecords()[0]?.reason, 'local_remove');
  assert.equal(isDocumentHiddenLocally('doc-1'), true);
});

test('restoreDocumentLocally removes the hidden marker', () => {
  hideDocumentLocally('doc-1');
  restoreDocumentLocally('doc-1');

  assert.deepEqual(readHiddenDocumentIds(), []);
  assert.equal(isDocumentHiddenLocally('doc-1'), false);
});
