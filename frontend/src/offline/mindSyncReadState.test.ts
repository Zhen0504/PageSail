import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isMindSyncArchiveRead,
  markMindSyncArchiveRead,
  readMindSyncReadState,
} from './mindSyncReadState';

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
  localStorage.setItem('readverse_device_uuid', 'device-mind-sync');
  (globalThis as { window?: unknown }).window = { localStorage };
});

test.afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

test('mind sync archive becomes read after playback is opened', () => {
  assert.equal(isMindSyncArchiveRead('archive-1'), false);

  markMindSyncArchiveRead('archive-1');

  assert.equal(isMindSyncArchiveRead('archive-1'), true);
  assert.deepEqual(readMindSyncReadState().readArchiveIds, ['archive-1']);
});

test('mind sync read state is isolated by device uuid', () => {
  markMindSyncArchiveRead('archive-1');
  window.localStorage.setItem('readverse_device_uuid', 'device-other');

  assert.equal(isMindSyncArchiveRead('archive-1'), false);
  assert.deepEqual(readMindSyncReadState().readArchiveIds, []);
});

test('marking the same archive twice does not duplicate state', () => {
  markMindSyncArchiveRead('archive-1');
  markMindSyncArchiveRead('archive-1');

  assert.deepEqual(readMindSyncReadState().readArchiveIds, ['archive-1']);
});
