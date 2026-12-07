import { getOrCreateDeviceUUID } from '../utils/device';
import type { LocalVectorDocSummary } from './vectorStore';
import { formatReadableVectorDocTitle } from '../lib/documentTitle';

const VECTOR_RESTORE_CENTER_KEY = 'readverse.offline.vector-restore-center.v1';

export type EvictedVectorDoc = {
  docId: string;
  title: string;
  chunkCount: number;
  sourceUrl?: string | null;
  lastAccessedAt?: string | null;
  evictedAt: string;
};

type VectorRestoreCenterState = {
  deviceUuid: string;
  evictedDocIds: string[];
  evictedDocs: EvictedVectorDoc[];
};

const buildScopedRestoreCenterKey = (): string => {
  const deviceUuid = getOrCreateDeviceUUID();
  return `${VECTOR_RESTORE_CENTER_KEY}:${deviceUuid}`;
};

const normalizeEvictedDoc = (value: unknown): EvictedVectorDoc | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const doc = value as Partial<EvictedVectorDoc>;
  if (
    typeof doc.docId !== 'string' ||
    typeof doc.title !== 'string' ||
    typeof doc.chunkCount !== 'number' ||
    typeof doc.evictedAt !== 'string'
  ) {
    return null;
  }
  return {
    docId: doc.docId,
    title: formatReadableVectorDocTitle(doc.title, doc.sourceUrl),
    chunkCount: doc.chunkCount,
    sourceUrl: doc.sourceUrl || null,
    lastAccessedAt: doc.lastAccessedAt || null,
    evictedAt: doc.evictedAt,
  };
};

const readVectorRestoreCenterState = (): VectorRestoreCenterState => {
  if (typeof window === 'undefined') {
    return {
      deviceUuid: getOrCreateDeviceUUID(),
      evictedDocIds: [],
      evictedDocs: [],
    };
  }

  try {
    const raw = window.localStorage.getItem(buildScopedRestoreCenterKey());
    if (!raw) {
      return {
        deviceUuid: getOrCreateDeviceUUID(),
        evictedDocIds: [],
        evictedDocs: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<VectorRestoreCenterState>;
    const evictedDocs = Array.isArray(parsed.evictedDocs)
      ? parsed.evictedDocs
          .map(normalizeEvictedDoc)
          .filter((item): item is EvictedVectorDoc => Boolean(item))
      : [];
    const evictedDocIds = Array.isArray(parsed.evictedDocIds)
      ? parsed.evictedDocIds.filter((item): item is string => typeof item === 'string')
      : evictedDocs.map((doc) => doc.docId);
    return {
      deviceUuid: parsed.deviceUuid || getOrCreateDeviceUUID(),
      evictedDocIds: [...new Set(evictedDocIds)],
      evictedDocs,
    };
  } catch {
    return {
      deviceUuid: getOrCreateDeviceUUID(),
      evictedDocIds: [],
      evictedDocs: [],
    };
  }
};

const writeVectorRestoreCenterState = (state: VectorRestoreCenterState): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(buildScopedRestoreCenterKey(), JSON.stringify(state));
};

export const getEvictedVectorDocs = (): EvictedVectorDoc[] =>
  readVectorRestoreCenterState().evictedDocs.sort((a, b) => b.evictedAt.localeCompare(a.evictedAt));

export const getEvictedVectorDocIds = (): string[] => readVectorRestoreCenterState().evictedDocIds;

export const evictVectorDocs = (docs: LocalVectorDocSummary[]): EvictedVectorDoc[] => {
  const state = readVectorRestoreCenterState();
  const byDocId = new Map(state.evictedDocs.map((doc) => [doc.docId, doc] as const));
  const evictedAt = new Date().toISOString();

  for (const doc of docs) {
    byDocId.set(doc.docId, {
      docId: doc.docId,
      title: doc.title,
      chunkCount: doc.chunkCount,
      sourceUrl: doc.sourceUrl || null,
      lastAccessedAt: doc.lastAccessedAt || null,
      evictedAt,
    });
  }

  const nextDocs = [...byDocId.values()].sort((a, b) => b.evictedAt.localeCompare(a.evictedAt));
  const nextState: VectorRestoreCenterState = {
    deviceUuid: state.deviceUuid,
    evictedDocIds: nextDocs.map((doc) => doc.docId),
    evictedDocs: nextDocs,
  };
  writeVectorRestoreCenterState(nextState);
  return nextDocs;
};

export const restoreVectorDocs = (docIds: string[]): EvictedVectorDoc[] => {
  const blocked = new Set(docIds);
  const state = readVectorRestoreCenterState();
  const nextDocs = state.evictedDocs.filter((doc) => !blocked.has(doc.docId));
  const nextState: VectorRestoreCenterState = {
    deviceUuid: state.deviceUuid,
    evictedDocIds: nextDocs.map((doc) => doc.docId),
    evictedDocs: nextDocs,
  };
  writeVectorRestoreCenterState(nextState);
  return nextDocs;
};

export const __resetVectorRestoreCenterForTests = (): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(buildScopedRestoreCenterKey());
};
