import assert from 'node:assert/strict';
import test from 'node:test';

import type { DocumentItem } from '../types/document';
import {
  getDocumentReadBlockReason,
  getDocumentStatusLabel,
  isDocumentReadyToRead,
} from './documentReadiness';

const document = (overrides: Partial<DocumentItem> = {}): DocumentItem => ({
  id: 'doc-1',
  device_uuid: 'device-1',
  title: '测试文档',
  raw_content: '正文',
  created_at: null,
  ...overrides,
});

test('pending or processing documents are not readable and expose a processing label', () => {
  for (const parse_status of ['pending', 'processing']) {
    const item = document({ parse_status, raw_content: '' });

    assert.equal(isDocumentReadyToRead(item), false);
    assert.equal(getDocumentStatusLabel(item), parse_status === 'pending' ? '待解析' : '解析中');
    assert.match(getDocumentReadBlockReason(item) || '', /解析/);
  }
});

test('real documents with empty body are not rendered as demo fallback content', () => {
  const item = document({ parse_status: 'ready', raw_content: '   ' });

  assert.equal(isDocumentReadyToRead(item), false);
  assert.equal(getDocumentReadBlockReason(item), '正文暂未同步完成，请稍后刷新后再打开。');
});

test('empty preview rows are allowed through so detail fetch can load the body', () => {
  const item = document({ parse_status: 'ready', raw_content: '', content_is_preview: true });

  assert.equal(isDocumentReadyToRead(item), true);
  assert.equal(getDocumentReadBlockReason(item), null);
});

test('ready voice notes with an audio url stay readable even without transcript', () => {
  const item = document({
    document_type: 'voice_note',
    parse_status: 'ready',
    raw_content: '【语音速记】\n录制时长：8 秒\n原始语音：https://cdn.example.test/a.webm',
  });

  assert.equal(isDocumentReadyToRead(item), true);
  assert.equal(getDocumentReadBlockReason(item), null);
});
