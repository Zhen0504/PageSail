import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetDocumentRepositoryForTests,
  readCachedDocuments,
  writeCachedDocuments,
} from './documentRepository';
import {
  __installIndexedDbJsonMemoryStoreForTests,
  __resetIndexedDbJsonMemoryStoreForTests,
} from './indexedDbJsonStore';
import {
  __clearVectorStoreMemoryForTests,
  __resetVectorStoreForTests,
  applyVectorSyncDelta,
  ensureLocalVectorStorePersisted,
  getLocalVectorDocSummaries,
  hydrateLocalVectorStoreFromIndexedDb,
  inspectVectorChunkAdmission,
  markVectorDocAccessed,
  pickLeastRecentlyAccessedDocs,
  readLocalVectorStore,
  removeVectorDocsByIds,
  updateLocalVectorChunkEmbeddings,
} from './vectorStore';

const createLocalStorageMock = (maxValueBytes = Number.POSITIVE_INFINITY) => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (new TextEncoder().encode(value).length > maxValueBytes) {
        throw new Error('QuotaExceededError');
      }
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

const seedSnapshot = () => {
  writeCachedDocuments([
    {
      id: 'doc-1',
      device_uuid: 'device-1',
      title: 'Alpha',
      raw_content: 'A',
      created_at: null,
    },
    {
      id: 'doc-2',
      device_uuid: 'device-1',
      title: 'Beta',
      raw_content: 'B',
      created_at: null,
    },
    {
      id: 'doc-3',
      device_uuid: 'device-1',
      title: 'Gamma',
      raw_content: 'C',
      created_at: null,
    },
  ]);

  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'v2',
    total_vectors: 4,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: [
      { chunk_id: 'c1', doc_id: 'doc-1', content: 'A1', chunk_index: 0, source_url: null },
      {
        chunk_id: 'c2',
        doc_id: 'doc-1',
        content: 'A2',
        chunk_index: 1,
        source_url: null,
        section_title: 'Alpha > Detail',
        content_type: 'paragraph',
      },
      { chunk_id: 'c3', doc_id: 'doc-2', content: 'B1', chunk_index: 0, source_url: null },
      { chunk_id: 'c4', doc_id: 'doc-3', content: 'C1', chunk_index: 0, source_url: null },
    ],
  });
};

test.beforeEach(() => {
  const localStorage = createLocalStorageMock();
  (globalThis as { window?: unknown }).window = { localStorage };
  __resetIndexedDbJsonMemoryStoreForTests();
  __resetDocumentRepositoryForTests();
  __resetVectorStoreForTests();
});

test.afterEach(() => {
  __resetVectorStoreForTests();
  __resetDocumentRepositoryForTests();
  __resetIndexedDbJsonMemoryStoreForTests();
});

test('getLocalVectorDocSummaries groups chunks by doc and backfills titles from cached docs', () => {
  seedSnapshot();
  markVectorDocAccessed('doc-2', '2026-04-15T10:00:00.000Z');

  const docs = getLocalVectorDocSummaries();

  assert.equal(docs.length, 3);
  assert.equal(docs[0]?.docId, 'doc-2');
  assert.equal(docs[0]?.title, 'Beta');
  assert.equal(docs[1]?.chunkCount, 2);
  const snapshot = readLocalVectorStore();
  const enrichedChunk = snapshot?.chunks.find((chunk) => chunk.chunkId === 'c2');
  assert.equal(enrichedChunk?.sectionTitle, 'Alpha > Detail');
  assert.equal(enrichedChunk?.contentType, 'paragraph');
  assert.equal(enrichedChunk?.embedding ?? null, null);
  assert.equal(enrichedChunk?.embeddingModel ?? null, null);
});

