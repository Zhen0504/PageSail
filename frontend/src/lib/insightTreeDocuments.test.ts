import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveInsightNodeDocuments } from './insightTreeDocuments';
import type { DocumentItem } from '../types/document';

const makeDoc = (overrides: Partial<DocumentItem> & Pick<DocumentItem, 'id'>): DocumentItem => ({
  id: overrides.id,
  device_uuid: overrides.device_uuid ?? 'device-1',
  title: overrides.title ?? `文档 ${overrides.id}`,
  raw_content: overrides.raw_content ?? '正文',
  raw_content_length: overrides.raw_content_length,
  content_preview: overrides.content_preview,
  content_is_preview: overrides.content_is_preview,
  source_url: overrides.source_url,
  created_at: overrides.created_at ?? '2026-01-01T00:00:00Z',
  updated_at: overrides.updated_at,
  document_type: overrides.document_type,
  parse_status: overrides.parse_status,
  quality_status: overrides.quality_status,
  quality_reason_code: overrides.quality_reason_code,
  rag_status: overrides.rag_status,
  source_file_name: overrides.source_file_name,
  image_assets: overrides.image_assets,
});

test('resolveInsightNodeDocuments upgrades preview docs before building evidence', async () => {
  const previewDoc = makeDoc({
    id: 'doc-preview',
    raw_content: '预览片段',
    content_is_preview: true,
  });
  const fullDoc = makeDoc({
    id: 'doc-preview',
    raw_content: '完整正文包含更靠后的跨文章证据',
    content_is_preview: false,
  });
  const ensured: string[] = [];

  const docs = await resolveInsightNodeDocuments({
    docIds: ['doc-preview'],
    documentsById: { 'doc-preview': previewDoc },
    ensureDocumentDetail: async (document) => {
      ensured.push(typeof document === 'string' ? document : document?.id || '');
      return fullDoc;
    },
  });

  assert.deepEqual(ensured, ['doc-preview']);
  assert.equal(docs.length, 1);
  assert.equal(docs[0]?.raw_content, fullDoc.raw_content);
  assert.equal(docs[0]?.content_is_preview, false);
});

test('resolveInsightNodeDocuments skips detail fetch for full docs and preserves order', async () => {
  const first = makeDoc({ id: 'doc-1', raw_content: '完整正文一', content_is_preview: false });
  const second = makeDoc({ id: 'doc-2', raw_content: '完整正文二' });
  let ensureCalls = 0;

  const docs = await resolveInsightNodeDocuments({
    docIds: ['doc-2', 'doc-1'],
    documentsById: { 'doc-1': first, 'doc-2': second },
    ensureDocumentDetail: async () => {
      ensureCalls += 1;
      return null;
    },
  });

  assert.equal(ensureCalls, 0);
  assert.deepEqual(docs.map((doc) => doc.id), ['doc-2', 'doc-1']);
});

test('resolveInsightNodeDocuments falls back to previews when detail is unavailable', async () => {
  const previewDoc = makeDoc({
    id: 'doc-preview',
    raw_content: '只能离线展示的预览片段',
    content_is_preview: true,
  });

  const docs = await resolveInsightNodeDocuments({
    docIds: ['missing-doc', 'doc-preview'],
    documentsById: { 'doc-preview': previewDoc },
    ensureDocumentDetail: async () => null,
  });

  assert.equal(docs.length, 1);
  assert.equal(docs[0]?.id, 'doc-preview');
  assert.equal(docs[0]?.raw_content, previewDoc.raw_content);
  assert.equal(docs[0]?.content_is_preview, true);
});
