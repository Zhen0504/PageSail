export const shouldOpenHomeDrawerFromSwipe = (input: {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}): boolean => {
  if (input.startX >= 24) {
    return false;
  }
  const deltaX = input.endX - input.startX;
  const deltaY = input.endY - input.startY;
  return deltaX >= 60 && deltaX > Math.abs(deltaY) * 1.5;
};

export const nextHomeArticleLimit = (current: number, total: number, pageSize = 24): number =>
  Math.min(total, Math.max(pageSize, current + pageSize));

export const shouldShowHomeScrollTop = (scrollY: number, viewportHeight: number): boolean => {
  const normalizedScrollY = Math.max(0, scrollY);
  const normalizedViewportHeight = Math.max(0, viewportHeight);
  const threshold = Math.min(320, Math.max(160, normalizedViewportHeight * 0.35));
  return normalizedScrollY > threshold;
};
