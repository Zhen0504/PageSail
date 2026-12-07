import type { LocalVectorChunk } from './vectorStore';

export type LocalEmbeddingProfile = {
  embeddingModel: string;
  embeddingVersion: string;
  embeddingDim: number;
};

export type LocalEmbeddingIndexStatus = {
  status: 'empty' | 'ready' | 'needs_rebuild';
  totalChunks: number;
  readyChunks: number;
  rebuildChunks: number;
  missingChunks: number;
  staleChunks: number;
  dimMismatchChunks: number;
};

export type LocalEmbeddingRankedChunk = {
  chunk: LocalVectorChunk;
  vectorScore: number;
  vectorRank: number;
};

const hasValidProfile = (profile: LocalEmbeddingProfile): boolean =>
  profile.embeddingModel.trim().length > 0 &&
  profile.embeddingVersion.trim().length > 0 &&
  Number.isInteger(profile.embeddingDim) &&
  profile.embeddingDim > 0;

const hasUsableEmbedding = (chunk: LocalVectorChunk, profile: LocalEmbeddingProfile): boolean =>
  hasValidProfile(profile) &&
  Array.isArray(chunk.embedding) &&
  chunk.embedding.length === profile.embeddingDim &&
  chunk.embedding.every((value) => Number.isFinite(value)) &&
  chunk.embeddingModel === profile.embeddingModel &&
  chunk.embeddingVersion === profile.embeddingVersion &&
  chunk.embeddingDim === profile.embeddingDim;

const isMissingEmbedding = (chunk: LocalVectorChunk): boolean =>
  !Array.isArray(chunk.embedding) ||
  !chunk.embeddingModel ||
  !chunk.embeddingVersion ||
  typeof chunk.embeddingDim !== 'number';

const isStaleEmbedding = (chunk: LocalVectorChunk, profile: LocalEmbeddingProfile): boolean =>
  !isMissingEmbedding(chunk) &&
  (chunk.embeddingModel !== profile.embeddingModel || chunk.embeddingVersion !== profile.embeddingVersion);

const hasDimMismatch = (chunk: LocalVectorChunk, profile: LocalEmbeddingProfile): boolean =>
  !isMissingEmbedding(chunk) &&
  !isStaleEmbedding(chunk, profile) &&
  (!Array.isArray(chunk.embedding) ||
    chunk.embedding.length !== profile.embeddingDim ||
    chunk.embeddingDim !== profile.embeddingDim ||
    chunk.embedding.some((value) => !Number.isFinite(value)));

export const getLocalEmbeddingRebuildChunks = (
  chunks: LocalVectorChunk[],
  profile: LocalEmbeddingProfile,
): LocalVectorChunk[] => chunks.filter((chunk) => !hasUsableEmbedding(chunk, profile));

export const inspectLocalEmbeddingIndex = (
  chunks: LocalVectorChunk[],
  profile: LocalEmbeddingProfile,
): LocalEmbeddingIndexStatus => {
  if (chunks.length === 0) {
    return {
      status: 'empty',
      totalChunks: chunks.length,
      readyChunks: 0,
      rebuildChunks: chunks.length,
      missingChunks: chunks.length,
      staleChunks: 0,
      dimMismatchChunks: 0,
    };
  }

  if (!hasValidProfile(profile)) {
    return {
      status: 'needs_rebuild',
      totalChunks: chunks.length,
      readyChunks: 0,
      rebuildChunks: chunks.length,
      missingChunks: 0,
      staleChunks: 0,
      dimMismatchChunks: 0,
    };
  }

  let readyChunks = 0;
  let missingChunks = 0;
  let staleChunks = 0;
  let dimMismatchChunks = 0;

  for (const chunk of chunks) {
    if (hasUsableEmbedding(chunk, profile)) {
      readyChunks += 1;
      continue;
    }
    if (isMissingEmbedding(chunk)) {
      missingChunks += 1;
      continue;
    }
    if (isStaleEmbedding(chunk, profile)) {
      staleChunks += 1;
      continue;
    }
    if (hasDimMismatch(chunk, profile)) {
      dimMismatchChunks += 1;
      continue;
    }
    dimMismatchChunks += 1;
  }

  const rebuildChunks = chunks.length - readyChunks;
  return {
    status: rebuildChunks === 0 ? 'ready' : 'needs_rebuild',
    totalChunks: chunks.length,
    readyChunks,
    rebuildChunks,
    missingChunks,
    staleChunks,
    dimMismatchChunks,
  };
};

const vectorMagnitude = (vector: number[]): number => {
  let sum = 0;
  for (const value of vector) {
    sum += value * value;
  }
  return Math.sqrt(sum);
};

const cosineSimilarityWithQueryMagnitude = (
  queryEmbedding: number[],
  queryMagnitude: number,
  chunkEmbedding: number[],
): number => {
  if (queryMagnitude === 0) {
    return 0;
  }

  let dot = 0;
  let chunkMagnitudeSquared = 0;
  for (let index = 0; index < queryEmbedding.length; index += 1) {
    const chunkValue = chunkEmbedding[index] ?? 0;
    dot += queryEmbedding[index] * chunkValue;
    chunkMagnitudeSquared += chunkValue * chunkValue;
  }
  if (chunkMagnitudeSquared === 0) {
    return 0;
  }
  return dot / (queryMagnitude * Math.sqrt(chunkMagnitudeSquared));
};

export const rankLocalEmbeddingChunksByCosine = (
  queryEmbedding: number[],
  chunks: LocalVectorChunk[],
  profile: LocalEmbeddingProfile,
): LocalEmbeddingRankedChunk[] => {
  if (
    !hasValidProfile(profile) ||
    queryEmbedding.length !== profile.embeddingDim ||
    queryEmbedding.some((value) => !Number.isFinite(value))
  ) {
    return [];
  }

  const queryMagnitude = vectorMagnitude(queryEmbedding);

  return chunks
    .filter((chunk) => hasUsableEmbedding(chunk, profile))
    .map((chunk) => ({
      chunk,
      vectorScore: cosineSimilarityWithQueryMagnitude(queryEmbedding, queryMagnitude, chunk.embedding || []),
      vectorRank: 0,
    }))
    .sort((a, b) => {
      if (b.vectorScore !== a.vectorScore) {
        return b.vectorScore - a.vectorScore;
      }
      if (a.chunk.docId !== b.chunk.docId) {
        return a.chunk.docId.localeCompare(b.chunk.docId);
      }
      return a.chunk.chunkIndex - b.chunk.chunkIndex;
    })
    .map((item, index) => ({
      ...item,
      vectorRank: index + 1,
    }));
};
