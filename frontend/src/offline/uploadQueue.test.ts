import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetUploadQueueForTests,
  enqueuePendingFileUpload,
  enqueuePendingLinkImport,
  markPendingFileUploadAsProcessing,
  readLatestReplaySummary,
  readPendingFileBlob,
  readPendingUploads,
  removePendingUploadById,
  writeLatestReplaySummary,
} from './uploadQueue';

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
  __resetUploadQueueForTests();
});

test.afterEach(async () => {
  const tasks = readPendingUploads();
  for (const task of tasks) {
    await removePendingUploadById(task.id);
  }
  __resetUploadQueueForTests();
});

test('enqueuePendingFileUpload stores file metadata and blob for later replay', async () => {
  const file = new File(['hello offline'], 'paper.pdf', { type: 'application/pdf' });

  const task = await enqueuePendingFileUpload(file);
  const queued = readPendingUploads();
  const restored = await readPendingFileBlob(task.id);

  assert.equal(task.kind, 'file');
  assert.equal(task.status, 'pending');
  assert.equal(queued.length, 1);
  assert.equal(queued[0]?.kind, 'file');
  if (queued[0]?.kind === 'file') {
    assert.equal(queued[0].payload.name, 'paper.pdf');
  }
  assert.ok(restored);
  assert.equal(restored?.name, 'paper.pdf');
  assert.equal(await restored?.text(), 'hello offline');
});

test('markPendingFileUploadAsProcessing updates remote task info and clears local blob', async () => {
  const file = new File(['queue me'], 'slides.pptx', {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });

  const task = await enqueuePendingFileUpload(file);
  await markPendingFileUploadAsProcessing(task.id, {
    remoteTaskId: 'remote-task-1',
    remoteDocId: 'remote-doc-1',
  });

  const queued = readPendingUploads();
  const restored = await readPendingFileBlob(task.id);

  assert.equal(queued[0]?.status, 'processing');
  assert.equal(queued[0]?.kind, 'file');
  if (queued[0]?.kind === 'file') {
    assert.equal(queued[0].payload.remoteTaskId, 'remote-task-1');
    assert.equal(queued[0].payload.remoteDocId, 'remote-doc-1');
    assert.equal(queued[0].payload.blobKey, null);
  }
  assert.equal(restored, null);
});

test('enqueuePendingLinkImport reuses existing task for the same url', () => {
  const first = enqueuePendingLinkImport({ url: 'www.baidu.com' });
  const second = enqueuePendingLinkImport({ url: 'https://www.baidu.com:443/' });
  const queued = readPendingUploads();

  assert.equal(first.id, second.id);
  assert.equal(queued.length, 1);
  assert.equal(queued[0]?.kind, 'link');
  if (queued[0]?.kind === 'link') {
    assert.equal(queued[0].payload.url, 'https://www.baidu.com/');
  }
});

test('writeLatestReplaySummary persists per-item replay results', () => {
  writeLatestReplaySummary({
    updatedAt: '2026-04-15T10:00:00.000Z',
    successCount: 2,
    failedCount: 1,
    processingCount: 1,
    items: [
      {
        taskId: 'task-text',
        kind: 'text',
        label: '离线文本速记',
        outcome: 'success',
        message: '已同步',
      },
      {
        taskId: 'task-file',
        kind: 'file',
        label: 'paper.pdf',
        outcome: 'processing',
        message: '已上传，正在解析',
      },
    ],
  });

  const summary = readLatestReplaySummary();

  assert.ok(summary);
  assert.equal(summary?.successCount, 2);
  assert.equal(summary?.processingCount, 1);
  assert.equal(summary?.items[1]?.label, 'paper.pdf');
});
