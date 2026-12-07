import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { env, pipeline } from '@huggingface/transformers';

import { createLocalRagEvalChunks, localRagEvalCases } from '../src/offline/localRagEvalFixture';
import { DEFAULT_LOCAL_EMBEDDING_PROFILE } from '../src/offline/localEmbeddingModelManager';
import type { LocalEmbeddingProfile } from '../src/offline/localEmbeddingIndex';
import type { LocalVectorChunk } from '../src/offline/vectorStore';
import {
  attachLocalEmbeddingsToChunks,
  rankLocalEmbeddingEvalMode,
  type LocalEmbeddingHybridEvalMode,
} from './localEmbeddingHybridEval';

type EvalGroup = 'lexical-friendly' | 'semantic-gap';
type EvalMode = LocalEmbeddingHybridEvalMode;

type EmbeddingRecord = {
  id: string;
  kind: 'query' | 'chunk';
  text: string;
};

type CaseResult = {
  id: string;
  expectedTopChunkId: string;
  topChunkId: string | null;
  hitAt1: boolean;
  hitAt3: boolean;
};

type Summary = {
  group: EvalGroup;
  mode: EvalMode;
  total: number;
  hitAt1: number;
  recallAt3: number;
  hitRateAt1: number;
  recallRateAt3: number;
  missesAt3: string[];
};

const MODEL_ID = process.env.LOCAL_EMBEDDING_MODEL || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const REMOTE_HOST = process.env.TRANSFORMERS_REMOTE_HOST || process.env.HF_ENDPOINT || 'https://huggingface.co';
const CACHE_DIR = path.resolve('.cache/transformers');
const MODEL_CACHE_DIR = path.join(CACHE_DIR, ...MODEL_ID.split('/'));
const TOP_K = 3;

env.remoteHost = REMOTE_HOST;
env.cacheDir = CACHE_DIR;
env.useFSCache = true;

const formatMs = (value: number): string => value.toFixed(2);
const formatMb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(2);
const formatPercent = (value: number): string => `${(value * 100).toFixed(2)}%`;

const directorySize = async (dirPath: string): Promise<number> => {
  if (!existsSync(dirPath)) {
    return 0;
  }

  const entries = await readdir(dirPath, { withFileTypes: true });
  const sizes = await Promise.all(
    entries.map(async (entry) => {
      const childPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        return directorySize(childPath);
      }
      const info = await stat(childPath);
      return info.size;
    }),
  );
  return sizes.reduce((sum, size) => sum + size, 0);
};

const chunkText = (chunk: LocalVectorChunk): string =>
  [chunk.sectionTitle, chunk.contentType, chunk.content].filter(Boolean).join('\n');

const buildEmbeddingRecords = (): EmbeddingRecord[] => {
  const queryRecords = localRagEvalCases
    .filter((testCase) => testCase.group === 'semantic-gap' || testCase.group === 'lexical-friendly')
    .map((testCase) => ({
      id: testCase.id,
      kind: 'query' as const,
      text: testCase.query,
    }));

  const chunkRecords = createLocalRagEvalChunks().map((chunk) => ({
    id: chunk.chunkId,
    kind: 'chunk' as const,
    text: chunkText(chunk),
  }));

  return [...queryRecords, ...chunkRecords];
};

const tensorToVectors = (data: ArrayLike<number>, batchSize: number, dimension: number): number[][] =>
  Array.from({ length: batchSize }, (_, rowIndex) => {
    const start = rowIndex * dimension;
    return Array.from({ length: dimension }, (_, dimensionIndex) => Number(data[start + dimensionIndex]));
  });

const evaluateMode = (
  mode: EvalMode,
  testCase: (typeof localRagEvalCases)[number] & { expectedTopChunkId: string },
  chunks: LocalVectorChunk[],
  queryVectors: Map<string, number[]>,
  profile: LocalEmbeddingProfile,
): CaseResult => {
  const ranked = rankLocalEmbeddingEvalMode({
    mode,
    query: testCase.query,
    chunks,
    queryEmbedding: queryVectors.get(testCase.id) || [],
    embeddingProfile: profile,
  });
  const topKChunkIds = ranked.slice(0, TOP_K).map((item) => item.chunk.chunkId);

  return {
    id: testCase.id,
    expectedTopChunkId: testCase.expectedTopChunkId,
    topChunkId: topKChunkIds[0] || null,
    hitAt1: topKChunkIds[0] === testCase.expectedTopChunkId,
    hitAt3: topKChunkIds.includes(testCase.expectedTopChunkId),
  };
};

const summarize = (
  group: EvalGroup,
  mode: EvalMode,
  chunks: LocalVectorChunk[],
  queryVectors: Map<string, number[]>,
  profile: LocalEmbeddingProfile,
): Summary => {
  const cases = localRagEvalCases.filter(
    (item): item is (typeof item) & { group: EvalGroup; expectedTopChunkId: string } =>
      item.group === group && typeof item.expectedTopChunkId === 'string',
  );
  const results = cases.map((testCase) => evaluateMode(mode, testCase, chunks, queryVectors, profile));
  const hitAt1 = results.filter((item) => item.hitAt1).length;
  const recallAt3 = results.filter((item) => item.hitAt3).length;

  return {
    group,
    mode,
    total: results.length,
    hitAt1,
    recallAt3,
    hitRateAt1: hitAt1 / Math.max(1, results.length),
    recallRateAt3: recallAt3 / Math.max(1, results.length),
    missesAt3: results.filter((item) => !item.hitAt3).map((item) => item.id),
  };
};