test('updateLocalVectorChunkEmbeddings writes local embedding metadata and preserves it only while text is unchanged', () => {
  seedSnapshot();

  updateLocalVectorChunkEmbeddings([
    {
      chunkId: 'c2',
      embedding: [0.1, 0.2, 0.3],
      embeddingModel: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
      embeddingVersion: 'r2-spike-v1',
    },
  ]);

  const embeddedChunk = readLocalVectorStore()?.chunks.find((chunk) => chunk.chunkId === 'c2');
  assert.deepEqual(embeddedChunk?.embedding, [0.1, 0.2, 0.3]);
  assert.equal(embeddedChunk?.embeddingModel, 'Xenova/paraphrase-multilingual-MiniLM-L12-v2');
  assert.equal(embeddedChunk?.embeddingDim, 3);
  assert.equal(embeddedChunk?.embeddingVersion, 'r2-spike-v1');

  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'v3',
    total_vectors: 1,
    collection_name: 'demo',
    is_full_sync: false,
    chunks: [
      {
        chunk_id: 'c2',
        doc_id: 'doc-1',
        content: 'A2',
        chunk_index: 1,
        source_url: null,
        section_title: 'Alpha > Detail',
        content_type: 'paragraph',
      },
    ],
  });

  const preserved = readLocalVectorStore()?.chunks.find((chunk) => chunk.chunkId === 'c2');
  assert.deepEqual(preserved?.embedding, [0.1, 0.2, 0.3]);

  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'v4',
    total_vectors: 1,
    collection_name: 'demo',
    is_full_sync: false,
    chunks: [
      {
        chunk_id: 'c2',
        doc_id: 'doc-1',
        content: 'A2 changed',
        chunk_index: 1,
        source_url: null,
        section_title: 'Alpha > Detail',
        content_type: 'paragraph',
      },
    ],
  });

  const changed = readLocalVectorStore()?.chunks.find((chunk) => chunk.chunkId === 'c2');
  assert.equal(changed?.embedding ?? null, null);
  assert.equal(changed?.embeddingModel ?? null, null);
  assert.equal(changed?.embeddingDim ?? null, null);
  assert.equal(changed?.embeddingVersion ?? null, null);
});

test('applyVectorSyncDelta excludes evicted docs from active chunks', () => {
  writeCachedDocuments([
    {
      id: 'doc-keep',
      device_uuid: 'device-1',
      title: 'Keep',
      raw_content: 'Keep body',
      created_at: null,
    },
    {
      id: 'doc-evict',
      device_uuid: 'device-1',
      title: 'Evict',
      raw_content: 'Evict body',
      created_at: null,
    },
  ]);

  applyVectorSyncDelta(
    {
      synced: true,
      device_uuid: 'device-1',
      server_version: 'v2',
      total_vectors: 2,
      collection_name: 'demo',
      is_full_sync: true,
      chunks: [
        { chunk_id: 'c1', doc_id: 'doc-keep', content: 'A', chunk_index: 0, source_url: null },
        { chunk_id: 'c2', doc_id: 'doc-evict', content: 'B', chunk_index: 0, source_url: null },
      ],
    },
    { excludedDocIds: ['doc-evict'] },
  );

  const snapshot = readLocalVectorStore();
  assert.equal(snapshot?.chunks.length, 1);
  assert.equal(snapshot?.chunks[0]?.docId, 'doc-keep');
});

