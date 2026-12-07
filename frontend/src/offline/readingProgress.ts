import { getOrCreateDeviceUUID } from '../utils/device';

const READING_PROGRESS_KEY = 'readverse.offline.reading-progress.v1';
const MAX_PROGRESS_ENTRIES = 20;

export type ReadingProgressEntry = {
  docId: string;
  title: string;
  paragraphId: string | null;
  paragraphIndex: number;
  paragraphPreview: string;
  totalParagraphs: number;
  readSeconds: number;
  updatedAt: string;
};

type ReadingProgressState = {
  deviceUuid: string;
  entries: ReadingProgressEntry[];
};

const buildScopedKey = (): string => `${READING_PROGRESS_KEY}:${getOrCreateDeviceUUID()}`;
const MAX_PREVIEW_CHARS = 240;

const clampPreview = (value: unknown): string =>
  typeof value === 'string' ? Array.from(value.trim()).slice(0, MAX_PREVIEW_CHARS).join('') : '';

const normalizeEntry = (value: unknown): ReadingProgressEntry | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const candidate = value as Partial<ReadingProgressEntry>;
  if (typeof candidate.docId !== 'string' || !candidate.docId) {
    return null;
  }
  const paragraphIndex = Number(candidate.paragraphIndex);
  const totalParagraphs = Number(candidate.totalParagraphs);
  const readSeconds = Number(candidate.readSeconds);
  return {
    docId: candidate.docId,
    title: typeof candidate.title === 'string' ? candidate.title : '',
    paragraphId: typeof candidate.paragraphId === 'string' && candidate.paragraphId.trim()
      ? candidate.paragraphId.trim()
      : null,
    paragraphIndex: Number.isFinite(paragraphIndex) ? Math.max(0, Math.floor(paragraphIndex)) : 0,
    paragraphPreview: clampPreview(candidate.paragraphPreview),
    totalParagraphs: Number.isFinite(totalParagraphs) ? Math.max(0, Math.floor(totalParagraphs)) : 0,
    readSeconds: Number.isFinite(readSeconds) ? Math.max(0, Math.floor(readSeconds)) : 0,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : new Date(0).toISOString(),
  };
};

const readState = (): ReadingProgressState => {
  const deviceUuid = getOrCreateDeviceUUID();
  if (typeof window === 'undefined' || !window.localStorage) {
    return { deviceUuid, entries: [] };
  }
  try {
    const raw = window.localStorage.getItem(buildScopedKey());
    if (!raw) {
      return { deviceUuid, entries: [] };
    }
    const parsed = JSON.parse(raw) as Partial<ReadingProgressState>;
    const entries = Array.isArray(parsed.entries)
      ? parsed.entries
          .map(normalizeEntry)
          .filter((item): item is ReadingProgressEntry => Boolean(item))
      : [];
    return { deviceUuid: parsed.deviceUuid || deviceUuid, entries };
  } catch {
    return { deviceUuid, entries: [] };
  }
};

const writeState = (state: ReadingProgressState): void => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(buildScopedKey(), JSON.stringify(state));
  } catch {
    // 存储满时静默失败：继续阅读属于增强能力，不阻塞阅读。
  }
};

const sortByRecency = (entries: ReadingProgressEntry[]): ReadingProgressEntry[] =>
  [...entries].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export const upsertReadingProgress = (input: {
  docId: string;
  title?: string;
  paragraphId?: string | null;
  paragraphIndex?: number;
  paragraphPreview?: string;
  totalParagraphs?: number;
  addReadSeconds?: number;
}): ReadingProgressEntry | null => {
  if (!input.docId) {
    return null;
  }
  const state = readState();
  const existing = state.entries.find((entry) => entry.docId === input.docId) || null;
  const next: ReadingProgressEntry = {
    docId: input.docId,
    title: input.title?.trim() || existing?.title || '',
    paragraphId:
      input.paragraphId !== undefined
        ? input.paragraphId?.trim() || null
        : existing?.paragraphId ?? null,
    paragraphIndex:
      input.paragraphIndex !== undefined
        ? Math.max(0, Math.floor(input.paragraphIndex))
        : existing?.paragraphIndex ?? 0,
    paragraphPreview:
      input.paragraphPreview !== undefined
        ? clampPreview(input.paragraphPreview)
        : existing?.paragraphPreview ?? '',
    totalParagraphs:
      input.totalParagraphs !== undefined
        ? Math.max(0, Math.floor(input.totalParagraphs))
        : existing?.totalParagraphs ?? 0,
    readSeconds: (existing?.readSeconds ?? 0) + Math.max(0, Math.floor(input.addReadSeconds ?? 0)),
    updatedAt: new Date().toISOString(),
  };
  const entries = sortByRecency([
    next,
    ...state.entries.filter((entry) => entry.docId !== input.docId),
  ]).slice(0, MAX_PROGRESS_ENTRIES);
  writeState({ deviceUuid: state.deviceUuid, entries });
  return next;
};

export const getReadingProgressEntries = (): ReadingProgressEntry[] =>
  sortByRecency(readState().entries);

export const getMostRecentReadingProgress = (): ReadingProgressEntry | null =>
  getReadingProgressEntries()[0] ?? null;

export const getReadingProgressByDocId = (docId: string): ReadingProgressEntry | null =>
  readState().entries.find((entry) => entry.docId === docId) ?? null;

export const removeReadingProgress = (docId: string): void => {
  const state = readState();
  writeState({
    deviceUuid: state.deviceUuid,
    entries: state.entries.filter((entry) => entry.docId !== docId),
  });
};

export const formatReadSeconds = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) {
    return `${safe} 秒`;
  }
  const minutes = Math.floor(safe / 60);
  if (minutes < 60) {
    return `${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分钟`;
};

export const __resetReadingProgressForTests = (): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(buildScopedKey());
};
