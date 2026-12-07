import type {
  VectorSyncDeltaResponse,
  VectorSyncPullResponse,
  VectorSyncStatusResponse,
} from '../types/rag';
import { getOrCreateDeviceUUID } from '../utils/device';

const VECTOR_SYNC_META_KEY = 'readverse.offline.vector-sync-meta.v1';

export type LocalVectorSyncMeta = {
  deviceUuid: string;
  version: string;
  syncedAt: string;
  totalVectors: number;
  collectionName: string;
  syncedChunkCount: number;
  retainedChunkCount: number;
  isComplete: boolean;
  lastCursor: string | null;
};

const buildScopedMetaKey = (): string => {
  const deviceUuid = getOrCreateDeviceUUID();
  return `${VECTOR_SYNC_META_KEY}:${deviceUuid}`;
};

export const readLocalVectorSyncMeta = (): LocalVectorSyncMeta | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(buildScopedMetaKey());
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<LocalVectorSyncMeta>;
    if (
      typeof parsed.deviceUuid !== 'string' ||
      typeof parsed.version !== 'string' ||
      typeof parsed.syncedAt !== 'string' ||
      typeof parsed.totalVectors !== 'number' ||
      typeof parsed.collectionName !== 'string'
    ) {
      return null;
    }
    return {
      deviceUuid: parsed.deviceUuid,
      version: parsed.version,
      syncedAt: parsed.syncedAt,
      totalVectors: parsed.totalVectors,
      collectionName: parsed.collectionName,
      syncedChunkCount: typeof parsed.syncedChunkCount === 'number' ? parsed.syncedChunkCount : parsed.totalVectors,
      retainedChunkCount: typeof parsed.retainedChunkCount === 'number' ? parsed.retainedChunkCount : parsed.totalVectors,
      isComplete: parsed.isComplete !== false,
      lastCursor: typeof parsed.lastCursor === 'string' ? parsed.lastCursor : null,
    };
  } catch {
    return null;
  }
};

const writeLocalVectorSyncMeta = (meta: LocalVectorSyncMeta): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(buildScopedMetaKey(), JSON.stringify(meta));
};

export const saveVectorSyncFromStatus = (payload: VectorSyncStatusResponse): LocalVectorSyncMeta => {
  const deviceUuid = getOrCreateDeviceUUID();
  const meta: LocalVectorSyncMeta = {
    deviceUuid,
    version: payload.server_version,
    syncedAt: new Date().toISOString(),
    totalVectors: payload.total_vectors,
    collectionName: payload.collection_name,
    syncedChunkCount: payload.total_vectors,
    retainedChunkCount: payload.total_vectors,
    isComplete: true,
    lastCursor: null,
  };
  writeLocalVectorSyncMeta(meta);
  return meta;
};

export const saveVectorSyncFromPull = (payload: VectorSyncPullResponse): LocalVectorSyncMeta => {
  const deviceUuid = getOrCreateDeviceUUID();
  const meta: LocalVectorSyncMeta = {
    deviceUuid,
    version: payload.server_version,
    syncedAt: new Date().toISOString(),
    totalVectors: payload.total_vectors,
    collectionName: payload.collection_name,
    syncedChunkCount: payload.total_vectors,
    retainedChunkCount: payload.total_vectors,
    isComplete: true,
    lastCursor: null,
  };
  writeLocalVectorSyncMeta(meta);
  return meta;
};

export const saveVectorSyncFromDelta = (
  payload: VectorSyncDeltaResponse,
  progress?: {
    syncedChunkCount?: number;
    retainedChunkCount?: number;
    isComplete?: boolean;
    lastCursor?: string | null;
  },
): LocalVectorSyncMeta => {
  const deviceUuid = getOrCreateDeviceUUID();
  const meta: LocalVectorSyncMeta = {
    deviceUuid,
    version: payload.server_version,
    syncedAt: new Date().toISOString(),
    totalVectors: payload.total_vectors,
    collectionName: payload.collection_name,
    syncedChunkCount: progress?.syncedChunkCount ?? payload.returned_count ?? payload.chunks.length,
    retainedChunkCount: progress?.retainedChunkCount ?? payload.chunks.length,
    isComplete: progress?.isComplete ?? !payload.has_more,
    lastCursor: progress?.lastCursor ?? payload.next_cursor ?? null,
  };
  writeLocalVectorSyncMeta(meta);
  return meta;
};
