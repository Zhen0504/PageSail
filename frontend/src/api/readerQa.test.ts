import assert from 'node:assert/strict';
import test from 'node:test';

import { askReaderQaStream } from './readerQa';
import type { ReaderQaRequest } from '../types/readerQa';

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
  storage.setItem('readverse_device_secret', 'b'.repeat(32));
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: storage,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    },
  });
};

const createPayload = (): ReaderQaRequest => ({
  question: '为什么 Insight 要盖住 QA 浮层？',
  current_doc_id: 'f6cb91fe-a1a5-4173-a8e8-7a0256841980',
  current_paragraph_id: 'rvp-06jt455',
  current_paragraph_text: 'AI Insight 打开时应避免与 Reader QA 浮层互相遮挡。',
  neighbor_paragraphs: [],
  rag_hits: [],
  answer_length: 'standard',
  evidence_density: 'standard',
  action_mode: 'freeform',
});

test('askReaderQaStream sends device UUID and device secret headers', async () => {
  installWindowShim();
  let observedHeaders: Headers | null = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((_url, init) => {
    observedHeaders = init?.headers instanceof Headers ? init.headers : new Headers(init?.headers);
    return Promise.resolve(
      new Response(
        [
          'event: meta',
          'data: {"sources":[],"used_rag":false,"degraded_note":null}',
          '',
          'event: done',
          'data: {"answer":"ok"}',
          '',
        ].join('\n'),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
  }) as typeof fetch;

  try {
    const result = await askReaderQaStream(createPayload());
    assert.equal(result.answer, 'ok');
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(observedHeaders?.get('X-Device-UUID'), 'c3652aba-708e-5c0d-842e-4fa3f81aaea8');
  assert.equal(observedHeaders?.get('X-Device-Secret'), 'b'.repeat(32));
});
