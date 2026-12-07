import { getOrCreateDeviceUUID } from '../utils/device';

const MIND_SYNC_READ_STATE_KEY = 'readverse.offline.mind-sync-read.v1';
const MAX_READ_ARCHIVE_IDS = 100;

type MindSyncReadState = {
  deviceUuid: string;
  readArchiveIds: string[];
  updatedAt: string;
};

const getStorage = (): Storage | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.localStorage;
};

const buildStorageKey = (): string =>
  `${MIND_SYNC_READ_STATE_KEY}:${getOrCreateDeviceUUID()}`;

const emptyState = (): MindSyncReadState => ({
  deviceUuid: getOrCreateDeviceUUID(),
  readArchiveIds: [],
  updatedAt: new Date(0).toISOString(),
});

export const readMindSyncReadState = (): MindSyncReadState => {
  const storage = getStorage();
  if (!storage) {
    return emptyState();
  }
  try {
    const raw = storage.getItem(buildStorageKey());
    if (!raw) {
      return emptyState();
    }
    const parsed = JSON.parse(raw) as Partial<MindSyncReadState>;
    const readArchiveIds = Array.isArray(parsed.readArchiveIds)
      ? parsed.readArchiveIds
          .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
          .slice(-MAX_READ_ARCHIVE_IDS)
      : [];
    return {
      deviceUuid: getOrCreateDeviceUUID(),
      readArchiveIds: [...new Set(readArchiveIds)],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
    };
  } catch {
    return emptyState();
  }
};

export const isMindSyncArchiveRead = (archiveId: string): boolean =>
  readMindSyncReadState().readArchiveIds.includes(archiveId);

export const markMindSyncArchiveRead = (archiveId: string): MindSyncReadState => {
  const normalizedId = archiveId.trim();
  const current = readMindSyncReadState();
  if (!normalizedId || current.readArchiveIds.includes(normalizedId)) {
    return current;
  }
  const next: MindSyncReadState = {
    deviceUuid: current.deviceUuid,
    readArchiveIds: [...current.readArchiveIds, normalizedId].slice(-MAX_READ_ARCHIVE_IDS),
    updatedAt: new Date().toISOString(),
  };
  getStorage()?.setItem(buildStorageKey(), JSON.stringify(next));
  return next;
};

