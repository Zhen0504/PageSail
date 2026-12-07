import { performance } from 'node:perf_hooks';

import { createLocalRagEvalChunks, localRagEvalCases } from '../src/offline/localRagEvalFixture';
import { scoreLocalRagChunks, type LocalRagScoredChunk } from '../src/offline/localRagScoring';

type EvalGroup = 'lexical-friendly' | 'semantic-gap';
type BaselineMode = 'bm25' | 'overlap' | 'rrf';

type CaseResult = {
  id: string;
  expectedTopChunkId: string;
  topChunkId: string | null;
  hitAt1: boolean;
  hitAt3: boolean;
  latencyMs: number;
};

type Summary = {
  group: EvalGroup;
  mode: BaselineMode;
  total: number;
  hitAt1: number;
  recallAt3: number;
  hitRateAt1: number;
  recallRateAt3: number;
  avgLatencyMs: number;
  missesAt3: string[];
};

const TOP_K = 3;

const sortForMode = (scored: LocalRagScoredChunk[], mode: BaselineMode): LocalRagScoredChunk[] => {
  if (mode === 'rrf') {
    return scored;
  }

  const scoreSelector =
    mode === 'bm25'
      ? (item: LocalRagScoredChunk) => item.bm25Score
      : (item: LocalRagScoredChunk) => item.overlapScore;

  return [...scored]
    .filter((item) => scoreSelector(item) > 0)
    .sort((a, b) => {
      const scoreDiff = scoreSelector(b) - scoreSelector(a);
      if (scoreDiff !== 0) {
        return scoreDiff;
      }
      return a.chunk.chunkIndex - b.chunk.chunkIndex;
    });
};

const evaluateCase = (
  testCase: (typeof localRagEvalCases)[number] & { expectedTopChunkId: string },
  mode: BaselineMode,
): CaseResult => {
  const chunks = createLocalRagEvalChunks();
  const startedAt = performance.now();
  const ranked = sortForMode(scoreLocalRagChunks(testCase.query, chunks), mode);
  const latencyMs = performance.now() - startedAt;
  const topKChunkIds = ranked.slice(0, TOP_K).map((item) => item.chunk.chunkId);

  return {
    id: testCase.id,
    expectedTopChunkId: testCase.expectedTopChunkId,
    topChunkId: topKChunkIds[0] || null,
    hitAt1: topKChunkIds[0] === testCase.expectedTopChunkId,
    hitAt3: topKChunkIds.includes(testCase.expectedTopChunkId),
    latencyMs,
  };
};

const summarize = (group: EvalGroup, mode: BaselineMode): Summary => {
  const cases = localRagEvalCases.filter(
    (item): item is (typeof item) & { group: EvalGroup; expectedTopChunkId: string } =>
      item.group === group && typeof item.expectedTopChunkId === 'string',
  );
  const results = cases.map((testCase) => evaluateCase(testCase, mode));
  const hitAt1 = results.filter((item) => item.hitAt1).length;
  const recallAt3 = results.filter((item) => item.hitAt3).length;
  const avgLatencyMs =
    results.reduce((sum, item) => sum + item.latencyMs, 0) / Math.max(1, results.length);

  return {
    group,
    mode,
    total: results.length,
    hitAt1,
    recallAt3,
    hitRateAt1: hitAt1 / Math.max(1, results.length),
    recallRateAt3: recallAt3 / Math.max(1, results.length),
    avgLatencyMs,
    missesAt3: results.filter((item) => !item.hitAt3).map((item) => item.id),
  };
};

const formatPercent = (value: number): string => `${(value * 100).toFixed(2)}%`;
const formatMs = (value: number): string => value.toFixed(3);

const groups: EvalGroup[] = ['lexical-friendly', 'semantic-gap'];
const modes: BaselineMode[] = ['bm25', 'overlap', 'rrf'];
const summaries = groups.flatMap((group) => modes.map((mode) => summarize(group, mode)));

console.log('[LOCAL_RAG_BASELINE] fixture=localRagEvalFixture topK=3 model=none');
console.log('| group | mode | cases | Hit@1 | Recall@3 | avg_latency_ms | misses@3 |');
console.log('| --- | --- | ---: | ---: | ---: | ---: | --- |');
for (const summary of summaries) {
  console.log(
    [
      summary.group,
      summary.mode,
      String(summary.total),
      `${summary.hitAt1}/${summary.total} (${formatPercent(summary.hitRateAt1)})`,
      `${summary.recallAt3}/${summary.total} (${formatPercent(summary.recallRateAt3)})`,
      formatMs(summary.avgLatencyMs),
      summary.missesAt3.length > 0 ? summary.missesAt3.join(',') : '-',
    ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'),
  );
}

console.log('');
console.log(JSON.stringify({ topK: TOP_K, summaries }, null, 2));
