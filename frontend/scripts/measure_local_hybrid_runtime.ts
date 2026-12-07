import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import type { LocalEmbeddingProfile } from '../src/offline/localEmbeddingIndex';
import {
  __resetLocalEmbeddingModelManagerForTests,
  DEFAULT_LOCAL_EMBEDDING_PROFILE,
  markLocalEmbeddingModelReady,
} from '../src/offline/localEmbeddingModelManager';
import { retrieveLocalRagHits } from '../src/offline/localRagRetriever';
import {
  __resetVectorStoreForTests,
  applyVectorSyncDelta,
  updateLocalVectorChunkEmbeddings,
} from '../src/offline/vectorStore';
import { startLocalFirstRag } from '../src/lib/readerRagLocalFirst';

type LocalStorageMock = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  clear: () => void;
};

type RuntimeResult = {
  runs: number;
  chunkCount: number;
  embeddingDim: number;
  topK: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  targetHitAtTopK: boolean;
  vectorHitAtTopK: boolean;
  offlineShouldRequestCloud: boolean;
  offlineSource: string | null;
  onlineShouldRequestCloud: boolean;
  onlineLoading: boolean;
  topHitId: string | null;
  topHitSource: string | null;
  verdict: 'pass' | 'fail';
  failures: string[];
};

const args = new Map<string, string>();
for (let index = 2; index < process.argv.length; index += 1) {
  const item = process.argv[index];
  if (!item.startsWith('--')) {
    continue;
  }
  const key = item.slice(2);
  const next = process.argv[index + 1];
  if (!next || next.startsWith('--')) {
    args.set(key, 'true');
  } else {
    args.set(key, next);
    index += 1;
  }
}