test('applyVectorSyncDelta admits ready chunks and blocks degraded local-index candidates', () => {
  writeCachedDocuments([
    {
      id: 'doc-ready',
      device_uuid: 'device-1',
      title: 'Ready',
      raw_content: 'Ready body remains readable.',
      created_at: null,
      parse_status: 'ready',
    },
    {
      id: 'doc-degraded',
      device_uuid: 'device-1',
      title: 'Degraded',
      raw_content: '网页质量不足，未加入知识库。',
      created_at: null,
      parse_status: 'degraded',
    },
  ]);

  const result = applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'v-ready-only',
    total_vectors: 5,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: [
      {
        chunk_id: 'ready-chunk',
        doc_id: 'doc-ready',
        content: 'Ready chunk should enter the local index.',
        chunk_index: 0,
        parse_status: 'ready',
        quality_status: 'ready',
        rag_status: 'ready',
      },
      {
        chunk_id: 'cached-degraded',
        doc_id: 'doc-degraded',
        content: 'Cached degraded document must not enter vectors.',
        chunk_index: 0,
      },
      {
        chunk_id: 'explicit-degraded',
        doc_id: 'doc-explicit-degraded',
        content: 'Explicit degraded chunk must be blocked.',
        chunk_index: 0,
        parse_status: 'degraded',
        quality_status: 'degraded',
        rag_status: 'skipped',
      },
      {
        chunk_id: 'rag-failed',
        doc_id: 'doc-rag-failed',
        content: 'Readable but RAG failed must not be a local vector candidate.',
        chunk_index: 0,
        parse_status: 'ready',
        quality_status: 'ready',
        rag_status: 'failed',
      },
      {
        chunk_id: 'empty',
        doc_id: 'doc-empty',
        content: '   ',
        chunk_index: 0,
        parse_status: 'ready',
        quality_status: 'ready',
        rag_status: 'ready',
      },
    ],
  });

  assert.equal(result.upsertedCount, 1);
  assert.equal(result.rejectedCount, 4);
  assert.deepEqual(result.snapshot.chunks.map((chunk) => chunk.chunkId), ['ready-chunk']);

  updateLocalVectorChunkEmbeddings([
    {
      chunkId: 'cached-degraded',
      embedding: [0.1, 0.2, 0.3],
      embeddingModel: 'local-test',
      embeddingVersion: 'r5-admission',
    },
  ]);

  const snapshot = readLocalVectorStore();
  assert.equal(snapshot?.chunks.find((chunk) => chunk.chunkId === 'cached-degraded'), undefined);
  assert.equal(
    readCachedDocuments().find((document) => document.id === 'doc-degraded')?.raw_content,
    '网页质量不足，未加入知识库。',
  );
});

test('applyVectorSyncDelta removes existing local chunks when a later delta marks the document non-ready', () => {
  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'v1',
    total_vectors: 1,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: [
      {
        chunk_id: 'doc-web_chunk_0',
        doc_id: 'doc-web',
        content: 'Ready web content.',
        chunk_index: 0,
        parse_status: 'ready',
        quality_status: 'ready',
        rag_status: 'ready',
      },
    ],
  });

  const removal = applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'v2',
    total_vectors: 1,
    collection_name: 'demo',
    is_full_sync: false,
    chunks: [
      {
        chunk_id: 'doc-web_chunk_0',
        doc_id: 'doc-web',
        content: 'Degraded web placeholder.',
        chunk_index: 0,
        parse_status: 'degraded',
        quality_status: 'degraded',
        rag_status: 'skipped',
      },
    ],
  });

  assert.equal(removal.upsertedCount, 0);
  assert.equal(removal.rejectedCount, 1);
  assert.deepEqual(readLocalVectorStore()?.chunks, []);
  assert.deepEqual(
    inspectVectorChunkAdmission({
      chunk_id: 'doc-web_chunk_1',
      doc_id: 'doc-web',
      content: 'Degraded web placeholder.',
      chunk_index: 1,
      parse_status: 'degraded',
      quality_status: 'degraded',
      rag_status: 'skipped',
    }),
    { admitted: false, reason: 'parse_not_ready' },
  );
});

test('pickLeastRecentlyAccessedDocs returns oldest docs first and removeVectorDocsByIds drops their chunks', () => {
  seedSnapshot();
  markVectorDocAccessed('doc-1', '2026-04-15T11:00:00.000Z');
  markVectorDocAccessed('doc-2', '2026-04-15T10:00:00.000Z');
  markVectorDocAccessed('doc-3', '2026-04-15T09:00:00.000Z');

  const oldest = pickLeastRecentlyAccessedDocs(2);
  const snapshot = removeVectorDocsByIds(oldest.map((item) => item.docId));

  assert.deepEqual(oldest.map((item) => item.docId), ['doc-3', 'doc-2']);
  assert.equal(snapshot?.chunks.length, 2);
  assert.equal(snapshot?.chunks.every((chunk) => chunk.docId === 'doc-1'), true);
});

