import assert from 'node:assert/strict';
import test from 'node:test';

import { buildImageEvidence } from './image-evidence';
import type { DocumentItem } from '../types/document';

const doc: DocumentItem = {
  id: 'doc-1',
  device_uuid: 'device-1',
  title: '含图文档',
  raw_content: '正文',
  created_at: null,
  image_assets: [
    {
      image_url: 'https://oss.example.com/a.jpg',
      page_index: 0,
      caption: '图一：系统结构',
    },
    {
      image_url: 'https://oss.example.com/b.jpg',
      page_index: 2,
      caption: '图二：流程细节',
    },
  ],
};

test('buildImageEvidence returns compact image references', () => {
  const evidence = buildImageEvidence(doc, 2);
  assert.equal(evidence.totalCount, 2);
  assert.equal(evidence.items[0].label, '第 1 页 · 图一：系统结构');
  assert.equal(evidence.items[1].url, 'https://oss.example.com/b.jpg');
});
