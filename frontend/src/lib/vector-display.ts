export const formatCompactVectorVersion = (value?: string | null): string => {
  const normalized = value?.trim();
  if (!normalized) {
    return '未同步';
  }

  if (normalized.length <= 14) {
    return normalized;
  }

  return `${normalized.slice(0, 8)}…${normalized.slice(-4)}`;
};
