import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetLocalEmbeddingModelManagerForTests,
  markLocalEmbeddingModelReady,
} from './localEmbeddingModelManager';
import {
  __resetLocalEmbeddingTasksForTests,
  readLocalEmbeddingTaskSnapshot,
  refreshLocalEmbeddingBackfillTaskStatus,
} from './localEmbeddingTasks';
import {
  __resetVectorStoreForTests,
  applyVectorSyncDelta,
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
    entries: () => Array.from(store.entries()),
  };
};

type LocalStorageMock = ReturnType<typeof createLocalStorageMock>;

let localStorageMock: LocalStorageMock;

const seedVectorChunks = (count: number) => {
  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-embedding-tasks',
    server_version: 'v1',
    total_vectors: count,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: Array.from({ length: count }, (_, index) => ({
      chunk_id: `task-chunk-${index + 1}`,
      doc_id: 'doc-1',
      content: `后台回填任务测试内容 ${index + 1}`,
      chunk_index: index,
      source_url: null,
    })),
  });
};

test.beforeEach(() => {
  localStorageMock = createLocalStorageMock();
  (globalThis as { window?: unknown }).window = { localStorage: localStorageMock };
  __resetLocalEmbeddingModelManagerForTests();
  __resetLocalEmbeddingTasksForTests();
  __resetVectorStoreForTests();
});

test.afterEach(() => {
  __resetVectorStoreForTests();
  __resetLocalEmbeddingTasksForTests();
  __resetLocalEmbeddingModelManagerForTests();
});

test('refreshLocalEmbeddingBackfillTaskStatus reports pending chunks and completed index state', async () => {
  markLocalEmbeddingModelReady({ cacheBytes: 128 });
  seedVectorChunks(2);

  const pending = refreshLocalEmbeddingBackfillTaskStatus();

  assert.equal(pending.backfill.status, 'idle');
  assert.equal(pending.backfill.totalChunks, 2);
  assert.equal(pending.backfill.readyChunks, 0);
  assert.equal(pending.backfill.rebuildChunks, 2);

  await backfillLocalEmbeddings({
    batchSize: 1,
    embedTextsFn: async (texts) =>
      texts.map(() => Array.from({ length: 384 }, () => 0.5)),
    yieldAfterBatch: async () => undefined,
  });

  const completed = refreshLocalEmbeddingBackfillTaskStatus();

  assert.equal(completed.backfill.status, 'completed');
  assert.equal(completed.backfill.totalChunks, 2);
  assert.equal(completed.backfill.readyChunks, 2);
  assert.equal(completed.backfill.rebuildChunks, 0);
});

test('readLocalEmbeddingTaskSnapshot marks persisted running backfill as interrupted after process restart', () => {
  markLocalEmbeddingModelReady({ cacheBytes: 128 });
  seedVectorChunks(3);
  refreshLocalEmbeddingBackfillTaskStatus();
  const [taskKey, rawTaskSnapshot] = localStorageMock
    .entries()
    .find(([key]) => key.includes('local-embedding-tasks'))!;

  localStorageMock.setItem(
    taskKey,
    JSON.stringify({
      ...JSON.parse(rawTaskSnapshot),
      backfill: {
        status: 'running',
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        totalChunks: 3,
        readyChunks: 1,
        rebuildChunks: 2,
        rebuiltThisRun: 1,
        errorMessage: null,
      },
    }),
  );

  const snapshot = readLocalEmbeddingTaskSnapshot();

  assert.equal(snapshot.backfill.status, 'interrupted');
  assert.equal(snapshot.backfill.readyChunks, 1);
  assert.equal(snapshot.backfill.rebuildChunks, 2);
});
