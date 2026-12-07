import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getLocalEmbeddingRebuildChunks,
  inspectLocalEmbeddingIndex,
  rankLocalEmbeddingChunksByCosine,
  type LocalEmbeddingProfile,
} from './localEmbeddingIndex';
import type { LocalVectorChunk } from './vectorStore';

const profile: LocalEmbeddingProfile = {
  embeddingModel: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  embeddingVersion: 'r2-spike-v1',
  embeddingDim: 3,
};

const createChunk = (
  chunkId: string,
  embedding: number[] | null,
  overrides?: Partial<LocalVectorChunk>,
): LocalVectorChunk => ({
  chunkId,
  docId: overrides?.docId || `doc-${chunkId}`,
  content: `content ${chunkId}`,
  chunkIndex: overrides?.chunkIndex ?? 0,
  sourceUrl: null,
  sectionTitle: null,
  contentType: 'paragraph',
  docTitle: null,
  lastAccessedAt: null,
  embedding,
  embeddingModel: overrides?.embeddingModel ?? (embedding ? profile.embeddingModel : null),
  embeddingDim: overrides?.embeddingDim ?? (embedding ? embedding.length : null),
  embeddingVersion: overrides?.embeddingVersion ?? (embedding ? profile.embeddingVersion : null),
});

test('inspectLocalEmbeddingIndex reports ready when all chunks match one model profile', () => {
  const chunks = [createChunk('a', [1, 0, 0]), createChunk('b', [0, 1, 0])];

  const status = inspectLocalEmbeddingIndex(chunks, profile);

  assert.deepEqual(status, {
    status: 'ready',
    totalChunks: 2,
    readyChunks: 2,
    rebuildChunks: 0,
    missingChunks: 0,
    staleChunks: 0,
    dimMismatchChunks: 0,
  });
});

test('rankLocalEmbeddingChunksByCosine ranks only chunks matching the active profile', () => {
  const chunks = [
    createChunk('a', [1, 0, 0], { chunkIndex: 0 }),
    createChunk('b', [0, 1, 0], { chunkIndex: 1 }),
    createChunk('stale', [1, 0, 0], {
      chunkIndex: 2,
      embeddingVersion: 'old-version',
    }),
  ];

  const ranked = rankLocalEmbeddingChunksByCosine([0.9, 0.1, 0], chunks, profile);

  assert.deepEqual(
    ranked.map((item) => [item.chunk.chunkId, item.vectorRank]),
    [
      ['a', 1],
      ['b', 2],
    ],
  );
  assert.ok(ranked[0].vectorScore > ranked[1].vectorScore);
});

test('switching embedding version marks old vectors stale and rebuildable', () => {
  const chunks = [createChunk('a', [1, 0, 0]), createChunk('b', [0, 1, 0])];
  const upgradedProfile: LocalEmbeddingProfile = {
    ...profile,
    embeddingVersion: 'r3-product-v2',
  };

  const status = inspectLocalEmbeddingIndex(chunks, upgradedProfile);
  const rebuild = getLocalEmbeddingRebuildChunks(chunks, upgradedProfile);
  const ranked = rankLocalEmbeddingChunksByCosine([1, 0, 0], chunks, upgradedProfile);

  assert.equal(status.status, 'needs_rebuild');
  assert.equal(status.readyChunks, 0);
  assert.equal(status.staleChunks, 2);
  assert.deepEqual(rebuild.map((chunk) => chunk.chunkId), ['a', 'b']);
  assert.deepEqual(ranked, []);
});

test('dimension mismatch is excluded from vector ranking and rebuild candidates include it', () => {
  const chunks = [
    createChunk('ready', [1, 0, 0]),
    createChunk('wrong-dim', [1, 0], {
      embeddingDim: 2,
    }),
    createChunk('missing', null),
  ];

  const status = inspectLocalEmbeddingIndex(chunks, profile);
  const rebuild = getLocalEmbeddingRebuildChunks(chunks, profile);
  const ranked = rankLocalEmbeddingChunksByCosine([1, 0, 0], chunks, profile);

  assert.equal(status.status, 'needs_rebuild');
  assert.equal(status.readyChunks, 1);
  assert.equal(status.dimMismatchChunks, 1);
  assert.equal(status.missingChunks, 1);
  assert.deepEqual(rebuild.map((chunk) => chunk.chunkId), ['wrong-dim', 'missing']);
  assert.deepEqual(ranked.map((item) => item.chunk.chunkId), ['ready']);
});

test('query dimension mismatch returns no vector ranking', () => {
  const chunks = [createChunk('a', [1, 0, 0])];

  assert.deepEqual(rankLocalEmbeddingChunksByCosine([1, 0], chunks, profile), []);
});
