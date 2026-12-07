import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetLocalEmbeddingModelManagerForTests,
  beginLocalEmbeddingModelDownload,
  clearLocalEmbeddingModelCache,
  DEFAULT_LOCAL_EMBEDDING_CACHE_LIMIT_BYTES,
  DEFAULT_LOCAL_EMBEDDING_MODEL_CACHE_BYTES,
  DEFAULT_LOCAL_EMBEDDING_PROFILE,
  markLocalEmbeddingModelError,
  markLocalEmbeddingModelReady,
  readLocalEmbeddingModelState,
} from './localEmbeddingModelManager';
import type { LocalEmbeddingProfile } from './localEmbeddingIndex';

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

test.beforeEach(() => {
  localStorageMock = createLocalStorageMock();
  (globalThis as { window?: unknown }).window = { localStorage: localStorageMock };
  __resetLocalEmbeddingModelManagerForTests();
});

test.afterEach(() => {
  __resetLocalEmbeddingModelManagerForTests();
});

test('readLocalEmbeddingModelState defaults to BM25-only before first download', () => {
  const state = readLocalEmbeddingModelState();

  assert.equal(state.status, 'not_downloaded');
  assert.equal(state.runtimeMode, 'bm25_only');
  assert.deepEqual(state.profile, DEFAULT_LOCAL_EMBEDDING_PROFILE);
  assert.equal(state.cacheBytes, 0);
});

test('beginLocalEmbeddingModelDownload records downloading state with BM25 fallback', () => {
  const state = beginLocalEmbeddingModelDownload();
  const persisted = readLocalEmbeddingModelState();

  assert.equal(state.status, 'downloading');
  assert.equal(state.runtimeMode, 'bm25_only');
  assert.equal(persisted.status, 'downloading');
  assert.equal(persisted.runtimeMode, 'bm25_only');
});

test('stale downloading state is reported as interrupted instead of staying active forever', () => {
  beginLocalEmbeddingModelDownload();
  const [key, raw] = localStorageMock
    .entries()
    .find(([storedKey]) => storedKey.includes('local-embedding-model'))!;
  localStorageMock.setItem(
    key,
    JSON.stringify({
      ...JSON.parse(raw),
      updatedAt: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    }),
  );

  const state = readLocalEmbeddingModelState();

  assert.equal(state.status, 'error');
  assert.equal(state.runtimeMode, 'bm25_only');
  assert.equal(state.errorCode, 'download_failed');
});

test('markLocalEmbeddingModelReady records cache usage and enables hybrid runtime mode', () => {
  beginLocalEmbeddingModelDownload();

  const state = markLocalEmbeddingModelReady();
  const persisted = readLocalEmbeddingModelState();

  assert.equal(state.status, 'ready');
  assert.equal(state.runtimeMode, 'hybrid_available');
  assert.equal(state.cacheBytes, DEFAULT_LOCAL_EMBEDDING_MODEL_CACHE_BYTES);
  assert.equal(state.cacheLimitBytes, DEFAULT_LOCAL_EMBEDDING_CACHE_LIMIT_BYTES);
  assert.ok(state.downloadedAt);
  assert.equal(persisted.status, 'ready');
  assert.equal(persisted.runtimeMode, 'hybrid_available');
});

test('markLocalEmbeddingModelError records failure and keeps BM25-only fallback', () => {
  const state = markLocalEmbeddingModelError({
    errorCode: 'download_failed',
    errorMessage: 'network unavailable',
  });

  assert.equal(state.status, 'error');
  assert.equal(state.runtimeMode, 'bm25_only');
  assert.equal(state.errorCode, 'download_failed');
  assert.equal(state.errorMessage, 'network unavailable');
  assert.equal(readLocalEmbeddingModelState().runtimeMode, 'bm25_only');
});

test('cache over limit is treated as an error and falls back to BM25-only', () => {
  const state = markLocalEmbeddingModelReady({
    cacheBytes: DEFAULT_LOCAL_EMBEDDING_CACHE_LIMIT_BYTES + 1,
  });

  assert.equal(state.status, 'error');
  assert.equal(state.runtimeMode, 'bm25_only');
  assert.equal(state.errorCode, 'cache_limit_exceeded');
});

test('lowering cache limit invalidates an existing ready model state', () => {
  markLocalEmbeddingModelReady({
    cacheBytes: 256,
    cacheLimitBytes: 512,
  });

  const state = readLocalEmbeddingModelState({ cacheLimitBytes: 128 });

  assert.equal(state.status, 'error');
  assert.equal(state.runtimeMode, 'bm25_only');
  assert.equal(state.cacheLimitBytes, 128);
  assert.equal(state.errorCode, 'cache_limit_exceeded');
});

test('profile version mismatch marks local model stale and blocks hybrid runtime', () => {
  markLocalEmbeddingModelReady();
  const upgradedProfile: LocalEmbeddingProfile = {
    ...DEFAULT_LOCAL_EMBEDDING_PROFILE,
    embeddingVersion: 'r3-product-v2',
  };

  const state = readLocalEmbeddingModelState({ profile: upgradedProfile });

  assert.equal(state.status, 'stale');
  assert.equal(state.runtimeMode, 'bm25_only');
  assert.equal(state.errorCode, 'version_mismatch');
  assert.deepEqual(state.profile, upgradedProfile);
});

test('clearLocalEmbeddingModelCache resets model metadata and cache usage', () => {
  markLocalEmbeddingModelReady();

  const state = clearLocalEmbeddingModelCache();
  const persisted = readLocalEmbeddingModelState();

  assert.equal(state.status, 'not_downloaded');
  assert.equal(state.cacheBytes, 0);
  assert.equal(persisted.status, 'not_downloaded');
  assert.equal(persisted.cacheBytes, 0);
});

test('守口径：DEFAULT profile 版本与真实模型绑定，且不再是 r2/r3/r4 分裂版本', () => {
  assert.equal(DEFAULT_LOCAL_EMBEDDING_PROFILE.embeddingVersion, 'minilm-l12-v2-384');
  assert.ok(DEFAULT_LOCAL_EMBEDDING_PROFILE.embeddingModel.includes('MiniLM-L12-v2'));
  assert.equal(DEFAULT_LOCAL_EMBEDDING_PROFILE.embeddingDim, 384);
  for (const legacy of ['r2-spike-v1', 'r3-runtime-v1', 'r4-real-data-v1']) {
    assert.notEqual(DEFAULT_LOCAL_EMBEDDING_PROFILE.embeddingVersion, legacy);
  }
});
