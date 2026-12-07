import { markVectorDocAccessed, readLocalVectorStore } from './vectorStore';
import { scoreLocalRagChunks, type LocalRagScoredChunk } from './localRagScoring';
import { rankLocalEmbeddingChunksByCosine, type LocalEmbeddingProfile } from './localEmbeddingIndex';
import { readLocalEmbeddingModelState } from './localEmbeddingModelManager';
import type { RagInlineHit } from '../types/rag';
import type { LocalVectorChunk } from './vectorStore';

// P2-2：端侧最低分兜底——off-topic 段落（语义远 + 词面少）返回 []，避免强行回 topK 造成假关联。
// 端侧最终分是 RRF 相对排名分（范围小、不适合绝对阈值），故用「语义 cosine 或 词面重叠」任一达下限判定相关。
const MIN_LOCAL_VECTOR_SCORE = 0.2; // hybrid：cosine 语义相关下限（与云端对称）
const MIN_LOCAL_VECTOR_ONLY_SCORE = 0.65; // 低词面锚点时，只有高置信语义命中才展示
const MIN_LOCAL_OVERLAP_SCORE = 0.1; // 纯词面：query 词重叠率下限
const MIN_LOCAL_SEMANTIC_ANCHOR_OVERLAP_SCORE = 0.12; // 排除泛词后的内容锚点占比

const isLocallyRelevant = (item: LocalRagScoredChunk): boolean => {
  const hasLexicalOverlap = item.overlapScore >= MIN_LOCAL_OVERLAP_SCORE;
  if (hasLexicalOverlap) {
    return true;
  }

  if (item.vectorScore === null || item.vectorScore < MIN_LOCAL_VECTOR_SCORE) {
    return false;
  }

  return (
    item.vectorScore >= MIN_LOCAL_VECTOR_ONLY_SCORE ||
    item.semanticAnchorOverlapScore >= MIN_LOCAL_SEMANTIC_ANCHOR_OVERLAP_SCORE
  );
};

type RetrieveLocalRagOptions = {
  topK?: number;
  excludeDocId?: string;
  queryEmbedding?: number[];
  embeddingProfile?: LocalEmbeddingProfile;
};

type CurrentDocumentRagParagraph = {
  id: string;
  text: string;
};

type RetrieveCurrentDocumentRagOptions = {
  docId: string;
  activeParagraphId: string;
  paragraphs: CurrentDocumentRagParagraph[];
  topK?: number;
};

export const retrieveLocalRagHits = (
  currentText: string,
  options?: RetrieveLocalRagOptions,
): RagInlineHit[] => {
  const topK = Math.max(1, options?.topK || 3);
  const excludeDocId = options?.excludeDocId;
  const snapshot = readLocalVectorStore();
  if (!snapshot || snapshot.chunks.length === 0) {
    return [];
  }

  const candidateChunks = excludeDocId
    ? snapshot.chunks.filter((chunk) => chunk.docId !== excludeDocId)
    : snapshot.chunks;
  const modelState = readLocalEmbeddingModelState({ profile: options?.embeddingProfile });
  const vectorRanks =
    modelState.runtimeMode === 'hybrid_available' && Array.isArray(options?.queryEmbedding)
      ? rankLocalEmbeddingChunksByCosine(options.queryEmbedding, candidateChunks, modelState.profile).map((item) => ({
          chunkId: item.chunk.chunkId,
          vectorScore: item.vectorScore,
          vectorRank: item.vectorRank,
        }))
      : [];
  const scored = scoreLocalRagChunks(currentText, candidateChunks, { vectorRanks })
    .filter(isLocallyRelevant)
    .map((item) => {
      return {
        doc_id: item.chunk.docId,
        chunk_id: item.chunk.chunkId,
        content: item.chunk.content,
        score: item.score,
        embedding_score: item.vectorScore ?? item.bm25Score,
        rag_hit_source: item.vectorRank > 0 ? 'on_device_vector' : 'bm25_local',
        section_title: item.chunk.sectionTitle || null,
        content_type: item.chunk.contentType || null,
      } satisfies RagInlineHit;
    });

  const topHits = scored.slice(0, topK);
  const touchedDocIds = new Set(topHits.map((item) => item.doc_id));
  for (const docId of touchedDocIds) {
    markVectorDocAccessed(docId);
  }

  return topHits;
};

export const retrieveCurrentDocumentRagHits = (
  currentText: string,
  options: RetrieveCurrentDocumentRagOptions,
): RagInlineHit[] => {
  const topK = Math.max(1, options.topK || 3);
  const chunks: LocalVectorChunk[] = options.paragraphs
    .map((paragraph, index) => ({
      chunkId: `current-doc:${paragraph.id}`,
      docId: options.docId,
      content: paragraph.text,
      chunkIndex: index,
      sectionTitle: '当前文章上下文',
      contentType: 'current_document_context',
    }))
    .filter((chunk) => chunk.content.trim() && chunk.chunkId !== `current-doc:${options.activeParagraphId}`);

  return scoreLocalRagChunks(currentText, chunks)
    .filter(isLocallyRelevant)
    .slice(0, topK)
    .map((item) => ({
      doc_id: item.chunk.docId,
      chunk_id: item.chunk.chunkId,
      content: item.chunk.content,
      score: item.score,
      embedding_score: item.bm25Score,
      rag_hit_source: 'bm25_local',
      section_title: item.chunk.sectionTitle || null,
      content_type: item.chunk.contentType || null,
    }));
};
