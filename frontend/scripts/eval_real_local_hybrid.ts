import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { env, pipeline } from '@huggingface/transformers';

import { rankLocalEmbeddingChunksByCosine, type LocalEmbeddingProfile } from '../src/offline/localEmbeddingIndex';
import { DEFAULT_LOCAL_EMBEDDING_PROFILE } from '../src/offline/localEmbeddingModelManager';
import { scoreLocalRagChunks, type LocalRagScoredChunk } from '../src/offline/localRagScoring';
import type { LocalVectorChunk } from '../src/offline/vectorStore';
import { summarizeHybridConclusion } from './realLocalHybridConclusion';
import { summarizeCaseCoverage } from './realLocalHybridCoverage';
import {
  bestRelevanceForDocIds,
  describeRelevance,
  normalizeTitle,
  relevanceForDocId,
  resolveRelevantEvalCases,
  type RelevantTitleSpec,
  type ResolvedRelevanceEvalCase,
} from './realLocalHybridRelevance';

type EvalMode = 'bm25' | 'lexical_rrf' | 'vector' | 'hybrid';

type Args = Map<string, string>;

type ChromaExportChunk = {
  chunkId: string;
  docId: string;
  content: string;
  chunkIndex: number;
  sourceUrl: string | null;
  sectionTitle: string | null;
  contentType: string | null;
  docTitle: string | null;
};

type ChromaExport = {
  collectionName: string;
  deviceUuid: string;
  totalChunks: number;
  chunks: ChromaExportChunk[];
};

type RealEvalCase = {
  id: string;
  query: string;
  expectedTitle: string;
  expectedDocId?: string;
  relatedTitles?: RelevantTitleSpec[];
  rationale: string;
};

type EvalCasesFilePayload = {
  corpusLabel?: string;
  notes?: string[];
  cases?: RealEvalCase[];
};

type EmbeddingRecord = {
  id: string;
  kind: 'query' | 'chunk';
  text: string;
};

type RankedChunk = {
  chunk: LocalVectorChunk;
  score: number;
};

type CaseResult = {
  id: string;
  query: string;
  expectedDocId: string;
  expectedTitle: string;
  relevantTitles: Array<{
    title: string;
    relevance: number;
    reason: string;
    isPrimary: boolean;
  }>;
  mode: EvalMode;
  topDocId: string | null;
  topTitle: string | null;
  topChunkId: string | null;
  hitAt1: boolean;
  recallAt3: boolean;
  gradedHitAt1: number;
  gradedRecallAt3: number;
  topRelevanceLabel: string;
  bestTop3RelevanceLabel: string;
  latencyMs: number;
  top3: Array<{
    docId: string;
    title: string;
    chunkId: string;
    score: number;
  }>;
};

type Summary = {
  mode: EvalMode;
  total: number;
  hitAt1: number;
  recallAt3: number;
  hitRateAt1: number;
  recallRateAt3: number;
  gradedHitAt1: number;
  gradedRecallAt3: number;
  avgLatencyMs: number;
  missesAt3: string[];
};

const args: Args = new Map();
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

if (args.has('help') || args.has('h')) {
  console.log(`Usage: node --import tsx scripts/eval_real_local_hybrid.ts [options]

Options:
  --device-uuid <uuid>          Device UUID to read Chroma chunks from (default: wangshanchong)
  --source-prefix <prefix>      Source URL prefix filter; use "*" for all chunks
  --cases-file <path>           External JSON case file with cases[] and optional corpusLabel/notes
  --corpus-label <label>        Label used in the generated report
  --report-title <markdown>     Markdown H1 used as the report title
  --output <path>               Markdown report path
  --json-output <path>          JSON report path
  --top-k <n>                   Recall cutoff (default: 3)
  --embedding-batch-size <n>    q8 embedding batch size (default: 16)
  --help, -h                    Print this help and exit
`);
  process.exit(0);
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendDir, '..');
const backendDir = path.join(repoRoot, 'backend');
const pythonPath = path.join(backendDir, '.venv/bin/python');

const DEVICE_UUID = args.get('device-uuid') || 'wangshanchong';
const SOURCE_PREFIX = args.get('source-prefix') || 'local://rag_test_docs/';
const CASES_FILE = args.get('cases-file');
const CORPUS_LABEL = args.get('corpus-label') || (CASES_FILE ? '真实有机语料' : '当前设备空间构造样本');
const TOP_K = Number(args.get('top-k') || 3);
const EMBEDDING_BATCH_SIZE = Math.max(1, Number(args.get('embedding-batch-size') || 16));
const MODEL_ID = process.env.LOCAL_EMBEDDING_MODEL || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const REMOTE_HOST = process.env.TRANSFORMERS_REMOTE_HOST || process.env.HF_ENDPOINT || 'https://huggingface.co';
const CACHE_DIR = path.resolve(process.cwd(), '.cache/transformers');
const MODEL_CACHE_DIR = path.join(CACHE_DIR, ...MODEL_ID.split('/'));
const DEFAULT_REPORT_TITLE = CASES_FILE ? '# 真实有机语料端侧 Hybrid 对比报告' : '# 端侧检索级真实数据 Hybrid 对比报告';
const REPORT_TITLE = args.get('report-title') || DEFAULT_REPORT_TITLE;
const OUTPUT_PATH = path.resolve(
  process.cwd(),
  args.get('output') || '../docs/qa/real-local-hybrid-comparison.md',
);
const JSON_OUTPUT_PATH = path.resolve(
  process.cwd(),
  args.get('json-output') || '../backend/reports/real_local_hybrid_comparison.json',
);

