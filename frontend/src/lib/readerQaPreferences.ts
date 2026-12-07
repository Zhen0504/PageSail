import type {
  ReaderQaAnswerLength,
  ReaderQaEvidenceDensity,
  ReaderQaPreferences,
} from '../types/readerQa';

export const READER_QA_PREFERENCES_STORAGE_KEY = 'readverse.preferences.reader-qa.v1';

export const ANSWER_LENGTH_OPTIONS: Array<{
  value: ReaderQaAnswerLength;
  label: string;
  helper: string;
}> = [
  { value: 'brief', label: '简短', helper: '更短直答' },
  { value: 'standard', label: '标准', helper: '默认平衡' },
  { value: 'detailed', label: '详细', helper: '展开边界' },
];

export const EVIDENCE_DENSITY_OPTIONS: Array<{
  value: ReaderQaEvidenceDensity;
  label: string;
  helper: string;
}> = [
  { value: 'light', label: '轻量', helper: '少量证据' },
  { value: 'standard', label: '标准', helper: '保留依据' },
  { value: 'dense', label: '密集', helper: '区分来源' },
];

export const DEFAULT_READER_QA_PREFERENCES: ReaderQaPreferences = {
  answerLength: 'standard',
  evidenceDensity: 'standard',
};

const ANSWER_LENGTH_VALUES = ANSWER_LENGTH_OPTIONS.map((option) => option.value);
const EVIDENCE_DENSITY_VALUES = EVIDENCE_DENSITY_OPTIONS.map((option) => option.value);

export const normalizeReaderQaPreferences = (value: unknown): ReaderQaPreferences => {
  if (!value || typeof value !== 'object') {
    return { ...DEFAULT_READER_QA_PREFERENCES };
  }
  const candidate = value as Partial<ReaderQaPreferences>;
  return {
    answerLength: ANSWER_LENGTH_VALUES.includes(candidate.answerLength as ReaderQaAnswerLength)
      ? (candidate.answerLength as ReaderQaAnswerLength)
      : DEFAULT_READER_QA_PREFERENCES.answerLength,
    evidenceDensity: EVIDENCE_DENSITY_VALUES.includes(candidate.evidenceDensity as ReaderQaEvidenceDensity)
      ? (candidate.evidenceDensity as ReaderQaEvidenceDensity)
      : DEFAULT_READER_QA_PREFERENCES.evidenceDensity,
  };
};

export const loadReaderQaPreferences = (): ReaderQaPreferences => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_READER_QA_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(READER_QA_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_READER_QA_PREFERENCES };
    }
    return normalizeReaderQaPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_READER_QA_PREFERENCES };
  }
};

export const saveReaderQaPreferences = (preferences: ReaderQaPreferences): void => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(
      READER_QA_PREFERENCES_STORAGE_KEY,
      JSON.stringify(normalizeReaderQaPreferences(preferences)),
    );
  } catch {
    // 存储满 / 隐私模式时静默失败，偏好退化为会话内生效。
  }
};
