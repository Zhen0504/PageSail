export type ReaderFocusCandidate = {
  id: string;
  text: string;
  top: number;
  bottom: number;
};

export type ReaderFocusScore = {
  id: string;
  text: string;
  top: number;
  bottom: number;
  score: number;
  distanceFromAnchor: number;
  visiblePixels: number;
  visibleRatio: number;
};

type ReaderFocusOptions = {
  anchorRatio?: number;
  topMargin?: number;
  bottomMargin?: number;
  isAtDocumentStart?: boolean;
  isAtDocumentEnd?: boolean;
};

const DEFAULT_ANCHOR_RATIO = 0.35;
const DEFAULT_TOP_MARGIN = 80;
const DEFAULT_BOTTOM_MARGIN = 40;
const DEFAULT_FALLBACK_WINDOW = 12;
const DEFAULT_MAX_VISIBLE_CANDIDATES = 80;

const legacyIndexFromParagraphId = (paragraphId: string | null | undefined): number | null => {
  const matched = paragraphId?.trim().match(/^p(\d+)$/i);
  if (!matched) {
    return null;
  }
  const parsed = Number.parseInt(matched[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed - 1 : null;
};

const paragraphIdFromIndex = (index: number): string => `p${index + 1}`;

export const selectReaderFocusCandidateIds = ({
  visibleIds,
  orderedParagraphIds,
  activeParagraphId,
  totalParagraphs,
  fallbackWindow = DEFAULT_FALLBACK_WINDOW,
  maxVisibleCandidates = DEFAULT_MAX_VISIBLE_CANDIDATES,
}: {
  visibleIds: Iterable<string>;
  orderedParagraphIds?: readonly string[];
  activeParagraphId?: string | null;
  totalParagraphs: number;
  fallbackWindow?: number;
  maxVisibleCandidates?: number;
}): string[] => {
  const total = Math.max(0, Math.floor(totalParagraphs));
  if (total === 0) {
    return [];
  }
  const orderedIds = orderedParagraphIds?.slice(0, total) || [];
  const orderedIndexById = new Map(orderedIds.map((id, index) => [id, index] as const));
  const indexFromParagraphId = (paragraphId: string | null | undefined): number | null => {
    if (!paragraphId) {
      return null;
    }
    const orderedIndex = orderedIndexById.get(paragraphId);
    if (orderedIndex !== undefined) {
      return orderedIndex;
    }
    return legacyIndexFromParagraphId(paragraphId);
  };
  const idFromIndex = (index: number): string => orderedIds[index] || paragraphIdFromIndex(index);

  const uniqueVisible = [...new Set([...visibleIds])]
    .map((id) => ({ id, index: indexFromParagraphId(id) }))
    .filter((item): item is { id: string; index: number } =>
      item.index !== null && item.index >= 0 && item.index < total,
    )
    .sort((a, b) => a.index - b.index);
  if (uniqueVisible.length > 0) {
    return uniqueVisible.slice(0, Math.max(1, maxVisibleCandidates)).map((item) => item.id);
  }

  const activeIndex = indexFromParagraphId(activeParagraphId);
  const safeWindow = Math.max(0, Math.floor(fallbackWindow));
  const centerIndex =
    activeIndex !== null && activeIndex >= 0 && activeIndex < total ? activeIndex : 0;
  const start = Math.max(0, centerIndex - safeWindow);
  const end = Math.min(total - 1, centerIndex + safeWindow);
  const ids: string[] = [];
  for (let index = start; index <= end; index += 1) {
    ids.push(idFromIndex(index));
  }
  return ids;
};

export const scoreReaderFocusCandidate = (
  candidate: ReaderFocusCandidate,
  viewportHeight: number,
  options: ReaderFocusOptions = {},
): ReaderFocusScore | null => {
  const id = candidate.id.trim();
  const text = candidate.text.trim();
  const height = candidate.bottom - candidate.top;
  if (!id || !text || height <= 0 || viewportHeight <= 0) {
    return null;
  }

  const topMargin = options.topMargin ?? DEFAULT_TOP_MARGIN;
  const bottomMargin = options.bottomMargin ?? DEFAULT_BOTTOM_MARGIN;
  const viewportTop = topMargin;
  const viewportBottom = viewportHeight - bottomMargin;
  const visibleTop = Math.max(candidate.top, viewportTop);
  const visibleBottom = Math.min(candidate.bottom, viewportBottom);
  const visiblePixels = Math.max(0, visibleBottom - visibleTop);
  if (visiblePixels <= 0) {
    return null;
  }

  const anchor = viewportHeight * (options.anchorRatio ?? DEFAULT_ANCHOR_RATIO);
  const distanceFromAnchor =
    candidate.top <= anchor && candidate.bottom >= anchor
      ? 0
      : Math.min(Math.abs(candidate.top - anchor), Math.abs(candidate.bottom - anchor));
  const visibleRatio = Math.min(1, visiblePixels / height);
  const score =
    Math.max(0, viewportHeight - distanceFromAnchor) +
    visibleRatio * 100 +
    Math.min(visiblePixels, 240) * 0.2;

  return {
    id,
    text,
    top: candidate.top,
    bottom: candidate.bottom,
    score,
    distanceFromAnchor,
    visiblePixels,
    visibleRatio,
  };
};

export const pickFocusedReaderParagraph = (
  candidates: ReaderFocusCandidate[],
  viewportHeight: number,
  options: ReaderFocusOptions = {},
): ReaderFocusScore | null => {
  const scored = candidates
    .map((candidate) => scoreReaderFocusCandidate(candidate, viewportHeight, options))
    .filter((item): item is ReaderFocusScore => item !== null);

  if (options.isAtDocumentStart) {
    return [...scored].sort((a, b) => a.top - b.top)[0] ?? null;
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.distanceFromAnchor !== b.distanceFromAnchor) {
      return a.distanceFromAnchor - b.distanceFromAnchor;
    }
    return b.visiblePixels - a.visiblePixels;
  });

  return scored[0] ?? null;
};
