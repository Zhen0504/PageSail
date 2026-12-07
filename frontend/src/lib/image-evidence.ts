import type { DocumentItem, ImageAssetItem } from '../types/document';

export type ImageEvidenceItem = {
  label: string;
  url: string;
};

export type ImageEvidenceSummary = {
  totalCount: number;
  items: ImageEvidenceItem[];
};

const toImageLabel = (asset: ImageAssetItem): string => {
  const pageNumber = typeof asset.page_index === 'number' ? `第 ${asset.page_index + 1} 页` : '图片';
  const caption = asset.caption?.trim();
  return caption ? `${pageNumber} · ${caption}` : pageNumber;
};

export const buildImageEvidence = (
  document: Pick<DocumentItem, 'image_assets'>,
  maxItems = 2,
): ImageEvidenceSummary => {
  const assets = Array.isArray(document.image_assets) ? document.image_assets : [];
  const items = assets
    .filter((asset): asset is ImageAssetItem => !!asset?.image_url)
    .slice(0, maxItems)
    .map((asset) => ({
      label: toImageLabel(asset),
      url: asset.image_url,
    }));

  return {
    totalCount: assets.length,
    items,
  };
};