const records = buildEmbeddingRecords();
const chunks = createLocalRagEvalChunks();
const texts = records.map((record) => record.text);

console.log('[LOCAL_EMBEDDING_HYBRID_EVAL] fixture=localRagEvalFixture topK=3 runtime=desktop');
console.log(`[MODEL] ${MODEL_ID}`);
console.log(`[REMOTE_HOST] ${REMOTE_HOST}`);
console.log(`[CACHE_DIR] ${CACHE_DIR}`);
console.log('[PRODUCTION_PATH] vector=rankLocalEmbeddingChunksByCosine scoring=scoreLocalRagChunks dtype=q8');

const loadStartedAt = performance.now();
const extractor = await pipeline('feature-extraction', MODEL_ID, { dtype: 'q8' });
const loadMs = performance.now() - loadStartedAt;

const encodeStartedAt = performance.now();
const output = await extractor(texts, { pooling: 'mean', normalize: true });
const encodeMs = performance.now() - encodeStartedAt;

if (output.dims.length !== 2) {
  throw new Error(`Expected pooled embeddings with 2 dims, got ${output.dims.join('x')}`);
}

const [batchSize, dimension] = output.dims;
const vectors = tensorToVectors(output.data as ArrayLike<number>, batchSize, dimension);
const queryVectors = new Map<string, number[]>();
const chunkVectors = new Map<string, number[]>();

records.forEach((record, index) => {
  if (record.kind === 'query') {
    queryVectors.set(record.id, vectors[index] || []);
  } else {
    chunkVectors.set(record.id, vectors[index] || []);
  }
});

const profile: LocalEmbeddingProfile = {
  embeddingModel: MODEL_ID,
  embeddingVersion: DEFAULT_LOCAL_EMBEDDING_PROFILE.embeddingVersion,
  embeddingDim: dimension,
};
const embeddedChunks = attachLocalEmbeddingsToChunks(chunks, chunkVectors, profile);
const modelCacheBytes = await directorySize(MODEL_CACHE_DIR);
const groups: EvalGroup[] = ['lexical-friendly', 'semantic-gap'];
const modes: EvalMode[] = ['bm25', 'lexical_rrf', 'vector', 'hybrid'];
const summaries = groups.flatMap((group) => modes.map((mode) => summarize(group, mode, embeddedChunks, queryVectors, profile)));
const semanticBm25 = summaries.find((item) => item.group === 'semantic-gap' && item.mode === 'bm25');
const semanticHybrid = summaries.find((item) => item.group === 'semantic-gap' && item.mode === 'hybrid');
const gatePassed =
  Boolean(semanticBm25 && semanticHybrid) &&
  semanticHybrid!.hitAt1 > semanticBm25!.hitAt1 &&
  semanticHybrid!.recallAt3 > semanticBm25!.recallAt3;
const gateVerdict = gatePassed ? 'pass' : 'not_pass';

console.log(
  `[EMBEDDING] vectors=${vectors.length} dim=${dimension} load_ms=${formatMs(loadMs)} encode_ms=${formatMs(
    encodeMs,
  )} avg_encode_ms=${formatMs(encodeMs / Math.max(1, vectors.length))} model_cache_mb=${formatMb(modelCacheBytes)}`,
);
console.log('| group | mode | cases | Hit@1 | Recall@3 | misses@3 |');
console.log('| --- | --- | ---: | ---: | ---: | --- |');
for (const summary of summaries) {
  console.log(
    [
      summary.group,
      summary.mode,
      String(summary.total),
      `${summary.hitAt1}/${summary.total} (${formatPercent(summary.hitRateAt1)})`,
      `${summary.recallAt3}/${summary.total} (${formatPercent(summary.recallRateAt3)})`,
      summary.missesAt3.length > 0 ? summary.missesAt3.join(',') : '-',
    ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'),
  );
}

console.log(
  `[GATE_1] verdict=${gateVerdict} semantic_bm25_hit_at_1=${semanticBm25?.hitAt1 ?? 0}/${
    semanticBm25?.total ?? 0
  } semantic_hybrid_hit_at_1=${semanticHybrid?.hitAt1 ?? 0}/${semanticHybrid?.total ?? 0} semantic_bm25_recall_at_3=${
    semanticBm25?.recallAt3 ?? 0
  }/${semanticBm25?.total ?? 0} semantic_hybrid_recall_at_3=${semanticHybrid?.recallAt3 ?? 0}/${
    semanticHybrid?.total ?? 0
  }`,
);
console.log('');
console.log(
  JSON.stringify(
    {
      topK: TOP_K,
      model: MODEL_ID,
      embeddingVersion: profile.embeddingVersion,
      embeddingDim: profile.embeddingDim,
      productionPath: {
        vectorRanker: 'rankLocalEmbeddingChunksByCosine',
        scorer: 'scoreLocalRagChunks',
        dtype: 'q8',
      },
      modelCacheDir: MODEL_CACHE_DIR,
      recordCount: records.length,
      queryCount: queryVectors.size,
      chunkCount: chunkVectors.size,
      vectorCount: vectors.length,
      dimension,
      loadMs,
      encodeMs,
      avgEncodeMs: encodeMs / Math.max(1, vectors.length),
      modelCacheMb: Number(formatMb(modelCacheBytes)),
      gate1: {
        verdict: gateVerdict,
        passed: gatePassed,
        basis:
          'Pass only when production-path hybrid improves both Hit@1 and Recall@3 over BM25 on the semantic-gap group.',
      },
      summaries,
    },
    null,
    2,
  ),
);
