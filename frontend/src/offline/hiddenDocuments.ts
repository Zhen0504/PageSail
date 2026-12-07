import { getOrCreateDeviceUUID } from '../utils/device';

const HIDDEN_DOCUMENTS_KEY = 'readverse.offline.hidden-documents.v1';

export type HiddenDocumentRecord = {
  docId: string;
  hiddenAt: string;
  reason: 'local_remove';
};

type HiddenDocumentState = {
  deviceUuid: string;
  records: HiddenDocumentRecord[];
};

const buildScopedHiddenDocumentsKey = (): string =>
  `${HIDDEN_DOCUMENTS_KEY}:${getOrCreateDeviceUUID()}`;

const normalizeRecord = (value: unknown): HiddenDocumentRecord | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const candidate = value as Partial<HiddenDocumentRecord>;
  if (typeof candidate.docId !== 'string' || typeof candidate.hiddenAt !== 'string') {
    return null;
  }
  return {
    docId: candidate.docId,
    hiddenAt: candidate.hiddenAt,
    reason: 'local_remove',
  };
};

const readHiddenDocumentState = (): HiddenDocumentState => {
  if (typeof window === 'undefined') {
    return {
      deviceUuid: getOrCreateDeviceUUID(),
      records: [],
    };
  }

  try {
    const raw = window.localStorage.getItem(buildScopedHiddenDocumentsKey());
    if (!raw) {
      return {
        deviceUuid: getOrCreateDeviceUUID(),
        records: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<HiddenDocumentState>;
    const records = Array.isArray(parsed.records)
      ? parsed.records.map(normalizeRecord).filter((item): item is HiddenDocumentRecord => Boolean(item))
      : [];
    return {
      deviceUuid: parsed.deviceUuid || getOrCreateDeviceUUID(),
      records,
    };
  } catch {
    return {
      deviceUuid: getOrCreateDeviceUUID(),
      records: [],
    };
  }
};

const writeHiddenDocumentState = (state: HiddenDocumentState): void => {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(buildScopedHiddenDocumentsKey(), JSON.stringify(state));
  } catch {
    // Storage full or unavailable; hidden-document state is non-critical.
  }
};

export const readHiddenDocumentIds = (): string[] =>
  readHiddenDocumentState().records.map((record) => record.docId);

export const readHiddenDocumentRecords = (): HiddenDocumentRecord[] =>
  readHiddenDocumentState().records;

export const isDocumentHiddenLocally = (docId: string): boolean =>
  readHiddenDocumentIds().includes(docId);

export const hideDocumentLocally = (docId: string): HiddenDocumentRecord[] => {
  const state = readHiddenDocumentState();
  const nextRecord: HiddenDocumentRecord = {
    docId,
    hiddenAt: new Date().toISOString(),
    reason: 'local_remove',
  };
  const records = [
    nextRecord,
    ...state.records.filter((record) => record.docId !== docId),
  ];
  writeHiddenDocumentState({
    deviceUuid: state.deviceUuid,
    records,
  });
  return records;
};

export const restoreDocumentLocally = (docId: string): HiddenDocumentRecord[] => {
  const state = readHiddenDocumentState();
  const records = state.records.filter((record) => record.docId !== docId);
  writeHiddenDocumentState({
    deviceUuid: state.deviceUuid,
    records,
  });
  return records;
};

export const __resetHiddenDocumentsForTests = (): void => {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(buildScopedHiddenDocumentsKey());
};
