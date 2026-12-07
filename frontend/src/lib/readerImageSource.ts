import type { ImageAssetItem } from '../types/document';

export type ResolvedReaderImageSource = {
  src: string | null;
  asset: ImageAssetItem | null;
};

const trimImageUrlToken = (value: string): string =>
  value.trim().replace(/^<(.+)>$/, '$1').replace(/^['"](.+)['"]$/, '$1').trim();

const decodeUrlComponentSafely = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const normalizeImageKey = (value: string): string => {
  const trimmed = trimImageUrlToken(value);
  const decoded = decodeUrlComponentSafely(trimmed);
  return decoded
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/^\/+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

const imageKeyCandidates = (value: string): string[] => {
  const normalized = normalizeImageKey(value);
  const candidates = new Set<string>();
  if (normalized) {
    candidates.add(normalized);
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length > 0) {
      candidates.add(parts[parts.length - 1]);
    }
  }
  return [...candidates];
};

const isSafeImageUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
};

const resolveAgainstDocumentUrl = (rawSrc: string, sourceUrl?: string | null): string | null => {
  if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) {
    return null;
  }
  try {
    const resolved = new URL(trimImageUrlToken(rawSrc), sourceUrl).toString();
    return isSafeImageUrl(resolved) ? resolved : null;
  } catch {
    return null;
  }
};

export const resolveReaderImageSource = (
  rawSrc: string | null | undefined,
  assets: ImageAssetItem[] | null | undefined,
  sourceUrl?: string | null,
): ResolvedReaderImageSource => {
  const src = trimImageUrlToken(rawSrc || '');
  const assetLookup = new Map<string, ImageAssetItem>();
  for (const asset of assets || []) {
    if (!asset?.image_url) {
      continue;
    }
    for (const candidate of [
      asset.relative_path,
      asset.image_url,
      asset.caption,
    ]) {
      if (!candidate) {
        continue;
      }
      for (const key of imageKeyCandidates(candidate)) {
        if (!assetLookup.has(key)) {
          assetLookup.set(key, asset);
        }
      }
    }
  }

  for (const key of imageKeyCandidates(src)) {
    const matchedAsset = assetLookup.get(key);
    if (matchedAsset?.image_url && isSafeImageUrl(matchedAsset.image_url)) {
      return { src: matchedAsset.image_url, asset: matchedAsset };
    }
  }

  if (src && isSafeImageUrl(src)) {
    return { src, asset: null };
  }

  const documentRelativeUrl = src ? resolveAgainstDocumentUrl(src, sourceUrl) : null;
  if (documentRelativeUrl) {
    return { src: documentRelativeUrl, asset: null };
  }

  if (src.startsWith('/')) {
    return { src, asset: null };
  }

  return { src: null, asset: null };
};

const positiveNumber = (value: unknown): number | null => {
  const numberValue = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numberValue) && numberValue > 0 ? numberValue : null;
};

export const resolveReaderImageAspectRatio = (
  width?: unknown,
  height?: unknown,
  bbox?: unknown,
): number => {
  const explicitWidth = positiveNumber(width);
  const explicitHeight = positiveNumber(height);
  if (explicitWidth && explicitHeight) {
    return explicitWidth / explicitHeight;
  }

  if (Array.isArray(bbox) && bbox.length >= 4) {
    const left = positiveNumber(bbox[0]) ?? 0;
    const top = positiveNumber(bbox[1]) ?? 0;
    const right = positiveNumber(bbox[2]);
    const bottom = positiveNumber(bbox[3]);
    if (right && bottom && right > left && bottom > top) {
      return (right - left) / (bottom - top);
    }
  }

  if (bbox && typeof bbox === 'object') {
    const candidate = bbox as Record<string, unknown>;
    const left = positiveNumber(candidate.x0 ?? candidate.left) ?? 0;
    const top = positiveNumber(candidate.y0 ?? candidate.top) ?? 0;
    const right = positiveNumber(candidate.x1 ?? candidate.right);
    const bottom = positiveNumber(candidate.y1 ?? candidate.bottom);
    if (right && bottom && right > left && bottom > top) {
      return (right - left) / (bottom - top);
    }
  }

  return 4 / 3;
};
