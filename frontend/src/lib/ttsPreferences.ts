export type TtsSpeechRate = 'slow' | 'normal' | 'fast';
export type TtsVoice = 'Elias' | 'Ethan';

export type TtsPreferences = {
  speechRate: TtsSpeechRate;
  voice: TtsVoice;
};

export const TTS_PREFERENCES_STORAGE_KEY = 'readverse.preferences.tts.v1';

export const TTS_SPEECH_RATE_OPTIONS: Array<{
  value: TtsSpeechRate;
  label: string;
  helper: string;
}> = [
  { value: 'slow', label: '较慢', helper: '更适合精听' },
  { value: 'normal', label: '标准', helper: '默认语速' },
  { value: 'fast', label: '较快', helper: '更适合速览' },
];

export const TTS_VOICE_OPTIONS: Array<{
  value: TtsVoice;
  label: string;
  helper: string;
}> = [
  { value: 'Elias', label: 'Elias', helper: '默认男声' },
  { value: 'Ethan', label: 'Ethan', helper: '备选男声' },
];

export const DEFAULT_TTS_PREFERENCES: TtsPreferences = {
  speechRate: 'normal',
  voice: 'Elias',
};

const SPEECH_RATE_VALUES = TTS_SPEECH_RATE_OPTIONS.map((option) => option.value);
const VOICE_VALUES = TTS_VOICE_OPTIONS.map((option) => option.value);

export const normalizeTtsPreferences = (value: unknown): TtsPreferences => {
  if (!value || typeof value !== 'object') {
    return { ...DEFAULT_TTS_PREFERENCES };
  }
  const candidate = value as Partial<TtsPreferences>;
  return {
    speechRate: SPEECH_RATE_VALUES.includes(candidate.speechRate as TtsSpeechRate)
      ? (candidate.speechRate as TtsSpeechRate)
      : DEFAULT_TTS_PREFERENCES.speechRate,
    voice: VOICE_VALUES.includes(candidate.voice as TtsVoice)
      ? (candidate.voice as TtsVoice)
      : DEFAULT_TTS_PREFERENCES.voice,
  };
};

export const loadTtsPreferences = (): TtsPreferences => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_TTS_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(TTS_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_TTS_PREFERENCES };
    }
    return normalizeTtsPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TTS_PREFERENCES };
  }
};

export const saveTtsPreferences = (preferences: TtsPreferences): void => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(
      TTS_PREFERENCES_STORAGE_KEY,
      JSON.stringify(normalizeTtsPreferences(preferences)),
    );
  } catch {
    // 存储满 / 隐私模式时静默失败，偏好退化为会话内生效。
  }
};
