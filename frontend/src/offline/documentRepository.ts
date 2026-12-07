import type { DocumentItem } from '../types/document';
import {
  canUseIndexedDbJsonStore,
  deleteIndexedDbJsonRecord,
  getIndexedDbJsonRecord,
  putIndexedDbJsonRecord,
} from './indexedDbJsonStore';

export const DOCUMENT_CACHE_KEY = 'readverse.offline.documents.v1';
const DOCUMENT_CACHE_IDB_KEY = `${DOCUMENT_CACHE_KEY}:full`;
const DOCUMENT_CACHE_MAX_ITEMS = 200;
const DOCUMENT_CACHE_MAX_BYTES = 1_500_000;
const DOCUMENT_CACHE_PREVIEW_CHARS = 1200;

type DocumentCachePayload = {
  version: 1;
  updatedAt: string;
  documents: DocumentItem[];
  storageBackend?: 'localStorage' | 'indexedDB';
};

let documentCacheMemory: DocumentItem[] | null = null;

const isDocumentItem = (value: unknown): value is DocumentItem => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const item = value as Partial<DocumentItem>;
  return (
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    typeof item.raw_content === 'string'
  );
};

const normalizeDocuments = (value: unknown): DocumentItem[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(isDocumentItem);
};

const measureStorageBytes = (value: string): number => new TextEncoder().encode(value).length;

const toPreviewDocument = (document: DocumentItem): DocumentItem => {
  const rawContentLength = document.raw_content_length ?? document.raw_content.length;
  const preview = (document.content_preview || document.raw_content).slice(0, DOCUMENT_CACHE_PREVIEW_CHARS);
  return {
    ...document,
    raw_content: preview,
    raw_content_length: rawContentLength,
    content_preview: preview,
    content_is_preview: rawContentLength > preview.length || document.content_is_preview === true,
  };
};

const buildCachePayload = (documents: DocumentItem[]): DocumentCachePayload => ({
  version: 1,
  updatedAt: new Date().toISOString(),
  documents,
});

const serializeCachePayload = (documents: DocumentItem[]): string =>
  JSON.stringify(buildCachePayload(documents));

const prepareDocumentsForStorage = (documents: DocumentItem[]): DocumentItem[] => {
  const uniqueDocuments = Array.from(new Map(documents.map((document) => [document.id, document])).values())
    .slice(0, DOCUMENT_CACHE_MAX_ITEMS);
  let raw = serializeCachePayload(uniqueDocuments);
  if (measureStorageBytes(raw) <= DOCUMENT_CACHE_MAX_BYTES) {
    return uniqueDocuments;
  }

  let previewDocuments = uniqueDocuments.map(toPreviewDocument);
  raw = serializeCachePayload(previewDocuments);
  while (previewDocuments.length > 0 && measureStorageBytes(raw) > DOCUMENT_CACHE_MAX_BYTES) {
    previewDocuments = previewDocuments.slice(0, -1);
    raw = serializeCachePayload(previewDocuments);
  }
  return previewDocuments;
};

const prepareDocumentsForIndexedDb = (documents: DocumentItem[]): DocumentItem[] =>
  Array.from(new Map(documents.map((document) => [document.id, document])).values())
    .slice(0, DOCUMENT_CACHE_MAX_ITEMS);

const writeDocumentsToIndexedDb = (documents: DocumentItem[]): void => {
  if (!canUseIndexedDbJsonStore()) {
    return;
  }
  void putIndexedDbJsonRecord(DOCUMENT_CACHE_IDB_KEY, buildCachePayload(documents)).catch(() => {
    // IndexedDB persistence is best effort; localStorage preview cache remains available.
  });
};

const writePreviewDocumentsToLocalStorage = (documents: DocumentItem[]): boolean => {
  if (typeof window === 'undefined') {
    return false;
  }

  const previewDocuments = prepareDocumentsForStorage(documents.map(toPreviewDocument));
  try {
    window.localStorage.setItem(
      DOCUMENT_CACHE_KEY,
      JSON.stringify({
        ...buildCachePayload(previewDocuments),
        storageBackend: canUseIndexedDbJsonStore() ? 'indexedDB' : 'localStorage',
      } satisfies DocumentCachePayload),
    );
    return true;
  } catch {
    try {
      window.localStorage.setItem(
        DOCUMENT_CACHE_KEY,
        JSON.stringify({
          ...buildCachePayload(previewDocuments.map(toPreviewDocument).slice(0, 50)),
          storageBackend: canUseIndexedDbJsonStore() ? 'indexedDB' : 'localStorage',
        } satisfies DocumentCachePayload),
      );
      return true;
    } catch {
      window.localStorage.removeItem(DOCUMENT_CACHE_KEY);
      return false;
    }
  }
};

export const readCachedDocuments = (): DocumentItem[] => {
  if (documentCacheMemory) {
    return documentCacheMemory;
  }
  if (typeof window === 'undefined') {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(DOCUMENT_CACHE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw) as Partial<DocumentCachePayload>;
    return normalizeDocuments(parsed.documents);
  } catch {
    return [];
  }
};

export const writeCachedDocuments = (documents: DocumentItem[]): void => {
  if (typeof window === 'undefined') {
    return;
  }

  const indexedDbDocuments = prepareDocumentsForIndexedDb(documents);
  if (canUseIndexedDbJsonStore()) {
    writePreviewDocumentsToLocalStorage(indexedDbDocuments);
    documentCacheMemory = indexedDbDocuments;
    writeDocumentsToIndexedDb(indexedDbDocuments);
    return;
  }

  const preparedDocuments = prepareDocumentsForStorage(documents);
  try {
    window.localStorage.setItem(DOCUMENT_CACHE_KEY, serializeCachePayload(preparedDocuments));
    documentCacheMemory = preparedDocuments;
  } catch {
    try {
      const fallbackDocuments = preparedDocuments.map(toPreviewDocument).slice(0, 50);
      window.localStorage.setItem(
        DOCUMENT_CACHE_KEY,
        serializeCachePayload(fallbackDocuments),
      );
      documentCacheMemory = fallbackDocuments;
    } catch {
      window.localStorage.removeItem(DOCUMENT_CACHE_KEY);
      documentCacheMemory = null;
    }
  }
};

export const hydrateCachedDocumentsFromIndexedDb = async (): Promise<DocumentItem[]> => {
  const payload = await getIndexedDbJsonRecord<Partial<DocumentCachePayload>>(DOCUMENT_CACHE_IDB_KEY);
  const documents = normalizeDocuments(payload?.documents);
  if (documents.length === 0) {
    return [];
  }
  documentCacheMemory = prepareDocumentsForIndexedDb(documents);
  writePreviewDocumentsToLocalStorage(documentCacheMemory);
  return documentCacheMemory;
};

export const findCachedDocumentById = (documentId: string): DocumentItem | null => {
  const documents = readCachedDocuments();
  return documents.find((item) => item.id === documentId) || null;
};

export const removeCachedDocumentById = (documentId: string): DocumentItem[] => {
  const documents = readCachedDocuments();
  const nextDocuments = documents.filter((item) => item.id !== documentId);
  writeCachedDocuments(nextDocuments);
  if (nextDocuments.length === 0) {
    void deleteIndexedDbJsonRecord(DOCUMENT_CACHE_IDB_KEY).catch(() => undefined);
  }
  return nextDocuments;
};

export const __resetDocumentRepositoryForTests = (): void => {
  documentCacheMemory = null;
};