test('applyVectorSyncDelta refreshes docTitle from renamed cached documents on targeted resync', () => {
  seedSnapshot();

  writeCachedDocuments(
    readCachedDocuments().map((document) =>
      document.id === 'doc-1' ? { ...document, title: 'Alpha Renamed' } : document,
    ),
  );

  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'v3',
    total_vectors: 4,
    collection_name: 'demo',
    is_full_sync: false,
    chunks: [
      { chunk_id: 'c1', doc_id: 'doc-1', content: 'A1', chunk_index: 0, source_url: null },
      { chunk_id: 'c2', doc_id: 'doc-1', content: 'A2', chunk_index: 1, source_url: null },
    ],
  });

  const snapshot = readLocalVectorStore();
  const docOneTitles = snapshot?.chunks
    .filter((chunk) => chunk.docId === 'doc-1')
    .map((chunk) => chunk.docTitle);
  assert.deepEqual(docOneTitles, ['Alpha Renamed', 'Alpha Renamed']);
});

test('applyVectorSyncDelta drops stale local chunks for replaced docs missing from the delta', () => {
  seedSnapshot();

  applyVectorSyncDelta(
    {
      synced: true,
      device_uuid: 'device-1',
      server_version: 'v3',
      total_vectors: 3,
      collection_name: 'demo',
      is_full_sync: false,
      chunks: [{ chunk_id: 'c1', doc_id: 'doc-1', content: 'A1 renamed context', chunk_index: 0, source_url: null }],
    },
    { replacedDocIds: ['doc-1'] },
  );

  const snapshot = readLocalVectorStore();
  const docOneChunkIds = snapshot?.chunks
    .filter((chunk) => chunk.docId === 'doc-1')
    .map((chunk) => chunk.chunkId);
  assert.deepEqual(docOneChunkIds, ['c1']);
  assert.equal(snapshot?.chunks.some((chunk) => chunk.chunkId === 'c3'), true);
  assert.equal(snapshot?.chunks.some((chunk) => chunk.chunkId === 'c4'), true);
});

test('applyVectorSyncDelta caps local vector chunks to avoid unbounded localStorage growth', () => {
  const chunks = Array.from({ length: 2600 }, (_, index) => ({
    chunk_id: `bulk-${index}`,
    doc_id: `doc-${Math.floor(index / 20).toString().padStart(3, '0')}`,
    content: `Bulk chunk ${index}`,
    chunk_index: index % 20,
    source_url: null,
    parse_status: 'ready',
    quality_status: 'ready',
    rag_status: 'ready',
  }));

  const result = applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'bulk-v1',
    total_vectors: chunks.length,
    collection_name: 'demo',
    is_full_sync: true,
    chunks,
  });

  assert.equal(result.snapshot.chunks.length, 2500);
  assert.equal(readLocalVectorStore()?.chunks.length, 2500);
});

test('updateLocalVectorChunkEmbeddings strips embeddings instead of losing text chunks when localStorage quota is tight', () => {
  const localStorage = createLocalStorageMock(30_000);
  (globalThis as { window?: unknown }).window = { localStorage };
  __resetVectorStoreForTests();
  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'quota-v1',
    total_vectors: 20,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: Array.from({ length: 20 }, (_, index) => ({
      chunk_id: `quota-${index}`,
      doc_id: 'doc-quota',
      content: `Quota-safe text chunk ${index}`,
      chunk_index: index,
      source_url: null,
      parse_status: 'ready',
      quality_status: 'ready',
      rag_status: 'ready',
    })),
  });

  updateLocalVectorChunkEmbeddings(
    Array.from({ length: 20 }, (_, index) => ({
      chunkId: `quota-${index}`,
      embedding: Array.from({ length: 384 }, (_, valueIndex) => valueIndex / 384),
      embeddingModel: 'local-test',
      embeddingVersion: 'quota-v1',
    })),
  );

  const snapshot = readLocalVectorStore();
  assert.equal(snapshot?.chunks.length, 20);
  assert.equal(snapshot?.chunks.every((chunk) => chunk.embedding === null), true);
  assert.equal(snapshot?.chunks.some((chunk) => chunk.content.includes('Quota-safe text')), true);
});