const readNumberArg = (key: string, fallback: number): number => {
  const value = Number(args.get(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

const RUNS = Math.floor(readNumberArg('runs', 60));
const CHUNK_COUNT = Math.floor(readNumberArg('chunks', 1200));
const TOP_K = Math.floor(readNumberArg('top-k', 3));
const MAX_P95_MS = readNumberArg('max-p95-ms', 50);
const MAX_AVG_MS = readNumberArg('max-avg-ms', 50);
const DEVICE_UUID = args.get('device-uuid') || 'local-hybrid-runtime';
const OUTPUT_PATH = path.resolve(
  process.cwd(),
  args.get('output') || '../docs/qa/local-hybrid-runtime.md',
);
const JSON_OUTPUT_PATH = path.resolve(
  process.cwd(),
  args.get('json-output') || '../backend/reports/local_hybrid_runtime.json',
);

// 合成摆拍：embeddingModel 为占位名、向量为 one-hot，仅测排序算术；
// embeddingVersion 对齐 DEFAULT_LOCAL_EMBEDDING_PROFILE 以消除三处版本分裂。
const PROFILE: LocalEmbeddingProfile = {
  embeddingModel: 'runtime-local-embedding',
  embeddingVersion: DEFAULT_LOCAL_EMBEDDING_PROFILE.embeddingVersion,
  embeddingDim: 384,
};

const TARGET_CHUNK_ID = 'runtime-semantic-offline';
const QUERY = '无网状态下隐私低延迟的知识联想保障';

const createLocalStorageMock = (): LocalStorageMock => {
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

const vectorForAxis = (axis: number, strength = 1): number[] =>
  Array.from({ length: PROFILE.embeddingDim }, (_, index) => (index === axis ? strength : 0));

const createFixtureChunks = (chunkCount: number) => {
  const chunks = [
    {
      chunk_id: TARGET_CHUNK_ID,
      doc_id: 'runtime-doc-semantic',
      content: '端侧索引和缓存快照可以在断网时继续提供语义召回，避免把隐私上下文发送到云端。',
      chunk_index: 0,
      source_url: null,
      section_title: '端侧语义检索',
      content_type: 'paragraph',
    },
  ];

  for (let index = 1; index < chunkCount; index += 1) {
    chunks.push({
      chunk_id: `runtime-filler-${index}`,
      doc_id: `runtime-doc-${Math.floor(index / 4)}`,
      content: `移动阅读性能样本 ${index}：缓存、排版、资源治理和普通段落内容。`,
      chunk_index: index,
      source_url: null,
      section_title: '性能样本',
      content_type: 'paragraph',
    });
  }

  return chunks;
};

const seedRuntimeState = () => {
  const localStorage = createLocalStorageMock();
  localStorage.setItem('readverse_device_uuid', DEVICE_UUID);
  (globalThis as { window?: unknown }).window = { localStorage };
  (globalThis as { localStorage?: LocalStorageMock }).localStorage = localStorage;

  __resetVectorStoreForTests();
  __resetLocalEmbeddingModelManagerForTests();

  const chunks = createFixtureChunks(CHUNK_COUNT);
  applyVectorSyncDelta({
    synced: true,
    device_uuid: DEVICE_UUID,
    server_version: 'runtime-v1',
    total_vectors: chunks.length,
    collection_name: 'runtime-local-hybrid',
    is_full_sync: true,
    chunks,
  });

  updateLocalVectorChunkEmbeddings(
    chunks.map((chunk, index) => ({
      chunkId: chunk.chunk_id,
      embedding: index === 0 ? vectorForAxis(0) : vectorForAxis((index % 31) + 1, 0.95),
      embeddingModel: PROFILE.embeddingModel,
      embeddingVersion: PROFILE.embeddingVersion,
    })),
  );
  markLocalEmbeddingModelReady({
    profile: PROFILE,
    cacheBytes: 465 * 1024 * 1024,
  });
};

const percentile = (values: number[], percentileValue: number): number => {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((percentileValue / 100) * sorted.length) - 1);
  return sorted[index];
};

const measure = (): RuntimeResult => {
  const queryEmbedding = vectorForAxis(0);
  const durations: number[] = [];
  let finalHits = retrieveLocalRagHits(QUERY, {
    topK: TOP_K,
    queryEmbedding,
    embeddingProfile: PROFILE,
  });

  for (let run = 0; run < RUNS; run += 1) {
    const startedAt = performance.now();
    finalHits = retrieveLocalRagHits(QUERY, {
      topK: TOP_K,
      queryEmbedding,
      embeddingProfile: PROFILE,
    });
    durations.push(performance.now() - startedAt);
  }

  const offlineDisplayState = startLocalFirstRag(finalHits, false);
  const onlineDisplayState = startLocalFirstRag(finalHits, true);
  const avgMs = durations.reduce((sum, value) => sum + value, 0) / Math.max(1, durations.length);
  const p95Ms = percentile(durations, 95);
  const maxMs = Math.max(...durations, 0);
  const targetHitAtTopK = finalHits.some((hit) => hit.chunk_id === TARGET_CHUNK_ID);
  const vectorHitAtTopK = finalHits.some((hit) => hit.rag_hit_source === 'on_device_vector');

  const failures = [
    !targetHitAtTopK ? `target chunk ${TARGET_CHUNK_ID} missing from topK` : null,
    !vectorHitAtTopK ? 'topK contains no on_device_vector hit' : null,
    offlineDisplayState.shouldRequestCloud ? 'offline local-first still requests cloud' : null,
    offlineDisplayState.source !== 'on_device_vector'
      ? `offline source is ${offlineDisplayState.source || 'none'}`
      : null,
    !onlineDisplayState.shouldRequestCloud ? 'online local-first should keep cloud enhancement pending' : null,
    onlineDisplayState.loading ? 'online local-first should render local hits without loading spinner' : null,
    p95Ms > MAX_P95_MS ? `p95 ${p95Ms.toFixed(3)}ms exceeds ${MAX_P95_MS}ms` : null,
    avgMs > MAX_AVG_MS ? `avg ${avgMs.toFixed(3)}ms exceeds ${MAX_AVG_MS}ms` : null,
  ].filter((failure): failure is string => Boolean(failure));

  return {
    runs: RUNS,
    chunkCount: CHUNK_COUNT,
    embeddingDim: PROFILE.embeddingDim,
    topK: TOP_K,
    avgMs,
    p95Ms,
    maxMs,
    targetHitAtTopK,
    vectorHitAtTopK,
    offlineShouldRequestCloud: offlineDisplayState.shouldRequestCloud,
    offlineSource: offlineDisplayState.source,
    onlineShouldRequestCloud: onlineDisplayState.shouldRequestCloud,
    onlineLoading: onlineDisplayState.loading,
    topHitId: finalHits[0]?.chunk_id ?? null,
    topHitSource: finalHits[0]?.rag_hit_source ?? null,
    verdict: failures.length === 0 ? 'pass' : 'fail',
    failures,
  };
};

const formatMs = (value: number): string => value.toFixed(3);

seedRuntimeState();
const result = measure();
const report = [
  '# Local Hybrid Runtime Report',
  '',
  `Generated at: ${new Date().toISOString()}`,
  `Device UUID: ${DEVICE_UUID}`,
  `Chunks: ${result.chunkCount}`,
  `Embedding dim: ${result.embeddingDim}`,
  `Runs: ${result.runs}`,
  '',
  '## Summary',
  '',
  '| verdict | avg ms | p95 ms | max ms | target hit | vector hit | offline cloud request | online loading |',
  '| --- | ---: | ---: | ---: | --- | --- | --- | --- |',
  `| ${result.verdict} | ${formatMs(result.avgMs)} | ${formatMs(result.p95Ms)} | ${formatMs(result.maxMs)} | ${result.targetHitAtTopK} | ${result.vectorHitAtTopK} | ${result.offlineShouldRequestCloud} | ${result.onlineLoading} |`,
  '',
  '> ⚠️ 上表 avg/p95/max **仅为本地排序算术耗时**（合成 one-hot 向量、手工置 ready），**不含 q8 模型加载与单段 query 编码**。端侧真实端到端延迟（模型加载 + query 编码 + 排序）以浏览器 q8 实测为准，见 `docs/qa/on-device-vector-e2e.md` 的「端侧真实时延」。',
  '',
  '## Thresholds',
  '',
  `- p95 <= ${MAX_P95_MS} ms`,
  `- avg <= ${MAX_AVG_MS} ms`,
  '- offline `startLocalFirstRag(..., false)` must not request cloud',
  '- online `startLocalFirstRag(..., true)` must show local hits without loading spinner',
  '',
  '## Raw Result',
  '',
  '```json',
  JSON.stringify(result, null, 2),
  '```',
  '',
].join('\n');

await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
await mkdir(path.dirname(JSON_OUTPUT_PATH), { recursive: true });
await writeFile(OUTPUT_PATH, report, 'utf-8');
await writeFile(JSON_OUTPUT_PATH, JSON.stringify(result, null, 2), 'utf-8');

console.log(report);

if (result.verdict !== 'pass') {
  process.exitCode = 1;
}
