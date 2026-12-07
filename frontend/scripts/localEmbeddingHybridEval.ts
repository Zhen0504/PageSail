import { rankLocalEmbeddingChunksByCosine, type LocalEmbeddingProfile } from '../src/offline/localEmbeddingIndex';
import { scoreLocalRagChunks, type LocalRagScoredChunk } from '../src/offline/localRagScoring';
import type { LocalVectorChunk } from '../src/offline/vectorStore';

export type LocalEmbeddingHybridEvalMode = 'bm25' | 'lexical_rrf' | 'vector' | 'hybrid';

export type LocalEmbeddingHybridRankedChunk = {
  chunk: LocalVectorChunk;
  score: number;
};

type RankModeInput = {
  mode: LocalEmbeddingHybridEvalMode;
  query: string;
  chunks: LocalVectorChunk[];
  queryEmbedding: number[];
  embeddingProfile: LocalEmbeddingProfile;
};

const sortByBm25 = (scored: LocalRagScoredChunk[]): LocalEmbeddingHybridRankedChunk[] =>
  [...scored]
    .filter((item) => item.bm25Score > 0)
    .sort((a, b) => {
      const scoreDiff = b.bm25Score - a.bm25Score;
      if (scoreDiff !== 0) {
        return scoreDiff;
      }
      return a.chunk.chunkIndex - b.chunk.chunkIndex;
    })
    .map((item) => ({ chunk: item.chunk, score: item.bm25Score }));

const sortLexicalRrf = (scored: LocalRagScoredChunk[]): LocalEmbeddingHybridRankedChunk[] =>
  scored.map((item) => ({ chunk: item.chunk, score: item.rrfScore }));

export const attachLocalEmbeddingsToChunks = (
  chunks: LocalVectorChunk[],
  chunkVectors: Map<string, number[]>,
  profile: LocalEmbeddingProfile,
): LocalVectorChunk[] =>
  chunks.map((chunk) => ({
    ...chunk,
    embedding: chunkVectors.get(chunk.chunkId) || null,
    embeddingModel: profile.embeddingModel,
    embeddingVersion: profile.embeddingVersion,
    embeddingDim: profile.embeddingDim,
  }));

export const buildProductionVectorRanks = (
  queryEmbedding: number[],
  chunks: LocalVectorChunk[],
  embeddingProfile: LocalEmbeddingProfile,
) =>
  rankLocalEmbeddingChunksByCosine(queryEmbedding, chunks, embeddingProfile).map((item) => ({
    chunkId: item.chunk.chunkId,
    vectorScore: item.vectorScore,
    vectorRank: item.vectorRank,
  }));

export const rankLocalEmbeddingEvalMode = ({
  mode,
  query,
  chunks,
  queryEmbedding,
  embeddingProfile,
}: RankModeInput): LocalEmbeddingHybridRankedChunk[] => {
  const vectorRanked = rankLocalEmbeddingChunksByCosine(queryEmbedding, chunks, embeddingProfile);
  if (mode === 'vector') {
    return vectorRanked.map((item) => ({ chunk: item.chunk, score: item.vectorScore }));
  }

  const lexicalScored = scoreLocalRagChunks(query, chunks);
  if (mode === 'bm25') {
    return sortByBm25(lexicalScored);
  }
  if (mode === 'lexical_rrf') {
    return sortLexicalRrf(lexicalScored);
  }

  const vectorRanks = vectorRanked.map((item) => ({
    chunkId: item.chunk.chunkId,
    vectorScore: item.vectorScore,
    vectorRank: item.vectorRank,
  }));
  return scoreLocalRagChunks(query, chunks, { vectorRanks }).map((item) => ({
    chunk: item.chunk,
    score: item.rrfScore,
  }));
};
