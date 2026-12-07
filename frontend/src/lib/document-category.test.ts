import assert from 'node:assert/strict';
import test from 'node:test';

import type { DocumentItem } from '../types/document';
import {
  filterDocumentsByActiveCategory,
  resolveDocumentCategory,
} from './document-category';

const mockDocuments: DocumentItem[] = [
  {
    id: 'doc-text',
    device_uuid: 'device-1',
    title: '文本文档',
    raw_content: '纯文本内容',
    created_at: null,
    document_type: 'text',
  },
  {
    id: 'doc-link',
    device_uuid: 'device-1',
    title: '链接文档',
    raw_content: '链接正文',
    created_at: null,
    document_type: 'link',
    source_url: 'https://example.com/article',
  },
  {
    id: 'doc-file',
    device_uuid: 'device-1',
    title: '文件文档',
    raw_content: '文件正文',
    created_at: null,
    document_type: 'pdf',
  },
];

test('resolveDocumentCategory maps text link and file documents correctly', () => {
  assert.equal(resolveDocumentCategory(mockDocuments[0]), '文本类');
  assert.equal(resolveDocumentCategory(mockDocuments[1]), '链接类');
  assert.equal(resolveDocumentCategory(mockDocuments[2]), '文件类');
});

test('filterDocumentsByActiveCategory keeps only matching category members', () => {
  assert.equal(filterDocumentsByActiveCategory(mockDocuments, '全部').length, 3);
  assert.deepEqual(
    filterDocumentsByActiveCategory(mockDocuments, '文本类').map((item) => item.id),
    ['doc-text'],
  );
  assert.deepEqual(
    filterDocumentsByActiveCategory(mockDocuments, '链接类').map((item) => item.id),
    ['doc-link'],
  );
  assert.deepEqual(
    filterDocumentsByActiveCategory(mockDocuments, '文件类').map((item) => item.id),
    ['doc-file'],
  );
});
