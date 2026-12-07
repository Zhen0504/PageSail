import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_READING_PREFERENCES,
  READING_PREFERENCES_STORAGE_KEY,
  clampFontSize,
  clampLineHeight,
  loadReadingPreferences,
  normalizeReadingPreferences,
  resolveParagraphSpacingClass,
  resolveReadingWidthClass,
  saveReadingPreferences,
} from './readingPreferences';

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

test('clampFontSize 限制在 14-24 并取整', () => {
  assert.equal(clampFontSize(10), 14);
  assert.equal(clampFontSize(30), 24);
  assert.equal(clampFontSize(17.6), 18);
  assert.equal(clampFontSize('not-a-number'), DEFAULT_READING_PREFERENCES.fontSize);
});

test('clampLineHeight 吸附到最近档位', () => {
  assert.equal(clampLineHeight(1.55), 1.6);
  assert.equal(clampLineHeight(1.9), 1.8);
  assert.equal(clampLineHeight(5), 2.0);
  assert.equal(clampLineHeight(undefined), DEFAULT_READING_PREFERENCES.lineHeight);
});

test('normalizeReadingPreferences 对非法输入回退默认值', () => {
  assert.deepEqual(normalizeReadingPreferences(null), DEFAULT_READING_PREFERENCES);
  assert.deepEqual(normalizeReadingPreferences('junk'), DEFAULT_READING_PREFERENCES);
  const normalized = normalizeReadingPreferences({
    fontSize: 99,
    lineHeight: 0,
    paragraphSpacing: 'huge',
    readingWidth: 'ultra',
  });
  assert.deepEqual(normalized, {
    fontSize: 24,
    lineHeight: 1.6,
    paragraphSpacing: 'standard',
    readingWidth: 'standard',
  });
});

test('save/load 在 localStorage 中往返保留偏好', () => {
  const store = installMemoryStorage();
  try {
    saveReadingPreferences({
      fontSize: 20,
      lineHeight: 2.0,
      paragraphSpacing: 'relaxed',
      readingWidth: 'wide',
    });
    assert.ok(store.has(READING_PREFERENCES_STORAGE_KEY));
    const loaded = loadReadingPreferences();
    assert.deepEqual(loaded, {
      fontSize: 20,
      lineHeight: 2.0,
      paragraphSpacing: 'relaxed',
      readingWidth: 'wide',
    });
  } finally {
    uninstallMemoryStorage();
  }
});

test('load 对损坏 JSON 回退默认值', () => {
  const store = installMemoryStorage();
  try {
    store.set(READING_PREFERENCES_STORAGE_KEY, '{broken json');
    assert.deepEqual(loadReadingPreferences(), DEFAULT_READING_PREFERENCES);
  } finally {
    uninstallMemoryStorage();
  }
});

test('无 window 环境下 load 返回默认值且 save 不抛错', () => {
  assert.deepEqual(loadReadingPreferences(), DEFAULT_READING_PREFERENCES);
  assert.doesNotThrow(() => saveReadingPreferences(DEFAULT_READING_PREFERENCES));
});

test('间距与宽度映射为完整 Tailwind 类名', () => {
  assert.equal(resolveParagraphSpacingClass('compact'), 'space-y-5');
  assert.equal(resolveParagraphSpacingClass('standard'), 'space-y-8');
  assert.equal(resolveParagraphSpacingClass('relaxed'), 'space-y-11');
  assert.equal(resolveReadingWidthClass('standard'), 'max-w-2xl');
  assert.equal(resolveReadingWidthClass('wide'), 'max-w-3xl');
});
