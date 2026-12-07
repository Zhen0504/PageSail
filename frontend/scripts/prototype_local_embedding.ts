import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { env, pipeline } from '@huggingface/transformers';

import { createLocalRagEvalChunks, localRagEvalCases } from '../src/offline/localRagEvalFixture';

type EmbeddingRecord = {
  id: string;
  kind: 'query' | 'chunk';
  text: string;
};

type EmbeddingDataset = {
  records: EmbeddingRecord[];
  queryCount: number;
  chunkCount: number;
};

const MODEL_ID = process.env.LOCAL_EMBEDDING_MODEL || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const REMOTE_HOST = process.env.TRANSFORMERS_REMOTE_HOST || process.env.HF_ENDPOINT || 'https://huggingface.co';
const CACHE_DIR = path.resolve('.cache/transformers');
const MODEL_CACHE_DIR = path.join(CACHE_DIR, ...MODEL_ID.split('/'));
const PREVIEW_DIMENSIONS = 6;

env.remoteHost = REMOTE_HOST;
env.cacheDir = CACHE_DIR;
env.useFSCache = true;

const formatMs = (value: number): string => value.toFixed(2);
const formatMb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(2);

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

const buildEmbeddingDataset = (): EmbeddingDataset => {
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
    text: [chunk.sectionTitle, chunk.contentType, chunk.content].filter(Boolean).join('\n'),
  }));

  return {
    records: [...queryRecords, ...chunkRecords],
    queryCount: queryRecords.length,
    chunkCount: chunkRecords.length,
  };
};

const tensorToVectors = (data: ArrayLike<number>, batchSize: number, dimension: number): number[][] =>
  Array.from({ length: batchSize }, (_, rowIndex) => {
    const start = rowIndex * dimension;
    return Array.from({ length: dimension }, (_, dimensionIndex) => Number(data[start + dimensionIndex]));
  });

const dataset = buildEmbeddingDataset();
const { records } = dataset;
const texts = records.map((record) => record.text);

console.log('[LOCAL_EMBEDDING_PROTOTYPE] runtime=desktop task=feature-extraction');
console.log(`[MODEL] ${MODEL_ID}`);
console.log(`[REMOTE_HOST] ${REMOTE_HOST}`);
console.log(`[CACHE_DIR] ${CACHE_DIR}`);
console.log(`[MODEL_CACHE_DIR] ${MODEL_CACHE_DIR}`);
console.log(`[INPUTS] records=${records.length} queries=${dataset.queryCount} chunks=${dataset.chunkCount}`);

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
const totalCacheBytes = await directorySize(CACHE_DIR);
const modelCacheBytes = await directorySize(MODEL_CACHE_DIR);
const sample = records[0];
const sampleVector = vectors[0] || [];

console.log(
  `[RESULT] vectors=${vectors.length} dim=${dimension} load_ms=${formatMs(loadMs)} encode_ms=${formatMs(
    encodeMs,
  )} avg_encode_ms=${formatMs(encodeMs / Math.max(1, vectors.length))} model_cache_mb=${formatMb(
    modelCacheBytes,
  )} total_cache_mb=${formatMb(totalCacheBytes)}`,
);
console.log(
  `[SAMPLE] id=${sample?.id || '-'} kind=${sample?.kind || '-'} preview=${sampleVector
    .slice(0, PREVIEW_DIMENSIONS)
    .map((value) => value.toFixed(5))
    .join(',')}`,
);
console.log(
  JSON.stringify(
    {
      model: MODEL_ID,
      cacheDir: CACHE_DIR,
      modelCacheDir: MODEL_CACHE_DIR,
      recordCount: records.length,
      queryCount: dataset.queryCount,
      chunkCount: dataset.chunkCount,
      vectorCount: vectors.length,
      dimension,
      loadMs,
      encodeMs,
      avgEncodeMs: encodeMs / Math.max(1, vectors.length),
      modelCacheMb: Number(formatMb(modelCacheBytes)),
      totalCacheMb: Number(formatMb(totalCacheBytes)),
      sample: {
        id: sample?.id || null,
        kind: sample?.kind || null,
        preview: sampleVector.slice(0, PREVIEW_DIMENSIONS),
      },
    },
    null,
    2,
  ),
);
