export type ParagraphSpacing = 'compact' | 'standard' | 'relaxed';
export type ReadingWidth = 'standard' | 'wide';

export type ReadingPreferences = {
  fontSize: number;
  lineHeight: number;
  paragraphSpacing: ParagraphSpacing;
  readingWidth: ReadingWidth;
};

export const READING_PREFERENCES_STORAGE_KEY = 'readverse.preferences.reading.v1';

export const FONT_SIZE_MIN = 14;
export const FONT_SIZE_MAX = 24;
export const LINE_HEIGHT_OPTIONS = [1.6, 1.8, 2.0] as const;

export const DEFAULT_READING_PREFERENCES: ReadingPreferences = {
  fontSize: 17,
  lineHeight: 1.8,
  paragraphSpacing: 'standard',
  readingWidth: 'standard',
};

const PARAGRAPH_SPACING_VALUES: ParagraphSpacing[] = ['compact', 'standard', 'relaxed'];
const READING_WIDTH_VALUES: ReadingWidth[] = ['standard', 'wide'];

// Tailwind 类名必须以完整字面量出现，这里用查表而不是字符串拼接。
const PARAGRAPH_SPACING_CLASSES: Record<ParagraphSpacing, string> = {
  compact: 'space-y-5',
  standard: 'space-y-8',
  relaxed: 'space-y-11',
};

const READING_WIDTH_CLASSES: Record<ReadingWidth, string> = {
  standard: 'max-w-2xl',
  wide: 'max-w-3xl',
};

export const clampFontSize = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_READING_PREFERENCES.fontSize;
  }
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(parsed)));
};

export const clampLineHeight = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_READING_PREFERENCES.lineHeight;
  }
  let nearest: number = LINE_HEIGHT_OPTIONS[0];
  for (const option of LINE_HEIGHT_OPTIONS) {
    if (Math.abs(option - parsed) < Math.abs(nearest - parsed)) {
      nearest = option;
    }
  }
  return nearest;
};

export const normalizeReadingPreferences = (value: unknown): ReadingPreferences => {
  if (!value || typeof value !== 'object') {
    return { ...DEFAULT_READING_PREFERENCES };
  }
  const candidate = value as Partial<ReadingPreferences>;
  return {
    fontSize: clampFontSize(candidate.fontSize),
    lineHeight: clampLineHeight(candidate.lineHeight),
    paragraphSpacing: PARAGRAPH_SPACING_VALUES.includes(candidate.paragraphSpacing as ParagraphSpacing)
      ? (candidate.paragraphSpacing as ParagraphSpacing)
      : DEFAULT_READING_PREFERENCES.paragraphSpacing,
    readingWidth: READING_WIDTH_VALUES.includes(candidate.readingWidth as ReadingWidth)
      ? (candidate.readingWidth as ReadingWidth)
      : DEFAULT_READING_PREFERENCES.readingWidth,
  };
};

export const loadReadingPreferences = (): ReadingPreferences => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_READING_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(READING_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_READING_PREFERENCES };
    }
    return normalizeReadingPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_READING_PREFERENCES };
  }
};

export const saveReadingPreferences = (preferences: ReadingPreferences): void => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(
      READING_PREFERENCES_STORAGE_KEY,
      JSON.stringify(normalizeReadingPreferences(preferences)),
    );
  } catch {
    // 存储满 / 隐私模式时静默失败，偏好退化为会话内生效。
  }
};

export const resolveParagraphSpacingClass = (spacing: ParagraphSpacing): string =>
  PARAGRAPH_SPACING_CLASSES[spacing] ?? PARAGRAPH_SPACING_CLASSES.standard;

export const resolveReadingWidthClass = (width: ReadingWidth): string =>
  READING_WIDTH_CLASSES[width] ?? READING_WIDTH_CLASSES.standard;
