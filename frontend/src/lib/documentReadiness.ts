import type { DocumentItem } from '../types/document';

const normalizeStatus = (status: string | null | undefined): string =>
  status?.trim().toLowerCase() || '';

export const getParseStatusLabel = (parseStatus: string | null | undefined): string => {
  const status = normalizeStatus(parseStatus);
  if (status === 'pending') return '待解析';
  if (status === 'processing') return '解析中';
  if (status === 'error') return '解析失败';
  if (status === 'degraded') return '需处理';
  return '';
};

export const getDocumentStatusLabel = (document: Pick<DocumentItem, 'parse_status'>): string =>
  getParseStatusLabel(document.parse_status);

export const getDocumentReadBlockReason = (
  document: DocumentItem | null | undefined,
): string | null => {
  if (!document) {
    return null;
  }
  const status = normalizeStatus(document.parse_status);
  if (status === 'pending' || status === 'processing') {
    return document.document_type === 'voice_note'
      ? '录音正在处理，可稍后回来收听。'
      : '文档仍在解析，请稍后再打开。';
  }
  if (status === 'error') {
    return '文档解析失败，请重新导入或稍后重试。';
  }
  if (document.content_is_preview !== true && !document.raw_content.trim()) {
    return '正文暂未同步完成，请稍后刷新后再打开。';
  }
  return null;
};

export const isDocumentReadyToRead = (document: DocumentItem | null | undefined): boolean =>
  getDocumentReadBlockReason(document) === null;
