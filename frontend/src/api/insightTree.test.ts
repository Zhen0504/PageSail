import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchInsightTreeEvidence } from './insightTree';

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

test('fetchInsightTreeEvidence posts node label and doc ids', async () => {
  installWindowShim();
  let observedUrl = '';
  let observedBody = '';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((url, init) => {
    observedUrl = String(url);
    observedBody = String(init?.body ?? '');
    return Promise.resolve(
      new Response(
        JSON.stringify({
          label: 'RAG',
          evidence: [
            {
              doc_id: 'doc-1',
              title: 'RAG 证据',
              snippet: 'RAG 片段',
              relevance: '正文命中',
              score: 1.5,
              paragraph_id: 'rvp-abc1234',
              paragraph_index: 2,
            },
          ],
        }),
        { status: 200 },
      ),
    );
  }) as typeof fetch;

  try {
    const response = await fetchInsightTreeEvidence({ label: 'RAG', doc_ids: ['doc-1'] });
    assert.equal(response.evidence[0].doc_id, 'doc-1');
    assert.equal(response.evidence[0].paragraph_id, 'rvp-abc1234');
    assert.equal(response.evidence[0].paragraph_index, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(observedUrl, '/api/v1/insight-tree/evidence');
  assert.deepEqual(JSON.parse(observedBody), { label: 'RAG', doc_ids: ['doc-1'] });
});