const near = (title: string, reason: string, relevance = 0.5): RelevantTitleSpec => ({
  title,
  relevance,
  reason,
});

const REAL_EVAL_CASES: RealEvalCase[] = [
  {
    id: 'real-memory-compression',
    query: '手机上模型太占空间时如何压缩权重',
    expectedTitle: '模型量化与内存压缩实践',
    relatedTitles: [
      near('移动端算力约束下的实时检索', '同属端侧资源预算与性能约束。'),
      near('NPU 与异构计算调度', '压缩权重与硬件调度共同影响端侧推理可行性。'),
    ],
    rationale: '低词面重叠地询问端侧模型体积和权重压缩。',
  },
  {
    id: 'real-heterogeneous-scheduling',
    query: 'CPU GPU NPU 应该怎样分工跑推理',
    expectedTitle: 'NPU 与异构计算调度',
    relatedTitles: [
      near('移动端算力约束下的实时检索', '同属移动端推理资源调度。'),
      near('模型量化与内存压缩实践', '模型压缩会改变 CPU/GPU/NPU 的负载选择。'),
    ],
    rationale: '用硬件分工表达异构计算调度。',
  },
  {
    id: 'real-edge-cloud-resilience',
    query: '断网后还能读，复杂问题再交给云端怎么设计',
    expectedTitle: '端云协同与离线容灾设计',
    relatedTitles: [
      near('移动端长文阅读中的 RAG 增强', '长文阅读场景同样涉及端云协同与本地兜底。'),
      near('断点续读与上下文连续性', '离线继续阅读与上下文连续性相关。'),
    ],
    rationale: '同时覆盖离线容灾和端云协同。',
  },
  {
    id: 'real-privacy-isolation',
    query: '个人阅读记录和思考内容如何避免泄露',
    expectedTitle: '隐私保护与本地知识库隔离',
    relatedTitles: [
      near('端云协同与离线容灾设计', '端云边界决定哪些数据留在本地。'),
      near('多文档联想中的引用可信度', '可信引用也涉及来源边界与可追溯性。'),
    ],
    rationale: '用隐私泄露风险改写知识库隔离主题。',
  },
  {
    id: 'real-long-reading-context',
    query: '读长文时忘了前文定义，系统怎样补上下文',
    expectedTitle: '移动端长文阅读中的 RAG 增强',
    relatedTitles: [
      near('断点续读与上下文连续性', '补上下文与恢复上次阅读思路高度相关。'),
      near('多文档联想中的引用可信度', '补上下文时需要引用可信来源。'),
    ],
    rationale: '从用户痛点表达长文 RAG 增强。',
  },
  {
    id: 'real-viewport-trigger',
    query: '滚动阅读时什么时候触发提示最合适',
    expectedTitle: '段落级触发策略与视口判定',
    relatedTitles: [
      near('断点续读与上下文连续性', '滚动位置与阅读上下文连续性相关。'),
      near('弱打扰提示设计与认知负荷', '提示触发时机也影响打扰强度。'),
    ],
    rationale: '用滚动和提示时机表达视口判定。',
  },
  {
    id: 'real-dedup-noise',
    query: '连续段落反复出现相同提示怎么去掉噪声',
    expectedTitle: '移动端 RAG 结果去重与降噪',
    relatedTitles: [
      near('阅读助手中的误提示治理', '重复噪声属于误提示治理的一类。'),
      near('重排策略：主题、术语、方法论三级排序', '排序策略会影响重复结果是否被压下去。'),
    ],
    rationale: '以重复提示和噪声治理表达去重需求。',
  },
  {
    id: 'real-weak-interruption',
    query: 'AI 提醒不要打断阅读应该怎么呈现',
    expectedTitle: '弱打扰提示设计与认知负荷',
    relatedTitles: [
      near('阅读助手中的误提示治理', '无效提醒会增加认知负荷。'),
      near('段落级触发策略与视口判定', '触发时机决定提醒是否打断阅读。'),
    ],
    rationale: '用体验表达弱打扰和认知负荷。',
  },
  {
    id: 'real-rerank-policy',
    query: '检索结果只靠相似度不够时怎样重新排序',
    expectedTitle: '重排策略：主题、术语、方法论三级排序',
    relatedTitles: [
      near('移动端 RAG 结果去重与降噪', '重排也用于降低噪声和重复结果。'),
      near('多文档联想中的引用可信度', '重排后的结果需要服务可信引用。'),
    ],
    rationale: '用重新排序表达 rerank 策略。',
  },
  {
    id: 'real-resume-context',
    query: '重新打开文章时如何恢复上次的思路',
    expectedTitle: '断点续读与上下文连续性',
    relatedTitles: [
      near('移动端长文阅读中的 RAG 增强', '恢复思路需要长文上下文补全。'),
      near('段落级触发策略与视口判定', '恢复位置与当前视口段落相关。'),
    ],
    rationale: '用恢复思路表达断点续读。',
  },
  {
    id: 'real-citation-trust',
    query: '联想提示凭什么可信，应该展示哪些引用',
    expectedTitle: '多文档联想中的引用可信度',
    relatedTitles: [
      near('移动端长文阅读中的 RAG 增强', '联想提示的可信度服务长文 RAG 体验。'),
      near('阅读体验指标体系与 A/B 测试', '可信提示是否改善体验需要指标验证。'),
    ],
    rationale: '用可信依据表达引用可信度。',
  },
  {
    id: 'real-mobile-runtime-budget',
    query: '移动设备上实时检索如何避免耗电发热卡顿',
    expectedTitle: '移动端算力约束下的实时检索',
    relatedTitles: [
      near('模型量化与内存压缩实践', '压缩模型是降低耗电发热的一种方式。'),
      near('NPU 与异构计算调度', '异构调度直接影响卡顿与发热。'),
    ],
    rationale: '用耗电发热卡顿表达移动算力约束。',
  },
  {
    id: 'real-mistaken-hints',
    query: '阅读助手经常给无用提示时如何治理',
    expectedTitle: '阅读助手中的误提示治理',
    relatedTitles: [
      near('移动端 RAG 结果去重与降噪', '无用提示常来自噪声召回。'),
      near('弱打扰提示设计与认知负荷', '误提示会造成额外打扰。'),
    ],
    rationale: '用无用提示表达误提示治理。',
  },
  {
    id: 'real-actionable-hints',
    query: '提示不只展示信息，还能引导下一步行动',
    expectedTitle: '从联想到行动：可执行提示模板',
    relatedTitles: [
      near('弱打扰提示设计与认知负荷', '行动提示需要控制打扰强度。'),
      near('阅读体验指标体系与 A/B 测试', '可执行提示的效果需要体验指标验证。'),
    ],
    rationale: '用行动引导表达可执行提示模板。',
  },
  {
    id: 'real-experience-metrics',
    query: '怎么判断 RAG 提示真的改善阅读体验',
    expectedTitle: '阅读体验指标体系与 A/B 测试',
    relatedTitles: [
      near('从联想到行动：可执行提示模板', '行动转化是体验改善的一个指标。'),
      near('阅读助手中的误提示治理', '误提示减少也是体验指标的一部分。'),
    ],
    rationale: '用效果判断表达体验指标与 A/B 测试。',
  },
];

