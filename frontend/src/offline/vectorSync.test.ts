import assert from 'node:assert/strict';
import test from 'node:test';

import { readLocalVectorSyncMeta, saveVectorSyncFromDelta } from './vectorSync';

const createLocalStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
};

test('vector sync meta records incomplete cursor progress separately from retained chunks', () => {
  (globalThis as { window?: unknown }).window = { localStorage: createLocalStorage() };
  const meta = saveVectorSyncFromDelta(
    {
      synced: true,
      device_uuid: 'device-1',
      server_version: 'version-1',
      total_vectors: 3617,
      collection_name: 'chunks',
      is_full_sync: true,
      returned_count: 500,
      has_more: true,
      next_cursor: '500',
      chunks: [],
    },
    {
      syncedChunkCount: 500,
      retainedChunkCount: 480,
      isComplete: false,
      lastCursor: '500',
    },
  );

  assert.equal(meta.isComplete, false);
  assert.equal(meta.lastCursor, '500');
  assert.equal(meta.syncedChunkCount, 500);
  assert.equal(meta.retainedChunkCount, 480);
  assert.deepEqual(readLocalVectorSyncMeta(), meta);
});
