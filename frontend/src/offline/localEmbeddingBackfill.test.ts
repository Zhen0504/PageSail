import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetLocalEmbeddingModelManagerForTests,
  markLocalEmbeddingModelReady,
} from './localEmbeddingModelManager';
import {
  __resetVectorStoreForTests,
  applyVectorSyncDelta,
  readLocalVectorStore,
} from './vectorStore';
import { backfillLocalEmbeddings } from './localEmbeddingBackfill';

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

const seedVectorChunks = (count: number) => {
  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-embedding-backfill',
    server_version: 'v1',
    total_vectors: count,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: Array.from({ length: count }, (_, index) => ({
      chunk_id: `chunk-${index + 1}`,
      doc_id: `doc-${Math.floor(index / 2) + 1}`,
      content: `本地语义向量回填测试内容 ${index + 1}`,
      chunk_index: index,
      source_url: null,
    })),
  });
};

test.beforeEach(() => {
  (globalThis as { window?: unknown }).window = { localStorage: createLocalStorageMock() };
  __resetLocalEmbeddingModelManagerForTests();
  __resetVectorStoreForTests();
});

test.afterEach(() => {
  __resetVectorStoreForTests();
  __resetLocalEmbeddingModelManagerForTests();
});

test('backfillLocalEmbeddings yields between batches so large rebuilds do not monopolize the UI thread', async () => {
  markLocalEmbeddingModelReady({ cacheBytes: 128 });
  seedVectorChunks(5);

  const encodeBatches: string[][] = [];
  const yieldAfterBatchCalls: number[] = [];
  const progress: Array<{ batch: number; rebuilt: number; totalChunks: number }> = [];

  const result = await backfillLocalEmbeddings({
    batchSize: 2,
    embedTextsFn: async (texts) => {
      encodeBatches.push(texts);
      return texts.map((_, row) =>
        Array.from({ length: 384 }, (_unused, col) => (row + 1) / (col + 1)),
      );
    },
    yieldAfterBatch: async () => {
      yieldAfterBatchCalls.push(encodeBatches.length);
    },
    onProgress: ({ batch, rebuilt, totalChunks }) => {
      progress.push({ batch, rebuilt, totalChunks });
    },
  });

  assert.equal(result.rebuilt, 5);
  assert.equal(result.totalChunks, 5);
  assert.equal(encodeBatches.length, 3);
  assert.deepEqual(yieldAfterBatchCalls, [1, 2]);
  assert.deepEqual(progress, [
    { batch: 1, rebuilt: 2, totalChunks: 5 },
    { batch: 2, rebuilt: 4, totalChunks: 5 },
    { batch: 3, rebuilt: 5, totalChunks: 5 },
  ]);
  assert.equal(
    readLocalVectorStore()?.chunks.every((chunk) => chunk.embedding?.length === 384),
    true,
  );
});

test('backfillLocalEmbeddings stops before the next batch when aborted', async () => {
  markLocalEmbeddingModelReady({ cacheBytes: 128 });
  seedVectorChunks(3);

  const controller = new AbortController();
  let encodedBatchCount = 0;

  await assert.rejects(
    backfillLocalEmbeddings({
      batchSize: 1,
      signal: controller.signal,
      embedTextsFn: async (texts) => {
        encodedBatchCount += 1;
        return texts.map(() => Array.from({ length: 384 }, () => 0.5));
      },
      yieldAfterBatch: async () => undefined,
      onProgress: ({ batch }) => {
        if (batch === 1) {
          controller.abort();
        }
      },
    }),
    (error) =>
      error instanceof Error &&
      error.name === 'AbortError' &&
      error.message.includes('aborted'),
  );

  assert.equal(encodedBatchCount, 1);
});
