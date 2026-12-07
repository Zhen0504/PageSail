import assert from 'node:assert/strict';
import test from 'node:test';

import type { LocalVectorDocSummary } from './vectorStore';
import {
  __resetVectorRestoreCenterForTests,
  evictVectorDocs,
  getEvictedVectorDocIds,
  getEvictedVectorDocs,
  restoreVectorDocs,
} from './vectorRestoreCenter';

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

const docs: LocalVectorDocSummary[] = [
  {
    docId: 'doc-1',
    title: 'Alpha',
    chunkCount: 2,
    lastAccessedAt: '2026-04-15T10:00:00.000Z',
    sourceUrl: null,
  },
  {
    docId: 'doc-2',
    title: 'Beta',
    chunkCount: 1,
    lastAccessedAt: '2026-04-15T09:00:00.000Z',
    sourceUrl: null,
  },
];

test.beforeEach(() => {
  const localStorage = createLocalStorageMock();
  (globalThis as { window?: unknown }).window = { localStorage };
  __resetVectorRestoreCenterForTests();
});

test.afterEach(() => {
  __resetVectorRestoreCenterForTests();
});

test('evictVectorDocs records evicted docs and excluded ids', () => {
  evictVectorDocs([docs[0]]);

  assert.deepEqual(getEvictedVectorDocIds(), ['doc-1']);
  assert.equal(getEvictedVectorDocs()[0]?.title, 'Alpha');
});

test('restoreVectorDocs removes docs from evicted records', () => {
  evictVectorDocs(docs);
  restoreVectorDocs(['doc-2']);

  assert.deepEqual(getEvictedVectorDocIds(), ['doc-1']);
  assert.equal(getEvictedVectorDocs().some((item) => item.docId === 'doc-2'), false);
});
