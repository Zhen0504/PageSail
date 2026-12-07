import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildLocalReaderQaPrompt,
  buildLocalReaderQaSources,
} from './localReaderQa';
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

const payload: ReaderQaRequest = {
  question: '断网时为什么还能回答？',
  current_doc_id: '11111111-1111-4111-8111-111111111111',
  current_paragraph_id: 'p2',
  current_paragraph_text: '端侧模型可以在设备本地处理已缓存的阅读资料。',
  neighbor_paragraphs: ['本地检索会先找到相关段落。'],
  rag_hits: [
    {
      doc_id: '22222222-2222-4222-8222-222222222222',
      chunk_id: 'chunk-1',
      content: '端侧RAG在断网时保留本地命中，再由本地模型生成简短回答。',
      score: 0.9,
      rag_hit_source: 'on_device_vector',
      section_title: '离线问答',
    },
  ],
  answer_length: 'brief',
  evidence_density: 'standard',
  action_mode: 'explain',
};

test('buildLocalReaderQaPrompt grounds the local model and keeps the BlueLM chat template', () => {
  const prompt = buildLocalReaderQaPrompt(payload);

  assert.match(prompt, /^\[\|Human\|\]:/)
  assert.match(prompt, /只能依据“阅读资料”回答/)
  assert.match(prompt, /\[当前段\]/)
  assert.match(prompt, /\[资料1\]/)
  assert.match(prompt, /用户问题：断网时为什么还能回答？/)
  assert.match(prompt, /\[\|AI\|\]:$/)
});

test('buildLocalReaderQaSources preserves current and on-device RAG sources', () => {
  const storage = new MemoryStorage();
  storage.setItem(
    'readverse.offline.documents.v1',
    JSON.stringify({
      version: 1,
      updatedAt: new Date(0).toISOString(),
      documents: [
        {
          id: payload.current_doc_id,
          device_uuid: 'device',
          title: '当前文章',
          raw_content: payload.current_paragraph_text,
          created_at: null,
        },
        {
          id: payload.rag_hits[0].doc_id,
          device_uuid: 'device',
          title: '关联文章',
          raw_content: payload.rag_hits[0].content,
          created_at: null,
        },
      ],
    }),
  );
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: storage },
  });

  const sources = buildLocalReaderQaSources(payload);

  assert.equal(sources.length, 2);
  assert.equal(sources[0].title, '当前文章');
  assert.equal(sources[1].title, '关联文章');
  assert.equal(sources[1].rag_hit_source, 'on_device_vector');
});