env.remoteHost = REMOTE_HOST;
env.cacheDir = CACHE_DIR;
env.useFSCache = true;

const formatMs = (value: number): string => value.toFixed(2);
const formatPercent = (value: number): string => `${(value * 100).toFixed(2)}%`;
const formatMb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(2);
const mdCell = (value: string | number | boolean | null | undefined): string =>
  String(value ?? '-').replace(/\|/g, '\\|').replace(/\n/g, '<br>');

const loadEvalCases = async (): Promise<{ cases: RealEvalCase[]; corpusLabel: string; notes: string[] }> => {
  if (!CASES_FILE) {
    return {
      cases: REAL_EVAL_CASES,
      corpusLabel: CORPUS_LABEL,
      notes: [
        '默认 case 集来自当前设备空间构造样本，仅用于管线与排序口径回归。',
      ],
    };
  }

  const payload = JSON.parse(await readFile(path.resolve(process.cwd(), CASES_FILE), 'utf8')) as EvalCasesFilePayload;
  if (!Array.isArray(payload.cases) || payload.cases.length === 0) {
    throw new Error(`cases-file must contain a non-empty cases array: ${CASES_FILE}`);
  }

  const seen = new Set<string>();
  for (const testCase of payload.cases) {
    if (!testCase || typeof testCase !== 'object') {
      throw new Error(`cases-file contains an invalid case object: ${CASES_FILE}`);
    }
    if (!testCase.id?.trim() || !testCase.query?.trim() || !testCase.expectedTitle?.trim()) {
      throw new Error(`cases-file case requires id/query/expectedTitle: ${JSON.stringify(testCase)}`);
    }
    if (seen.has(testCase.id)) {
      throw new Error(`cases-file contains duplicate case id: ${testCase.id}`);
    }
    seen.add(testCase.id);
  }

  return {
    cases: payload.cases,
    corpusLabel: payload.corpusLabel || CORPUS_LABEL,
    notes: payload.notes || [],
  };
};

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

