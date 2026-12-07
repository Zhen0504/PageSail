export const READER_PROGRESSIVE_RENDER_THRESHOLD = 180;
export const READER_INITIAL_RENDER_LIMIT = 120;
export const READER_RENDER_BATCH_SIZE = 80;
export const READER_TARGET_RENDER_OVERSCAN = 24;

const clampTotal = (totalBlocks: number): number => Math.max(0, Math.floor(totalBlocks));

export const shouldUseProgressiveReaderRender = (
  totalBlocks: number,
  threshold = READER_PROGRESSIVE_RENDER_THRESHOLD,
): boolean => clampTotal(totalBlocks) > Math.max(0, Math.floor(threshold));

export const getInitialReaderRenderLimit = (
  totalBlocks: number,
  initialLimit = READER_INITIAL_RENDER_LIMIT,
  threshold = READER_PROGRESSIVE_RENDER_THRESHOLD,
): number => {
  const total = clampTotal(totalBlocks);
  if (!shouldUseProgressiveReaderRender(total, threshold)) {
    return total;
  }
  return Math.min(total, Math.max(1, Math.floor(initialLimit)));
};

export const expandReaderRenderLimitByBatch = (
  currentLimit: number,
  totalBlocks: number,
  batchSize = READER_RENDER_BATCH_SIZE,
): number => {
  const total = clampTotal(totalBlocks);
  const current = Math.max(0, Math.floor(currentLimit));
  return Math.min(total, current + Math.max(1, Math.floor(batchSize)));
};

export const expandReaderRenderLimitForIndex = (
  currentLimit: number,
  totalBlocks: number,
  targetIndex: number,
  overscan = READER_TARGET_RENDER_OVERSCAN,
): number => {
  const total = clampTotal(totalBlocks);
  if (total === 0) {
    return 0;
  }
  const index = Math.min(Math.max(0, Math.floor(targetIndex)), total - 1);
  const targetLimit = Math.min(total, index + 1 + Math.max(0, Math.floor(overscan)));
  return Math.max(Math.min(total, Math.max(0, Math.floor(currentLimit))), targetLimit);
};

export const isReaderRenderComplete = (currentLimit: number, totalBlocks: number): boolean =>
  Math.max(0, Math.floor(currentLimit)) >= clampTotal(totalBlocks);
