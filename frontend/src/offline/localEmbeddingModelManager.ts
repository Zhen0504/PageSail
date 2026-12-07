import { getOrCreateDeviceUUID } from '../utils/device';
import type { LocalEmbeddingProfile } from './localEmbeddingIndex';

const LOCAL_EMBEDDING_MODEL_STATE_KEY = 'readverse.offline.local-embedding-model.v1';
const MB = 1024 * 1024;
const DOWNLOADING_STATE_STALE_MS = 30 * 60 * 1000;

export const DEFAULT_LOCAL_EMBEDDING_PROFILE: LocalEmbeddingProfile = {
  embeddingModel: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  embeddingVersion: 'minilm-l12-v2-384',
  embeddingDim: 384,
};

export const DEFAULT_LOCAL_EMBEDDING_CACHE_LIMIT_BYTES = 512 * MB;
export const DEFAULT_LOCAL_EMBEDDING_MODEL_CACHE_BYTES = 465 * MB;

export type LocalEmbeddingModelStatus = 'not_downloaded' | 'downloading' | 'ready' | 'error' | 'stale';
export type LocalEmbeddingRuntimeMode = 'hybrid_available' | 'bm25_only';
export type LocalEmbeddingModelErrorCode = 'download_failed' | 'cache_limit_exceeded' | 'version_mismatch';

export type LocalEmbeddingModelState = {
  deviceUuid: string;
  profile: LocalEmbeddingProfile;
  status: LocalEmbeddingModelStatus;
  runtimeMode: LocalEmbeddingRuntimeMode;
  cacheBytes: number;
  cacheLimitBytes: number;
  updatedAt: string;
  downloadedAt?: string | null;
  errorCode?: LocalEmbeddingModelErrorCode | null;
  errorMessage?: string | null;
};

type LocalEmbeddingModelStateInput = {
  profile?: LocalEmbeddingProfile;
  cacheLimitBytes?: number;
};

type MarkLocalEmbeddingModelReadyInput = LocalEmbeddingModelStateInput & {
  cacheBytes?: number;
};

type MarkLocalEmbeddingModelErrorInput = LocalEmbeddingModelStateInput & {
  errorCode?: LocalEmbeddingModelErrorCode;
  errorMessage?: string;
  cacheBytes?: number;
};

const buildScopedModelStateKey = (): string => {
  const deviceUuid = getOrCreateDeviceUUID();
  return `${LOCAL_EMBEDDING_MODEL_STATE_KEY}:${deviceUuid}`;
};

const nowIso = (): string => new Date().toISOString();

const normalizeBytes = (value: unknown, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.floor(value);
};

const normalizeProfile = (value: unknown, fallback: LocalEmbeddingProfile): LocalEmbeddingProfile => {
  if (!value || typeof value !== 'object') {
    return fallback;
  }
  const profile = value as Partial<LocalEmbeddingProfile>;
  if (
    typeof profile.embeddingModel !== 'string' ||
    profile.embeddingModel.trim().length === 0 ||
    typeof profile.embeddingVersion !== 'string' ||
    profile.embeddingVersion.trim().length === 0 ||
    typeof profile.embeddingDim !== 'number' ||
    !Number.isInteger(profile.embeddingDim) ||
    profile.embeddingDim <= 0
  ) {
    return fallback;
  }
  return {
    embeddingModel: profile.embeddingModel,
    embeddingVersion: profile.embeddingVersion,
    embeddingDim: profile.embeddingDim,
  };
};

const profilesMatch = (left: LocalEmbeddingProfile, right: LocalEmbeddingProfile): boolean =>
  left.embeddingModel === right.embeddingModel &&
  left.embeddingVersion === right.embeddingVersion &&
  left.embeddingDim === right.embeddingDim;

const runtimeModeForStatus = (status: LocalEmbeddingModelStatus): LocalEmbeddingRuntimeMode =>
  status === 'ready' ? 'hybrid_available' : 'bm25_only';

const isStaleDownloadingState = (updatedAt: string): boolean => {
  const updatedAtMs = Date.parse(updatedAt);
  return !Number.isFinite(updatedAtMs) || Date.now() - updatedAtMs > DOWNLOADING_STATE_STALE_MS;
};

const createState = (
  status: LocalEmbeddingModelStatus,
  input?: LocalEmbeddingModelStateInput & {
    cacheBytes?: number;
    downloadedAt?: string | null;
    errorCode?: LocalEmbeddingModelErrorCode | null;
    errorMessage?: string | null;
  },
): LocalEmbeddingModelState => {
  const profile = input?.profile || DEFAULT_LOCAL_EMBEDDING_PROFILE;
  const cacheLimitBytes = normalizeBytes(input?.cacheLimitBytes, DEFAULT_LOCAL_EMBEDDING_CACHE_LIMIT_BYTES);
  return {
    deviceUuid: getOrCreateDeviceUUID(),
    profile,
    status,
    runtimeMode: runtimeModeForStatus(status),
    cacheBytes: normalizeBytes(input?.cacheBytes, 0),
    cacheLimitBytes,
    updatedAt: nowIso(),
    downloadedAt: input?.downloadedAt || null,
    errorCode: input?.errorCode || null,
    errorMessage: input?.errorMessage || null,
  };
};

const writeLocalEmbeddingModelState = (state: LocalEmbeddingModelState): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(buildScopedModelStateKey(), JSON.stringify(state));
};

