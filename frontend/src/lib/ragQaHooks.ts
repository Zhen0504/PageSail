import { backfillLocalEmbeddings, type LocalEmbeddingBackfillResult } from '../offline/localEmbeddingBackfill';
import { inspectLocalEmbeddingIndex, type LocalEmbeddingIndexStatus } from '../offline/localEmbeddingIndex';
import {
  beginLocalEmbeddingModelDownload,
  markLocalEmbeddingModelError,
  markLocalEmbeddingModelReady,
  readLocalEmbeddingModelState,
  type LocalEmbeddingModelState,
} from '../offline/localEmbeddingModelManager';
import { loadLocalEmbeddingModel } from '../offline/localEmbeddingRuntime';
import { readLocalVectorStore } from '../offline/vectorStore';

const ENABLE_RAG_QA_HOOKS =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_RAG_QA_HOOKS === 'true';

export type ReadverseRagQaSemanticStatus = {
  modelState: LocalEmbeddingModelState;
  index: LocalEmbeddingIndexStatus;
  vectorChunkCount: number;
};

export type ReadverseRagQaPrepareSemanticIndexResult = ReadverseRagQaSemanticStatus & {
  ok: boolean;
  backfill: LocalEmbeddingBackfillResult | null;
  errorMessage: string | null;
};

export type ReadverseRagQaHooks = {
  prepareLocalSemanticIndex: () => Promise<ReadverseRagQaPrepareSemanticIndexResult>;
  readLocalSemanticStatus: () => ReadverseRagQaSemanticStatus;
};

declare global {
  interface Window {
    __readverseRagQa?: ReadverseRagQaHooks;
  }
}

const readLocalSemanticStatus = (): ReadverseRagQaSemanticStatus => {
  const modelState = readLocalEmbeddingModelState();
  const snapshot = readLocalVectorStore();
  const chunks = snapshot?.chunks || [];
  return {
    modelState,
    index: inspectLocalEmbeddingIndex(chunks, modelState.profile),
    vectorChunkCount: chunks.length,
  };
};

const prepareLocalSemanticIndex = async (): Promise<ReadverseRagQaPrepareSemanticIndexResult> => {
  try {
    const currentState = readLocalEmbeddingModelState();
    if (currentState.runtimeMode !== 'hybrid_available') {
      beginLocalEmbeddingModelDownload();
    }

    const { cacheBytes } = await loadLocalEmbeddingModel();
    markLocalEmbeddingModelReady({ cacheBytes });
    const backfill = await backfillLocalEmbeddings();
    const status = readLocalSemanticStatus();
    return {
      ...status,
      ok: status.modelState.runtimeMode === 'hybrid_available' && status.index.status === 'ready',
      backfill,
      errorMessage: null,
    };
  } catch (error) {
    markLocalEmbeddingModelError({
      errorCode: 'download_failed',
      errorMessage: error instanceof Error ? error.message : '端侧 embedding 模型加载失败。',
    });
    const status = readLocalSemanticStatus();
    return {
      ...status,
      ok: false,
      backfill: null,
      errorMessage: status.modelState.errorMessage || '端侧 embedding 模型加载失败。',
    };
  }
};

export const installRagQaHooks = (): void => {
  if (!ENABLE_RAG_QA_HOOKS || typeof window === 'undefined') {
    return;
  }
  window.__readverseRagQa = {
    prepareLocalSemanticIndex,
    readLocalSemanticStatus,
  };
};
