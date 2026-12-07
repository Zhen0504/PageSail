import type { DocumentItem } from '../types/document';

export type HomeDocumentCategory = '全部' | '文本类' | '链接类' | '文件类';

const FILE_DOCUMENT_TYPES = new Set([
  'pdf',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'image',
  'html',
  'markdown',
]);

export const resolveDocumentCategory = (document: Pick<DocumentItem, 'document_type' | 'source_url'>): HomeDocumentCategory => {
  const normalizedType = document.document_type?.trim().toLowerCase() ?? '';
  if (normalizedType === 'link') {
    return '链接类';
  }
  if (FILE_DOCUMENT_TYPES.has(normalizedType)) {
    return '文件类';
  }
  if (document.source_url) {
    return '链接类';
  }
  return '文本类';
};

export const filterDocumentsByActiveCategory = (
  documents: DocumentItem[],
  activeCategory: HomeDocumentCategory | string,
): DocumentItem[] => {
  if (!activeCategory || activeCategory === '全部') {
    return documents;
  }
  return documents.filter((document) => resolveDocumentCategory(document) === activeCategory);
};

export const deriveTextDocumentTitle = (rawContent: string): string => {
  const firstLine = rawContent
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) {
    return '未命名速记';
  }
  return firstLine.slice(0, 40);
};
