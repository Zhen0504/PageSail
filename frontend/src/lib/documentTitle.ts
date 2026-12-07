const IMAGE_MARKDOWN_PATTERN = /!\[[^\]]*\]\([^)]*\)/g;
const EMPTY_LINK_PATTERN = /\[\s*\]\([^)]*\)/g;
const LINK_PATTERN = /\[([^\]]+)\]\([^)]*\)/g;
const NOISE_PATTERN = /^(跳至主要内容|跳转到主要内容|skip to main content|关闭|close|logo|image\s*\d*|图片\s*\d*)$/i;

const fallbackFromUrl = (sourceUrl?: string | null): string => {
  if (!sourceUrl) {
    return '未命名文档';
  }
  try {
    const url = new URL(sourceUrl);
    const host = url.hostname.replace(/^www\./i, '');
    const hostLabel =
      host === 'sqlite.org'
        ? 'SQLite'
        : host === 'developer.android.com'
          ? 'Android Developers'
          : host.split('.')[0]?.replace(/[-_]+/g, ' ') || host;
    const pathLabel = url.pathname
      .split('/')
      .map((part) =>
        decodeURIComponent(part)
          .replace(/\.(?:html?|shtml)$/i, '')
          .replace(/[-_]+/g, ' ')
          .trim(),
      )
      .find((part) => part && !/^index\.html?$/i.test(part));
    return pathLabel ? `${hostLabel} · ${pathLabel}` : host;
  } catch {
    return '未命名文档';
  }
};

export const formatReadableDocumentTitle = (
  title: string | null | undefined,
  sourceUrl?: string | null,
): string => {
  const cleaned = (title || '')
    .replace(IMAGE_MARKDOWN_PATTERN, '')
    .replace(/\[\s*\]\(\s*javascript:void\(0\)\s*\)/gi, '')
    .replace(EMPTY_LINK_PATTERN, '')
    .replace(LINK_PATTERN, '$1')
    .replace(/^#{1,6}\s*/, '')
    .replace(/[*_`<>]+/g, ' ')
    .replace(/跳至主要内容|跳转到主要内容|skip to main content/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[-|｜·—–\s]+|[-|｜·—–\s]+$/g, '');

  if (
    !cleaned ||
    NOISE_PATTERN.test(cleaned) ||
    /javascript:void\(0\)/i.test(cleaned) ||
    cleaned.length > 180
  ) {
    return fallbackFromUrl(sourceUrl);
  }
  return cleaned.slice(0, 120);
};

export const formatReadableVectorDocTitle = formatReadableDocumentTitle;

export const formatCompactDocumentId = (docId: string): string =>
  docId.length > 16 ? `${docId.slice(0, 8)}...${docId.slice(-4)}` : docId;
