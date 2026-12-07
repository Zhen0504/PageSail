import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_READER_QA_PREFERENCES,
  READER_QA_PREFERENCES_STORAGE_KEY,
  loadReaderQaPreferences,
  normalizeReaderQaPreferences,
  saveReaderQaPreferences,
} from './readerQaPreferences';

type StorageLike = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

const installMemoryStorage = (): Map<string, string> => {
  const store = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
  (globalThis as { window?: unknown }).window = { localStorage: storage };
  return store;
};

const uninstallMemoryStorage = () => {
  delete (globalThis as { window?: unknown }).window;
};

test('normalizeReaderQaPreferences 对非法输入回退默认值', () => {
  assert.deepEqual(normalizeReaderQaPreferences(null), DEFAULT_READER_QA_PREFERENCES);
  assert.deepEqual(normalizeReaderQaPreferences('junk'), DEFAULT_READER_QA_PREFERENCES);
  assert.deepEqual(
    normalizeReaderQaPreferences({
      answerLength: 'essay',
      evidenceDensity: 'everything',
    }),
    DEFAULT_READER_QA_PREFERENCES,
  );
});

test('save/load 在 localStorage 中往返保留 Reader QA 偏好', () => {
  const store = installMemoryStorage();
  try {
    saveReaderQaPreferences({
      answerLength: 'brief',
      evidenceDensity: 'dense',
    });
    assert.ok(store.has(READER_QA_PREFERENCES_STORAGE_KEY));
    assert.deepEqual(loadReaderQaPreferences(), {
      answerLength: 'brief',
      evidenceDensity: 'dense',
    });
  } finally {
    uninstallMemoryStorage();
  }
});

test('load 对损坏 JSON 回退默认值', () => {
  const store = installMemoryStorage();
  try {
    store.set(READER_QA_PREFERENCES_STORAGE_KEY, '{broken json');
    assert.deepEqual(loadReaderQaPreferences(), DEFAULT_READER_QA_PREFERENCES);
  } finally {
    uninstallMemoryStorage();
  }
});

test('无 window 环境下 load 返回默认值且 save 不抛错', () => {
  assert.deepEqual(loadReaderQaPreferences(), DEFAULT_READER_QA_PREFERENCES);
  assert.doesNotThrow(() => saveReaderQaPreferences(DEFAULT_READER_QA_PREFERENCES));
});