const pullChromaChunks = (): ChromaExport => {
  const pythonCode = `
import json
import os
from app.core.db import get_supabase_client
from app.utils.chroma_client import get_or_create_collection

DEVICE_UUID = ${JSON.stringify(DEVICE_UUID)}
for key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
    os.environ.pop(key, None)
collection = get_or_create_collection()
result = collection.get(where={"device_uuid": DEVICE_UUID}, include=["documents", "metadatas"])
ids = result.get("ids") or []
documents = result.get("documents") or []
metadatas = result.get("metadatas") or []
doc_titles = {}
try:
    db = get_supabase_client()
    rows = db.table("documents").select("id,title").eq("device_uuid", DEVICE_UUID).execute().data or []
    doc_titles = {str(row.get("id", "")): str(row.get("title") or "") for row in rows}
except Exception:
    doc_titles = {}
chunks = []
for idx, chunk_id in enumerate(ids):
    metadata = metadatas[idx] if idx < len(metadatas) and isinstance(metadatas[idx], dict) else {}
    doc_id = str(metadata.get("doc_id", ""))
    chunks.append({
        "chunkId": str(chunk_id),
        "docId": doc_id,
        "content": str(documents[idx] if idx < len(documents) else ""),
        "chunkIndex": int(metadata.get("chunk_index", idx)),
        "sourceUrl": str(metadata.get("source_url", "")) or None,
        "sectionTitle": str(metadata.get("section_title", "")) or None,
        "contentType": str(metadata.get("content_type", "")) or None,
        "docTitle": doc_titles.get(doc_id) or None,
    })
print(json.dumps({
    "collectionName": getattr(collection, "name", ""),
    "deviceUuid": DEVICE_UUID,
    "totalChunks": len(ids),
    "chunks": chunks,
}, ensure_ascii=False))
`;

  const raw = execFileSync(pythonPath, ['-c', pythonCode], {
    cwd: backendDir,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return JSON.parse(raw) as ChromaExport;
};

const toLocalChunk = (chunk: ChromaExportChunk): LocalVectorChunk => ({
  chunkId: chunk.chunkId,
  docId: chunk.docId,
  content: chunk.content,
  chunkIndex: chunk.chunkIndex,
  sourceUrl: chunk.sourceUrl,
  sectionTitle: chunk.sectionTitle,
  contentType: chunk.contentType,
  docTitle: chunk.docTitle,
  lastAccessedAt: null,
  embedding: null,
  embeddingModel: null,
  embeddingDim: null,
  embeddingVersion: null,
});

const chunkText = (chunk: LocalVectorChunk): string =>
  [chunk.sectionTitle, chunk.contentType, chunk.content].filter(Boolean).join('\n');

const inferDocTitleById = (chunks: LocalVectorChunk[]): Map<string, string> => {
  const map = new Map<string, string>();
  for (const chunk of [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex)) {
    if (map.has(chunk.docId)) {
      continue;
    }
    const sourceName = chunk.sourceUrl?.split('/').pop()?.replace(/^\d+_/, '').replace(/\.md$/, '') || '';
    map.set(chunk.docId, normalizeTitle(chunk.docTitle || chunk.sectionTitle || sourceName || chunk.docId));
  }
  return map;
};

const matchesSourceFilter = (chunk: ChromaExportChunk): boolean => {
  if (!SOURCE_PREFIX || SOURCE_PREFIX === '*') {
    return true;
  }
  return Boolean(chunk.sourceUrl?.startsWith(SOURCE_PREFIX));
};

const tensorToVectors = (data: ArrayLike<number>, batchSize: number, dimension: number): number[][] =>
  Array.from({ length: batchSize }, (_, rowIndex) => {
    const start = rowIndex * dimension;
    return Array.from({ length: dimension }, (_, dimensionIndex) => Number(data[start + dimensionIndex]));
  });

const sortByBm25 = (scored: LocalRagScoredChunk[]): RankedChunk[] =>
  [...scored]
    .filter((item) => item.bm25Score > 0)
    .sort((a, b) => b.bm25Score - a.bm25Score || a.chunk.chunkIndex - b.chunk.chunkIndex)
    .map((item) => ({ chunk: item.chunk, score: item.bm25Score }));

const sortLexicalRrf = (scored: LocalRagScoredChunk[]): RankedChunk[] =>
  scored.map((item) => ({ chunk: item.chunk, score: item.rrfScore }));

const evaluateCase = (
  mode: EvalMode,
  testCase: ResolvedRelevanceEvalCase<RealEvalCase>,
  chunks: LocalVectorChunk[],
  queryVectors: Map<string, number[]>,
  profile: LocalEmbeddingProfile,
  docTitleById: Map<string, string>,
): CaseResult => {
  const startedAt = performance.now();
  const queryVector = queryVectors.get(testCase.id) || [];
  const vectorRanked = rankLocalEmbeddingChunksByCosine(queryVector, chunks, profile);
  const vectorRanks = vectorRanked.map((item) => ({
    chunkId: item.chunk.chunkId,
    vectorScore: item.vectorScore,
    vectorRank: item.vectorRank,
  }));
  const lexicalScored = scoreLocalRagChunks(testCase.query, chunks);
  const hybridScored = scoreLocalRagChunks(testCase.query, chunks, { vectorRanks });
  const ranked =
    mode === 'bm25'
      ? sortByBm25(lexicalScored)
      : mode === 'lexical_rrf'
        ? sortLexicalRrf(lexicalScored)
        : mode === 'vector'
          ? vectorRanked.map((item) => ({ chunk: item.chunk, score: item.vectorScore }))
          : hybridScored.map((item) => ({ chunk: item.chunk, score: item.rrfScore }));
  const latencyMs = performance.now() - startedAt;
  const topK = ranked.slice(0, TOP_K);
  const topDocId = topK[0]?.chunk.docId || null;
  const topChunkId = topK[0]?.chunk.chunkId || null;
  const topTitle = topDocId ? docTitleById.get(topDocId) || topDocId : null;
  const topDocIds = topK.map((item) => item.chunk.docId);
  const gradedHitAt1 = relevanceForDocId(testCase.relevantDocs, topDocId);
  const gradedRecallAt3 = bestRelevanceForDocIds(testCase.relevantDocs, topDocIds);

  return {
    id: testCase.id,
    query: testCase.query,
    expectedDocId: testCase.expectedDocId,
    expectedTitle: testCase.expectedTitle,
    relevantTitles: testCase.relevantDocs.map((item) => ({
      title: item.title,
      relevance: item.relevance,
      reason: item.reason,
      isPrimary: item.isPrimary,
    })),
    mode,
    topDocId,
    topTitle,
    topChunkId,
    hitAt1: topDocId === testCase.expectedDocId,
    recallAt3: topDocIds.includes(testCase.expectedDocId),
    gradedHitAt1,
    gradedRecallAt3,
    topRelevanceLabel: describeRelevance(gradedHitAt1),
    bestTop3RelevanceLabel: describeRelevance(gradedRecallAt3),
    latencyMs,
    top3: topK.map((item) => ({
      docId: item.chunk.docId,
      title: docTitleById.get(item.chunk.docId) || item.chunk.docId,
      chunkId: item.chunk.chunkId,
      score: item.score,
    })),
  };
};

const summarize = (mode: EvalMode, results: CaseResult[]): Summary => {
  const modeResults = results.filter((item) => item.mode === mode);
  const hitAt1 = modeResults.filter((item) => item.hitAt1).length;
  const recallAt3 = modeResults.filter((item) => item.recallAt3).length;
  const gradedHitAt1 =
    modeResults.reduce((sum, item) => sum + item.gradedHitAt1, 0) / Math.max(1, modeResults.length);
  const gradedRecallAt3 =
    modeResults.reduce((sum, item) => sum + item.gradedRecallAt3, 0) / Math.max(1, modeResults.length);
  const avgLatencyMs =
    modeResults.reduce((sum, item) => sum + item.latencyMs, 0) / Math.max(1, modeResults.length);
  return {
    mode,
    total: modeResults.length,
    hitAt1,
    recallAt3,
    hitRateAt1: hitAt1 / Math.max(1, modeResults.length),
    recallRateAt3: recallAt3 / Math.max(1, modeResults.length),
    gradedHitAt1,
    gradedRecallAt3,
    avgLatencyMs,
    missesAt3: modeResults.filter((item) => !item.recallAt3).map((item) => item.id),
  };
};

const compareCases = (results: CaseResult[]) => {
  const bm25ById = new Map(results.filter((item) => item.mode === 'bm25').map((item) => [item.id, item]));
  const hybridById = new Map(results.filter((item) => item.mode === 'hybrid').map((item) => [item.id, item]));
  return [...bm25ById.entries()].map(([id, bm25]) => {
    const hybrid = hybridById.get(id);
    const outcome =
      !bm25.recallAt3 && hybrid?.recallAt3
        ? 'improved'
        : bm25.recallAt3 && !hybrid?.recallAt3
          ? 'regressed'
          : bm25.recallAt3 && hybrid?.recallAt3
          ? 'both_hit'
          : 'both_miss';
    const gradedDeltaAt3 = (hybrid?.gradedRecallAt3 ?? 0) - bm25.gradedRecallAt3;
    const gradedOutcome =
      gradedDeltaAt3 > 0 ? 'graded_improved' : gradedDeltaAt3 < 0 ? 'graded_regressed' : 'graded_tied';
    return {
      id,
      query: bm25.query,
      expectedTitle: bm25.expectedTitle,
      relevantTitles: bm25.relevantTitles,
      bm25TopTitle: bm25.topTitle,
      bm25RecallAt3: bm25.recallAt3,
      bm25TopRelevance: bm25.gradedHitAt1,
      bm25BestRelevanceAt3: bm25.gradedRecallAt3,
      hybridTopTitle: hybrid?.topTitle || null,
      hybridRecallAt3: Boolean(hybrid?.recallAt3),
      hybridTopRelevance: hybrid?.gradedHitAt1 ?? 0,
      hybridBestRelevanceAt3: hybrid?.gradedRecallAt3 ?? 0,
      outcome,
      gradedOutcome,
    };
  });
};

const buildReport = (payload: {
  exportData: ChromaExport;
  sourceChunks: ChromaExportChunk[];
  chunks: LocalVectorChunk[];
  excludedChunks: number;
  docTitleById: Map<string, string>;
  allCases: RealEvalCase[];
  skippedCases: RealEvalCase[];
  corpusLabel: string;
  reportNotes: string[];
  modelCacheMb: number;
  loadMs: number;
  encodeMs: number;
  embeddingBatchSize: number;
  dimension: number;
  summaries: Summary[];
  comparisons: ReturnType<typeof compareCases>;
  results: CaseResult[];
}) => {
  const bm25 = payload.summaries.find((item) => item.mode === 'bm25');
  const hybrid = payload.summaries.find((item) => item.mode === 'hybrid');
  const vector = payload.summaries.find((item) => item.mode === 'vector');
  const recallImprovedCaseIds = payload.comparisons
    .filter((item) => item.outcome === 'improved')
    .map((item) => item.id);
  const recallRegressedCaseIds = payload.comparisons
    .filter((item) => item.outcome === 'regressed')
    .map((item) => item.id);
  const { conclusion, conclusionLabel: rawConclusionLabel, hitAt1Outcome, recallAt3Outcome, deltaHitAt1, deltaRecallAt3 } =
    summarizeHybridConclusion({
      bm25: bm25 ? { hitAt1: bm25.hitAt1, recallAt3: bm25.recallAt3, total: bm25.total } : undefined,
      hybrid: hybrid ? { hitAt1: hybrid.hitAt1, recallAt3: hybrid.recallAt3, total: hybrid.total } : undefined,
      vector: vector ? { hitAt1: vector.hitAt1, total: vector.total } : undefined,
      recallImprovedCaseIds,
      recallRegressedCaseIds,
    });
  const conclusionLabel = rawConclusionLabel.replace('当前设备空间构造样本', payload.corpusLabel);

  const matchedCases = payload.summaries[0]?.total ?? 0;
  const coverage = summarizeCaseCoverage(matchedCases, payload.allCases.length);
  const casesSourceLine = CASES_FILE ? `Cases file: ${path.resolve(process.cwd(), CASES_FILE)}` : 'Cases file: built-in fixture';
  const dynamicNotes = [
    `- Corpus label: ${payload.corpusLabel}`,
    `- ${casesSourceLine}`,
    CASES_FILE
      ? '- 本报告使用外部 case 文件；只要 source filter 指向真实网页来源，就不会混用 `rag_test_docs` / seed docs。'
      : '- 默认 case 集仍是构造样本；它只用于排序回归，不代表真实有机语料质量。',
    ...payload.reportNotes.map((note) => `- ${note}`),
  ];

  const lines = [
    REPORT_TITLE,
    '',
    `Generated at: ${new Date().toISOString()}`,
    'Scope: 端侧检索级 / 端侧语义检索验证（不含端侧 LLM 生成）',
    `Device UUID: ${DEVICE_UUID}`,
    `Corpus: ${payload.corpusLabel}`,
    `Collection: ${payload.exportData.collectionName}`,
    `Source filter: ${SOURCE_PREFIX}`,
    `Total Chroma chunks: ${payload.exportData.totalChunks}`,
    `Eligible chunks: ${payload.chunks.length}`,
    `Eligible docs: ${payload.docTitleById.size}`,
    `Excluded chunks: ${payload.excludedChunks}`,
    `Model: ${MODEL_ID}`,
    `Embedding dim: ${payload.dimension}`,
    `Model cache MB: ${formatMb(payload.modelCacheMb)}`,
    `Load ms: ${formatMs(payload.loadMs)}`,
    `Encode ms: ${formatMs(payload.encodeMs)}`,
    `Embedding batch size: ${payload.embeddingBatchSize}`,
    `Conclusion: ${conclusionLabel}`,
    coverage.reportLine,
    '',
    '## Summary',
    '',
    '| mode | cases | primary Hit@1 | primary Recall@3 | graded@1 avg | graded@3 avg | avg latency ms | primary misses@3 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    ...payload.summaries.map((summary) =>
      [
        summary.mode,
        String(summary.total),
        `${summary.hitAt1}/${summary.total} (${formatPercent(summary.hitRateAt1)})`,
        `${summary.recallAt3}/${summary.total} (${formatPercent(summary.recallRateAt3)})`,
        summary.gradedHitAt1.toFixed(3),
        summary.gradedRecallAt3.toFixed(3),
        formatMs(summary.avgLatencyMs),
        mdCell(summary.missesAt3.length > 0 ? summary.missesAt3.join(', ') : '-'),
      ].map(mdCell).join(' | ').replace(/^/, '| ').replace(/$/, ' |'),
    ),
    '',
    '## BM25 vs Hybrid Cases',
    '',
    '| case | primary expected | relevant titles | BM25 top | BM25 R@3 | BM25 graded@3 | Hybrid top | Hybrid R@3 | Hybrid graded@3 | outcome | graded outcome |',
    '| --- | --- | --- | --- | --- | ---: | --- | --- | ---: | --- | --- |',
    ...payload.comparisons.map((item) =>
      [
        item.id,
        item.expectedTitle,
        item.relevantTitles.map((relevant) => `${relevant.title}=${relevant.relevance}`).join('<br>'),
        item.bm25TopTitle || '-',
        String(item.bm25RecallAt3),
        item.bm25BestRelevanceAt3.toFixed(2),
        item.hybridTopTitle || '-',
        String(item.hybridRecallAt3),
        item.hybridBestRelevanceAt3.toFixed(2),
        item.outcome,
        item.gradedOutcome,
      ].map(mdCell).join(' | ').replace(/^/, '| ').replace(/$/, ' |'),
    ),
    '',
    '## Notes',
    '',
    ...dynamicNotes,
    '- This report evaluates on-device retrieval-level ranking only; it does not run cloud RAG generation.',
    '- 当前没有端侧 LLM，本报告只验证端侧检索与端侧语义检索排序效果。',
    '- 本报告不宣称真实用户效果已经验证，也不把当前样本结果扩展为全量用户闭环；它只说明当前语料与问题集上的端侧检索级对比结果。',
    '- Cases are manually curated semantic paraphrases over the available document titles, with primary expected hits plus graded near-neighbor titles resolved by real Chroma doc ids.',
    '- Primary Hit/Recall remains strict (`expectedTitle` only); graded@1/graded@3 gives partial credit to explicitly listed near-neighbor documents so reasonable adjacent hits are not mislabeled as pure misses.',
    '- Hybrid uses the same local BM25/overlap RRF plus local vector rank shape as Reader-side local retrieval.',
  ];

  if (payload.skippedCases.length > 0) {
    lines.push(
      '',
      '## Skipped Cases',
      '',
      ...payload.skippedCases.map((item) => `- ${item.id}: missing expected title ${item.expectedTitle}`),
    );
  }

  lines.push('', '## Raw Result', '', '```json');
  lines.push(
    JSON.stringify(
      {
        deviceUuid: DEVICE_UUID,
        collectionName: payload.exportData.collectionName,
        sourcePrefix: SOURCE_PREFIX,
        casesFile: CASES_FILE ? path.resolve(process.cwd(), CASES_FILE) : null,
        corpusLabel: payload.corpusLabel,
        totalChromaChunks: payload.exportData.totalChunks,
        eligibleChunks: payload.chunks.length,
        eligibleDocs: payload.docTitleById.size,
        excludedChunks: payload.excludedChunks,
        model: MODEL_ID,
        dimension: payload.dimension,
        modelCacheMb: Number(formatMb(payload.modelCacheMb)),
        loadMs: payload.loadMs,
        encodeMs: payload.encodeMs,
        embeddingBatchSize: payload.embeddingBatchSize,
        scope: 'on_device_retrieval_level',
        conclusion,
        conclusionLabel,
        hitAt1Outcome,
        recallAt3Outcome,
        recallImprovedCaseIds,
        recallRegressedCaseIds,
        hasOnDeviceLlm: false,
        deltaHitAt1,
        deltaRecallAt3,
        relevancePolicy: {
          primaryExpectedTitleScore: 1,
          nearNeighborScore: 0.5,
          primaryMetricsAreStrict: true,
        },
        caseCoverage: coverage,
        summaries: payload.summaries,
        comparisons: payload.comparisons,
        results: payload.results,
      },
      null,
      2,
    ),
  );
  lines.push('```', '');
  return lines.join('\n');
};

const exportData = pullChromaChunks();
const { cases: activeEvalCases, corpusLabel, notes: caseFileNotes } = await loadEvalCases();
const sourceChunks = exportData.chunks.filter(matchesSourceFilter);
const chunks = sourceChunks
  .map(toLocalChunk)
  .filter((chunk) => chunk.content.trim().length > 0)
  .sort((a, b) => a.docId.localeCompare(b.docId) || a.chunkIndex - b.chunkIndex);
const excludedChunks = exportData.chunks.length - sourceChunks.length;
const docTitleById = inferDocTitleById(chunks);
for (const testCase of activeEvalCases) {
  if (testCase.expectedDocId?.trim()) {
    docTitleById.set(testCase.expectedDocId.trim(), normalizeTitle(testCase.expectedTitle));
  }
}
const resolved = resolveRelevantEvalCases(activeEvalCases, docTitleById);
const cases = resolved.cases;
const skippedCases = resolved.skippedCases;
const casesWithMissingRelated = cases.filter((item) => item.missingRelatedTitles.length > 0);

if (chunks.length === 0 || cases.length === 0) {
  throw new Error(
    `No eligible chunks/cases for device=${DEVICE_UUID} sourcePrefix=${SOURCE_PREFIX}. chunks=${chunks.length} cases=${cases.length}`,
  );
}

const records: EmbeddingRecord[] = [
  ...cases.map((testCase) => ({ id: testCase.id, kind: 'query' as const, text: testCase.query })),
  ...chunks.map((chunk) => ({ id: chunk.chunkId, kind: 'chunk' as const, text: chunkText(chunk) })),
];

console.log('[REAL_LOCAL_HYBRID_EVAL] device=%s source_prefix=%s topK=%d', DEVICE_UUID, SOURCE_PREFIX, TOP_K);
console.log('[CORPUS] %s cases=%d cases_file=%s', corpusLabel, activeEvalCases.length, CASES_FILE || 'built-in');
console.log(
  '[DATA] total_chroma_chunks=%d eligible_chunks=%d eligible_docs=%d cases=%d excluded_chunks=%d',
  exportData.totalChunks,
  chunks.length,
  docTitleById.size,
  cases.length,
  excludedChunks,
);
const caseCoverage = summarizeCaseCoverage(cases.length, activeEvalCases.length);
console.log('[COVERAGE] matched=%d total=%d rate=%s', caseCoverage.matched, caseCoverage.total, formatPercent(caseCoverage.rate));
if (!caseCoverage.isComplete) {
  console.warn(
    '[WARNING] %d 条用例因 expectedTitle 未匹配到 Chroma 文档被跳过（Summary 分母仅为 matched，勿读成全过）：%s',
    skippedCases.length,
    skippedCases.map((item) => `${item.id}(${item.expectedTitle})`).join(', '),
  );
}
if (casesWithMissingRelated.length > 0) {
  console.warn(
    '[WARNING] %d 条用例存在 relatedTitles 未匹配，graded 分会忽略这些近邻：%s',
    casesWithMissingRelated.length,
    casesWithMissingRelated.map((item) => `${item.id}(${item.missingRelatedTitles.join('、')})`).join(', '),
  );
}
console.log(`[MODEL] ${MODEL_ID}`);
console.log(`[CACHE_DIR] ${CACHE_DIR}`);

const loadStartedAt = performance.now();
const extractor = await pipeline('feature-extraction', MODEL_ID, { dtype: 'q8' });
const loadMs = performance.now() - loadStartedAt;

const encodeStartedAt = performance.now();
const queryVectors = new Map<string, number[]>();
const chunkVectors = new Map<string, number[]>();
let dimension = 0;

console.log('[ENCODE] records=%d batch_size=%d', records.length, EMBEDDING_BATCH_SIZE);
for (let start = 0; start < records.length; start += EMBEDDING_BATCH_SIZE) {
  const batchRecords = records.slice(start, start + EMBEDDING_BATCH_SIZE);
  const output = await extractor(batchRecords.map((record) => record.text), { pooling: 'mean', normalize: true });
  if (output.dims.length !== 2) {
    throw new Error(`Expected pooled embeddings with 2 dims, got ${output.dims.join('x')}`);
  }

  const [batchSize, batchDimension] = output.dims;
  if (batchSize !== batchRecords.length) {
    throw new Error(`Embedding batch size mismatch: expected ${batchRecords.length}, got ${batchSize}`);
  }
  if (dimension === 0) {
    dimension = batchDimension;
  } else if (dimension !== batchDimension) {
    throw new Error(`Embedding dimension changed during encoding: ${dimension} -> ${batchDimension}`);
  }

  const vectors = tensorToVectors(output.data as ArrayLike<number>, batchSize, batchDimension);
  batchRecords.forEach((record, index) => {
    if (record.kind === 'query') {
      queryVectors.set(record.id, vectors[index] || []);
    } else {
      chunkVectors.set(record.id, vectors[index] || []);
    }
  });
  output.dispose?.();
  const encoded = Math.min(start + EMBEDDING_BATCH_SIZE, records.length);
  console.log('[ENCODE] %d/%d', encoded, records.length);
}
const encodeMs = performance.now() - encodeStartedAt;

if (dimension <= 0) {
  throw new Error('No embeddings were encoded');
}

const profile: LocalEmbeddingProfile = {
  embeddingModel: MODEL_ID,
  embeddingVersion: DEFAULT_LOCAL_EMBEDDING_PROFILE.embeddingVersion,
  embeddingDim: dimension,
};
const embeddedChunks: LocalVectorChunk[] = chunks.map((chunk) => ({
  ...chunk,
  embedding: chunkVectors.get(chunk.chunkId) || null,
  embeddingModel: MODEL_ID,
  embeddingVersion: profile.embeddingVersion,
  embeddingDim: dimension,
}));

const modes: EvalMode[] = ['bm25', 'lexical_rrf', 'vector', 'hybrid'];
const results = modes.flatMap((mode) =>
  cases.map((testCase) => evaluateCase(mode, testCase, embeddedChunks, queryVectors, profile, docTitleById)),
);
const summaries = modes.map((mode) => summarize(mode, results));
const comparisons = compareCases(results);
const modelCacheMb = await directorySize(MODEL_CACHE_DIR);

console.log('| mode | cases | primary Hit@1 | primary Recall@3 | graded@1 avg | graded@3 avg | avg_latency_ms | primary misses@3 |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
for (const summary of summaries) {
  console.log(
    [
      summary.mode,
      String(summary.total),
      `${summary.hitAt1}/${summary.total} (${formatPercent(summary.hitRateAt1)})`,
      `${summary.recallAt3}/${summary.total} (${formatPercent(summary.recallRateAt3)})`,
      summary.gradedHitAt1.toFixed(3),
      summary.gradedRecallAt3.toFixed(3),
      formatMs(summary.avgLatencyMs),
      summary.missesAt3.length > 0 ? summary.missesAt3.join(',') : '-',
    ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'),
  );
}

const report = buildReport({
  exportData,
  sourceChunks,
  chunks,
  excludedChunks,
  docTitleById,
  allCases: activeEvalCases,
  skippedCases,
  corpusLabel,
  reportNotes: caseFileNotes,
  modelCacheMb,
  loadMs,
  encodeMs,
  embeddingBatchSize: EMBEDDING_BATCH_SIZE,
  dimension,
  summaries,
  comparisons,
  results,
});

await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
await mkdir(path.dirname(JSON_OUTPUT_PATH), { recursive: true });
await writeFile(OUTPUT_PATH, report, 'utf8');
await writeFile(JSON_OUTPUT_PATH, JSON.stringify(JSON.parse(report.match(/```json\n([\s\S]*)\n```\n$/)?.[1] || '{}'), null, 2), 'utf8');

console.log('');
console.log(`[REPORT] ${OUTPUT_PATH}`);
console.log(`[JSON] ${JSON_OUTPUT_PATH}`);