const normalizeStoredState = (
  parsed: Partial<LocalEmbeddingModelState>,
  targetProfile: LocalEmbeddingProfile,
  cacheLimitBytes: number,
): LocalEmbeddingModelState => {
  const storedProfile = normalizeProfile(parsed.profile, targetProfile);
  const storedStatus = parsed.status;
  const status: LocalEmbeddingModelStatus =
    storedStatus === 'downloading' ||
    storedStatus === 'ready' ||
    storedStatus === 'error' ||
    storedStatus === 'stale' ||
    storedStatus === 'not_downloaded'
      ? storedStatus
      : 'not_downloaded';
  const state: LocalEmbeddingModelState = {
    deviceUuid: typeof parsed.deviceUuid === 'string' ? parsed.deviceUuid : getOrCreateDeviceUUID(),
    profile: storedProfile,
    status,
    runtimeMode: runtimeModeForStatus(status),
    cacheBytes: normalizeBytes(parsed.cacheBytes, 0),
    cacheLimitBytes,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : nowIso(),
    downloadedAt: typeof parsed.downloadedAt === 'string' ? parsed.downloadedAt : null,
    errorCode: parsed.errorCode || null,
    errorMessage: parsed.errorMessage || null,
  };

  if (!profilesMatch(storedProfile, targetProfile)) {
    return {
      ...state,
      profile: targetProfile,
      status: 'stale',
      runtimeMode: 'bm25_only',
      errorCode: 'version_mismatch',
      errorMessage: '本地 embedding 模型版本已变更，需要重新下载并重建本地向量。',
    };
  }

  if (state.status === 'ready' && state.cacheBytes > state.cacheLimitBytes) {
    return {
      ...state,
      status: 'error',
      runtimeMode: 'bm25_only',
      errorCode: 'cache_limit_exceeded',
      errorMessage: '本地 embedding 模型缓存超过上限，已回退到 BM25-only。',
    };
  }

  if (state.status === 'downloading' && isStaleDownloadingState(state.updatedAt)) {
    return {
      ...state,
      status: 'error',
      runtimeMode: 'bm25_only',
      errorCode: 'download_failed',
      errorMessage: '上次端侧语义模型下载已中断，请删除模型后重新下载。',
    };
  }

  return state;
};

export const readLocalEmbeddingModelState = (
  input?: LocalEmbeddingModelStateInput,
): LocalEmbeddingModelState => {
  const targetProfile = input?.profile || DEFAULT_LOCAL_EMBEDDING_PROFILE;
  const cacheLimitBytes = normalizeBytes(input?.cacheLimitBytes, DEFAULT_LOCAL_EMBEDDING_CACHE_LIMIT_BYTES);
  if (typeof window === 'undefined') {
    return createState('not_downloaded', { profile: targetProfile, cacheLimitBytes });
  }

  try {
    const raw = window.localStorage.getItem(buildScopedModelStateKey());
    if (!raw) {
      return createState('not_downloaded', { profile: targetProfile, cacheLimitBytes });
    }
    return normalizeStoredState(JSON.parse(raw) as Partial<LocalEmbeddingModelState>, targetProfile, cacheLimitBytes);
  } catch {
    return createState('not_downloaded', { profile: targetProfile, cacheLimitBytes });
  }
};

export const beginLocalEmbeddingModelDownload = (
  input?: LocalEmbeddingModelStateInput,
): LocalEmbeddingModelState => {
  const state = createState('downloading', {
    profile: input?.profile || DEFAULT_LOCAL_EMBEDDING_PROFILE,
    cacheLimitBytes: input?.cacheLimitBytes,
  });
  writeLocalEmbeddingModelState(state);
  return state;
};

export const markLocalEmbeddingModelReady = (
  input?: MarkLocalEmbeddingModelReadyInput,
): LocalEmbeddingModelState => {
  const cacheBytes = normalizeBytes(input?.cacheBytes, DEFAULT_LOCAL_EMBEDDING_MODEL_CACHE_BYTES);
  const cacheLimitBytes = normalizeBytes(input?.cacheLimitBytes, DEFAULT_LOCAL_EMBEDDING_CACHE_LIMIT_BYTES);
  if (cacheBytes > cacheLimitBytes) {
    return markLocalEmbeddingModelError({
      profile: input?.profile,
      cacheLimitBytes,
      cacheBytes,
      errorCode: 'cache_limit_exceeded',
      errorMessage: '本地 embedding 模型缓存超过上限，已回退到 BM25-only。',
    });
  }

  const state = createState('ready', {
    profile: input?.profile || DEFAULT_LOCAL_EMBEDDING_PROFILE,
    cacheLimitBytes,
    cacheBytes,
    downloadedAt: nowIso(),
  });
  writeLocalEmbeddingModelState(state);
  return state;
};

export const markLocalEmbeddingModelError = (
  input?: MarkLocalEmbeddingModelErrorInput,
): LocalEmbeddingModelState => {
  const state = createState('error', {
    profile: input?.profile || DEFAULT_LOCAL_EMBEDDING_PROFILE,
    cacheLimitBytes: input?.cacheLimitBytes,
    cacheBytes: input?.cacheBytes || 0,
    errorCode: input?.errorCode || 'download_failed',
    errorMessage: input?.errorMessage || '端侧 embedding 模型加载失败，已回退到 BM25-only。',
  });
  writeLocalEmbeddingModelState(state);
  return state;
};

export const clearLocalEmbeddingModelCache = (
  input?: LocalEmbeddingModelStateInput,
): LocalEmbeddingModelState => {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(buildScopedModelStateKey());
  }
  return createState('not_downloaded', {
    profile: input?.profile || DEFAULT_LOCAL_EMBEDDING_PROFILE,
    cacheLimitBytes: input?.cacheLimitBytes,
  });
};

export const __resetLocalEmbeddingModelManagerForTests = (): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(buildScopedModelStateKey());
};
