import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetReadingProgressForTests,
  formatReadSeconds,
  getMostRecentReadingProgress,
  getReadingProgressByDocId,
  getReadingProgressEntries,
  removeReadingProgress,
  upsertReadingProgress,
} from './readingProgress';

const createLocalStorageMock = () => {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
};

test.beforeEach(() => {
  const localStorage = createLocalStorageMock();
  (globalThis as { window?: unknown }).window = { localStorage };
  __resetReadingProgressForTests();
});

test.afterEach(() => {
  __resetReadingProgressForTests();
});

test('upsertReadingProgress 记录位置并刷新后可读回', () => {
  upsertReadingProgress({
    docId: 'doc-1',
    title: '量化白皮书',
    paragraphId: 'rvp-progress1',
    paragraphIndex: 5,
    paragraphPreview: '这一段说明端侧量化部署的关键约束。',
    totalParagraphs: 40,
  });

  const entry = getReadingProgressByDocId('doc-1');
  assert.ok(entry);
  assert.equal(entry.title, '量化白皮书');
  assert.equal(entry.paragraphId, 'rvp-progress1');
  assert.equal(entry.paragraphIndex, 5);
  assert.equal(entry.paragraphPreview, '这一段说明端侧量化部署的关键约束。');
  assert.equal(entry.totalParagraphs, 40);
  assert.equal(entry.readSeconds, 0);
});

test('addReadSeconds 累计阅读时长且不覆盖已有位置', () => {
  upsertReadingProgress({ docId: 'doc-1', title: 'A', paragraphIndex: 3, totalParagraphs: 10 });
  upsertReadingProgress({ docId: 'doc-1', addReadSeconds: 10 });
  upsertReadingProgress({ docId: 'doc-1', addReadSeconds: 20 });

  const entry = getReadingProgressByDocId('doc-1');
  assert.ok(entry);
  assert.equal(entry.readSeconds, 30);
  assert.equal(entry.paragraphIndex, 3);
  assert.equal(entry.paragraphId, null);
  assert.equal(entry.title, 'A');
});

test('getMostRecentReadingProgress 返回最近更新的文档', () => {
  upsertReadingProgress({ docId: 'doc-1', title: '早', paragraphIndex: 1 });
  upsertReadingProgress({ docId: 'doc-2', title: '晚', paragraphIndex: 2 });

  assert.equal(getMostRecentReadingProgress()?.docId, 'doc-2');
});

test('removeReadingProgress 删除指定记录', () => {
  upsertReadingProgress({ docId: 'doc-1', title: 'A' });
  removeReadingProgress('doc-1');
  assert.equal(getReadingProgressByDocId('doc-1'), null);
  assert.equal(getMostRecentReadingProgress(), null);
});

test('记录数量裁剪到上限且非法输入被钳制', () => {
  for (let index = 0; index < 25; index += 1) {
    upsertReadingProgress({ docId: `doc-${index}`, title: `t${index}` });
  }
  assert.equal(getReadingProgressEntries().length, 20);

  upsertReadingProgress({
    docId: 'doc-bad',
    paragraphIndex: -5,
    totalParagraphs: Number.NaN,
    addReadSeconds: -100,
  });
  const entry = getReadingProgressByDocId('doc-bad');
  assert.ok(entry);
  assert.equal(entry.paragraphIndex, 0);
  assert.equal(entry.paragraphId, null);
  assert.equal(entry.paragraphPreview, '');
  assert.equal(entry.totalParagraphs, 0);
  assert.equal(entry.readSeconds, 0);
});

test('累计阅读时长不覆盖已有稳定段落锚点', () => {
  upsertReadingProgress({
    docId: 'doc-stable',
    title: '稳定锚点',
    paragraphId: 'rvp-stable',
    paragraphIndex: 4,
    paragraphPreview: '稳定段落预览',
  });
  upsertReadingProgress({ docId: 'doc-stable', addReadSeconds: 15 });

  const entry = getReadingProgressByDocId('doc-stable');
  assert.ok(entry);
  assert.equal(entry.paragraphId, 'rvp-stable');
  assert.equal(entry.paragraphIndex, 4);
  assert.equal(entry.paragraphPreview, '稳定段落预览');
  assert.equal(entry.readSeconds, 15);
});

test('旧阅读进度记录缺少稳定段落字段时仍兼容读取', () => {
  const windowRef = (globalThis as { window?: { localStorage: Storage } }).window!;
  const deviceUuid = windowRef.localStorage.getItem('readverse_device_uuid');
  const scopedKey = `readverse.offline.reading-progress.v1:${deviceUuid}`;
  windowRef.localStorage.setItem(
    scopedKey,
    JSON.stringify({
      deviceUuid,
      entries: [
        {
          docId: 'doc-legacy',
          title: '旧记录',
          paragraphIndex: 6,
          totalParagraphs: 20,
          readSeconds: 90,
          updatedAt: new Date().toISOString(),
        },
      ],
    }),
  );

  const entry = getReadingProgressByDocId('doc-legacy');
  assert.ok(entry);
  assert.equal(entry.paragraphId, null);
  assert.equal(entry.paragraphPreview, '');
  assert.equal(entry.paragraphIndex, 6);
});

test('formatReadSeconds 输出人类可读时长', () => {
  assert.equal(formatReadSeconds(45), '45 秒');
  assert.equal(formatReadSeconds(60), '1 分钟');
  assert.equal(formatReadSeconds(150), '2 分钟');
  assert.equal(formatReadSeconds(3900), '1 小时 5 分钟');
});