test('applyVectorSyncDelta stores full chunks and embeddings in indexedDB instead of localStorage', async () => {
  const localStorage = createLocalStorageMock(20_000);
  (globalThis as { window?: unknown }).window = { localStorage };
  __resetDocumentRepositoryForTests();
  __resetVectorStoreForTests();
  __installIndexedDbJsonMemoryStoreForTests();
  const longContent = 'IndexedDB 向量正文块'.repeat(5000);

  writeCachedDocuments([
    {
      id: 'doc-idb-vector',
      device_uuid: 'device-1',
      title: 'IndexedDB Vector',
      raw_content: longContent,
      created_at: null,
      parse_status: 'ready',
    },
  ]);
  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'idb-v1',
    total_vectors: 1,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: [
      {
        chunk_id: 'idb-chunk-1',
        doc_id: 'doc-idb-vector',
        content: longContent,
        chunk_index: 0,
        source_url: null,
        parse_status: 'ready',
        quality_status: 'ready',
        rag_status: 'ready',
      },
    ],
  });
  updateLocalVectorChunkEmbeddings([
    {
      chunkId: 'idb-chunk-1',
      embedding: [0.1, 0.2, 0.3],
      embeddingModel: 'local-test',
      embeddingVersion: 'idb-v1',
    },
  ]);

  const deviceUuid = localStorage.getItem('readverse_device_uuid');
  const manifestRaw = localStorage.getItem(`readverse.offline.vector-store.v1:${deviceUuid}`);
  assert.ok(manifestRaw);
  assert.equal(manifestRaw.includes(longContent.slice(0, 2000)), false);
  assert.equal(manifestRaw.includes('local-test'), false);
  const manifest = JSON.parse(manifestRaw) as { storageBackend?: string; chunkCount?: number; chunks?: unknown[] };
  assert.equal(manifest.storageBackend, 'indexedDB');
  assert.equal(manifest.chunkCount, 1);
  assert.deepEqual(manifest.chunks, []);

  await ensureLocalVectorStorePersisted();
  __clearVectorStoreMemoryForTests();
  assert.equal(readLocalVectorStore(), null);

  const hydrated = await hydrateLocalVectorStoreFromIndexedDb();
  assert.equal(hydrated?.chunks[0]?.content, longContent);
  assert.deepEqual(hydrated?.chunks[0]?.embedding, [0.1, 0.2, 0.3]);
});

test('readLocalVectorStore migrates legacy localStorage snapshots after indexedDB write succeeds', async () => {
  const localStorage = createLocalStorageMock();
  (globalThis as { window?: unknown }).window = { localStorage };
  __resetDocumentRepositoryForTests();
  __resetVectorStoreForTests();
  const legacyContent = '旧 localStorage 快照正文'.repeat(1000);

  applyVectorSyncDelta({
    synced: true,
    device_uuid: 'device-1',
    server_version: 'legacy-v1',
    total_vectors: 1,
    collection_name: 'demo',
    is_full_sync: true,
    chunks: [
      {
        chunk_id: 'legacy-chunk-1',
        doc_id: 'doc-legacy-vector',
        content: legacyContent,
        chunk_index: 0,
        source_url: null,
      },
    ],
  });

  const deviceUuid = localStorage.getItem('readverse_device_uuid');
  const storeKey = `readverse.offline.vector-store.v1:${deviceUuid}`;
  const legacyRaw = localStorage.getItem(storeKey);
  assert.ok(legacyRaw);
  assert.equal(legacyRaw.includes(legacyContent), true);

  __installIndexedDbJsonMemoryStoreForTests();
  __clearVectorStoreMemoryForTests();
  const migrated = readLocalVectorStore();
  assert.equal(migrated?.chunks[0]?.content, legacyContent);
  assert.equal(localStorage.getItem(storeKey), legacyRaw);

  await Promise.resolve();
  const manifestRaw = localStorage.getItem(storeKey);
  assert.ok(manifestRaw);
  assert.equal(manifestRaw.includes(legacyContent), false);
  const manifest = JSON.parse(manifestRaw) as { storageBackend?: string; chunkCount?: number; chunks?: unknown[] };
  assert.equal(manifest.storageBackend, 'indexedDB');
  assert.equal(manifest.chunkCount, 1);

  __clearVectorStoreMemoryForTests();
  assert.equal(readLocalVectorStore(), null);
  const hydrated = await hydrateLocalVectorStoreFromIndexedDb();
  assert.equal(hydrated?.chunks[0]?.content, legacyContent);
});
