import assert from 'node:assert/strict';
import test from 'node:test';

import type { LocalEmbeddingProfile } from '../src/offline/localEmbeddingIndex';
import type { LocalVectorChunk } from '../src/offline/vectorStore';
import {
  attachLocalEmbeddingsToChunks,
  rankLocalEmbeddingEvalMode,
} from './localEmbeddingHybridEval';

const profile: LocalEmbeddingProfile = {
  embeddingModel: 'test-mini-lm',
  embeddingVersion: 'test-v1',
  embeddingDim: 2,
};

const chunks: LocalVectorChunk[] = [
  {
    chunkId: 'semantic-target',
    docId: 'doc-target',
    content: '敏感笔记留在设备内处理',
    chunkIndex: 0,
    sourceUrl: null,
    sectionTitle: '设备内资料处理',
    contentType: 'paragraph',
  },
  {
    chunkId: 'high-magnitude-distractor',
    docId: 'doc-distractor',
    content: '完全不同的干扰段落',
    chunkIndex: 1,
    sourceUrl: null,
    sectionTitle: '干扰项',
    contentType: 'paragraph',
  },
];

test('守口径：Gate1 vector 排名走生产 cosine，不走脚本自写 dotProduct', () => {
  const embeddedChunks = attachLocalEmbeddingsToChunks(
    chunks,
    new Map([
      ['semantic-target', [1, 0]],
      ['high-magnitude-distractor', [100, 1]],
    ]),
    profile,
  );

  const ranked = rankLocalEmbeddingEvalMode({
    mode: 'vector',
    query: '私密资料不上传怎么查',
    chunks: embeddedChunks,
    queryEmbedding: [1, 0],
    embeddingProfile: profile,
  });

  assert.equal(ranked[0]?.chunk.chunkId, 'semantic-target');
});

test('守口径：Gate1 hybrid 通过生产 scoreLocalRagChunks 纳入 vector-only 候选', () => {
  const embeddedChunks = attachLocalEmbeddingsToChunks(
    chunks,
    new Map([
      ['semantic-target', [1, 0]],
      ['high-magnitude-distractor', [0, 1]],
    ]),
    profile,
  );

  const ranked = rankLocalEmbeddingEvalMode({
    mode: 'hybrid',
    query: '周末野餐照片', // 与两个 chunk 均无词面重叠，目标只能靠 vectorRank 进入生产 scoring。
    chunks: embeddedChunks,
    queryEmbedding: [1, 0],
    embeddingProfile: profile,
  });

  assert.equal(ranked[0]?.chunk.chunkId, 'semantic-target');
  assert.ok((ranked[0]?.score || 0) > 0);
});

test('守口径：embedding profile 不匹配时生产路径不参与向量排序', () => {
  const embeddedChunks = attachLocalEmbeddingsToChunks(
    chunks,
    new Map([['semantic-target', [1, 0]]]),
    {
      ...profile,
      embeddingVersion: 'stored-version',
    },
  );

  const ranked = rankLocalEmbeddingEvalMode({
    mode: 'vector',
    query: '私密资料不上传怎么查',
    chunks: embeddedChunks,
    queryEmbedding: [1, 0],
    embeddingProfile: profile,
  });

  assert.deepEqual(ranked, []);
});
