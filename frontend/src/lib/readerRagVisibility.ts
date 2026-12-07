import type { ReaderRagHitSource } from './readerRagLocalFirst';
import { formatRagHitSourceBadge, formatRagHitSourceLabel, normalizeRagHitSource } from './ragHitSource';

export type ReaderRagVisibilityCloudStatus =
  | 'idle'
  | 'skipped'
  | 'pending'
  | 'soft-timeout'
  | 'hard-timeout'
  | 'responded'
  | 'error';

export type ReaderRagVisibilityStage =
  | 'idle'
  | 'scheduled'
  | 'local-ready'
  | 'cloud-waiting'
  | 'cloud-done';

export type ReaderRagVisibilityInput = {
  stage: ReaderRagVisibilityStage;
  activeParagraphId: string | null;
  localVectorChunks: number;
  localHits: number;
  cloudHits: number | null;
  displayedHits: number;
  hitSource: ReaderRagHitSource;
  loading: boolean;
  error: string | null;
  cloudStatus: ReaderRagVisibilityCloudStatus;
  highlightPhrase: string | null;
  noHighlightReason: string | null;
  preserveReason: string | null;
};

export type ReaderRagVisibilityStatus = {
  title: string;
  detail: string;
  badge: string;
  tone: 'idle' | 'loading' | 'hit' | 'muted' | 'warning' | 'error';
};

const sourceTitle = (source: ReaderRagHitSource): string => {
  return normalizeRagHitSource(source) ? formatRagHitSourceLabel(source) : 'RAG 联想';
};

const sourceBadge = (source: ReaderRagHitSource): string => {
  return formatRagHitSourceBadge(source);
};

export const buildReaderRagVisibilityStatus = (
  input: ReaderRagVisibilityInput,
): ReaderRagVisibilityStatus | null => {
  if (!input.activeParagraphId || input.stage === 'idle') {
    return null;
  }

  const title = sourceTitle(input.hitSource);
  const badge = sourceBadge(input.hitSource);

  if (input.preserveReason) {
    const normalizedSource = normalizeRagHitSource(input.hitSource);
    return {
      title: normalizedSource === 'on_device_vector' ? '保留端侧语义联想' : '保留本地联想',
      detail: input.preserveReason,
      badge,
      tone: 'warning',
    };
  }

  if (input.error && input.displayedHits === 0) {
    return {
      title: 'RAG 暂不可用',
      detail: input.error,
      badge: 'error',
      tone: 'error',
    };
  }

  if (input.displayedHits > 0 && input.highlightPhrase) {
    const cloudDetail =
      input.cloudStatus === 'pending'
        ? '云端仍在增强中，当前先展示可见命中。'
        : input.cloudStatus === 'hard-timeout'
          ? '云端仍较慢，当前先展示可见命中。'
          : '已在当前段落标出关联短语。';
    return {
      title,
      detail: cloudDetail,
      badge,
      tone: 'hit',
    };
  }

  if (input.displayedHits > 0) {
    const detail =
      input.cloudStatus === 'hard-timeout'
        ? '云端仍较慢；已有命中暂时无法匹配出可画线短语。'
        : input.cloudStatus === 'error'
          ? '云端异常；已有命中暂时无法匹配出可画线短语。'
          : input.noHighlightReason || 'RAG 已命中，但当前段落没有可画线短语。';
    return {
      title: `${title}已命中`,
      detail,
      badge,
      tone: 'muted',
    };
  }

  if (input.loading) {
    return {
      title: '正在检索 RAG 联想',
      detail:
        input.localVectorChunks === 0
          ? '本机暂无本地向量，正在等待云端结果。'
          : '本地未命中，正在等待云端增强。',
      badge: input.cloudStatus === 'pending' ? 'cloud' : 'rag',
      tone: 'loading',
    };
  }

  if (input.localVectorChunks === 0) {
    return {
      title: '暂无本地向量',
      detail: '同步本地向量后，可获得离线联想和更快的本地优先命中。',
      badge: 'local',
      tone: 'warning',
    };
  }

  if (input.cloudStatus === 'skipped') {
    return {
      title: '暂无本地联想',
      detail: '当前离线或未请求云端，本地向量没有命中这个段落。',
      badge: 'local',
      tone: 'muted',
    };
  }

  if (input.cloudStatus === 'responded' && input.cloudHits === 0 && input.localHits === 0) {
    return {
      title: '暂无 RAG 命中',
      detail: '本地和云端都没有返回适合当前段落的联想片段。',
      badge: 'rag',
      tone: 'muted',
    };
  }

  return null;
};
