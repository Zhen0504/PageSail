import type { DocumentItem } from '../types/document';

export type EnsureInsightDocumentDetail = (
  document: DocumentItem | string | null | undefined,
) => Promise<DocumentItem | null>;

const hasFullDocumentContent = (document: DocumentItem | null | undefined): document is DocumentItem =>
  Boolean(document && document.content_is_preview !== true);

export const resolveInsightNodeDocuments = async ({
  docIds,
  documentsById,
  ensureDocumentDetail,
}: {
  docIds: string[];
  documentsById: Record<string, DocumentItem>;
  ensureDocumentDetail: EnsureInsightDocumentDetail;
}): Promise<DocumentItem[]> => {
  const resolved = await Promise.all(
    docIds.map(async (docId) => {
      const knownDocument = documentsById[docId];
      if (!knownDocument) {
        return null;
      }

      if (hasFullDocumentContent(knownDocument)) {
        return knownDocument;
      }

      const detailedDocument = await ensureDocumentDetail(knownDocument);
      return detailedDocument || knownDocument;
    }),
  );

  return resolved.filter((item): item is DocumentItem => Boolean(item));
};
