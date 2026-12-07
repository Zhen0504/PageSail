import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchDocumentDetail, fetchDocuments } from './documents';

class MemoryStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const installWindowShim = () => {
  const storage = new MemoryStorage();
  storage.setItem('readverse_device_uuid', 'c3652aba-708e-5c0d-842e-4fa3f81aaea8');
  storage.setItem('readverse_device_secret', 'a'.repeat(32));
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: storage,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    },
  });
};

test('fetchDocuments sends pagination query parameters', async () => {
  installWindowShim();
  let observedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((url) => {
    observedUrl = String(url);
    return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
  }) as typeof fetch;

  try {
    await fetchDocuments({ limit: 25, offset: 50 });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(observedUrl, '/api/v1/documents/?limit=25&offset=50');
});

test('fetchDocuments loads all preview pages by default', async () => {
  installWindowShim();
  const observedUrls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((url) => {
    observedUrls.push(String(url));
    const pageIndex = observedUrls.length - 1;
    const pageLength = pageIndex === 0 ? 100 : 2;
    const items = Array.from({ length: pageLength }, (_, index) => ({
      id: `doc-${pageIndex}-${index}`,
      device_uuid: 'device-1',
      title: `文档 ${pageIndex}-${index}`,
      raw_content: '预览',
      created_at: null,
      content_is_preview: true,
    }));
    return Promise.resolve(new Response(JSON.stringify(items), { status: 200 }));
  }) as typeof fetch;

  try {
    const documents = await fetchDocuments();
    assert.equal(documents.length, 102);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(observedUrls, [
    '/api/v1/documents/?limit=100&offset=0',
    '/api/v1/documents/?limit=100&offset=100',
  ]);
});

test('fetchDocumentDetail fetches one document by id', async () => {
  installWindowShim();
  let observedUrl = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((url) => {
    observedUrl = String(url);
    return Promise.resolve(
      new Response(
        JSON.stringify({
          id: 'doc-1',
          device_uuid: 'device-1',
          title: '全文',
          raw_content: '完整正文',
          created_at: null,
          content_is_preview: false,
        }),
        { status: 200 },
      ),
    );
  }) as typeof fetch;

  try {
    const document = await fetchDocumentDetail('doc-1');
    assert.equal(document.raw_content, '完整正文');
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(observedUrl, '/api/v1/documents/doc-1');
});
