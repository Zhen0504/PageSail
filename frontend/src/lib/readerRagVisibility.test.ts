import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildReaderRagVisibilityStatus,
  type ReaderRagVisibilityInput,
} from './readerRagVisibility';

const baseInput = (overrides: Partial<ReaderRagVisibilityInput> = {}): ReaderRagVisibilityInput => ({
  stage: 'local-ready',
  activeParagraphId: 'p1',
  localVectorChunks: 12,
  localHits: 0,
  cloudHits: null,
  displayedHits: 0,
  hitSource: null,
  loading: false,
  error: null,
  cloudStatus: 'skipped',
  highlightPhrase: null,
  noHighlightReason: null,
  preserveReason: null,
  ...overrides,
});

test('buildReaderRagVisibilityStatus hides idle state', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    stage: 'idle',
    activeParagraphId: null,
  }));

  assert.equal(status, null);
});

test('buildReaderRagVisibilityStatus explains visible local highlight', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    localHits: 1,
    displayedHits: 1,
    hitSource: 'bm25_local',
    highlightPhrase: '本地优先',
    cloudStatus: 'pending',
  }));

  assert.equal(status?.title, '本地联想');
  assert.equal(status?.badge, 'bm25');
  assert.equal(status?.tone, 'hit');
  assert.match(status?.detail || '', /云端仍在增强中/);
});

test('buildReaderRagVisibilityStatus explains visible on-device vector highlight', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    localHits: 2,
    displayedHits: 2,
    hitSource: 'on_device_vector',
    highlightPhrase: '语义召回',
    cloudStatus: 'pending',
  }));

  assert.equal(status?.title, '端侧语义联想');
  assert.equal(status?.badge, 'device');
  assert.equal(status?.tone, 'hit');
  assert.match(status?.detail || '', /云端仍在增强中/);
});

test('buildReaderRagVisibilityStatus explains hits without wavy underline', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    stage: 'cloud-done',
    cloudHits: 2,
    displayedHits: 2,
    hitSource: 'cloud',
    noHighlightReason: '命中内容与当前段落没有形成可高亮的连续短语',
    cloudStatus: 'responded',
  }));

  assert.equal(status?.title, '云端增强已命中');
  assert.equal(status?.badge, 'cloud');
  assert.equal(status?.tone, 'muted');
  assert.match(status?.detail || '', /没有形成可高亮/);
});

test('buildReaderRagVisibilityStatus prioritizes local preservation reason', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    stage: 'cloud-done',
    localHits: 1,
    cloudHits: 1,
    displayedHits: 1,
    hitSource: 'on_device_vector',
    highlightPhrase: '本地结果',
    cloudStatus: 'responded',
    preserveReason: '云端命中无法形成可高亮短语，已保留本地可见结果',
  }));

  assert.equal(status?.title, '保留端侧语义联想');
  assert.equal(status?.badge, 'device');
  assert.equal(status?.tone, 'warning');
  assert.match(status?.detail || '', /已保留本地/);
});

test('buildReaderRagVisibilityStatus keeps legacy local source compatible', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    localHits: 1,
    displayedHits: 1,
    hitSource: 'local',
    highlightPhrase: '旧来源',
    cloudStatus: 'skipped',
  }));

  assert.equal(status?.title, '本地联想');
  assert.equal(status?.badge, 'bm25');
  assert.equal(status?.tone, 'hit');
});

test('buildReaderRagVisibilityStatus prompts when local vectors are empty', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    localVectorChunks: 0,
    cloudStatus: 'skipped',
  }));

  assert.equal(status?.title, '暂无本地向量');
  assert.equal(status?.badge, 'local');
  assert.equal(status?.tone, 'warning');
  assert.match(status?.detail || '', /同步本地向量/);
});

test('buildReaderRagVisibilityStatus shows cloud wait after local miss', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    stage: 'local-ready',
    loading: true,
    cloudStatus: 'pending',
  }));

  assert.equal(status?.title, '正在检索 RAG 联想');
  assert.equal(status?.badge, 'cloud');
  assert.equal(status?.tone, 'loading');
  assert.match(status?.detail || '', /等待云端增强/);
});

test('buildReaderRagVisibilityStatus surfaces blocking error when nothing is displayed', () => {
  const status = buildReaderRagVisibilityStatus(baseInput({
    stage: 'cloud-done',
    cloudStatus: 'error',
    error: 'RAG请求失败',
  }));

  assert.equal(status?.title, 'RAG 暂不可用');
  assert.equal(status?.badge, 'error');
  assert.equal(status?.tone, 'error');
  assert.equal(status?.detail, 'RAG请求失败');
});
