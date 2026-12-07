import assert from 'node:assert/strict';
import test from 'node:test';

import { extractLocalRagTerms, normalizeLocalRagText } from './localRagTokenizer';

test('normalizeLocalRagText lowercases latin text and folds punctuation to spaces', () => {
  assert.equal(normalizeLocalRagText('  RAG，Trace！Qwen-Embedding  '), 'rag trace qwen embedding');
});

test('extractLocalRagTerms keeps mixed Chinese and latin terms', () => {
  const terms = extractLocalRagTerms('移动端 RAG trace 延迟控制 text-embedding-v4');

  assert.ok(terms.includes('移动端'));
  assert.ok(terms.includes('移动'));
  assert.ok(terms.includes('动端'));
  assert.ok(terms.includes('rag'));
  assert.ok(terms.includes('trace'));
  assert.ok(terms.includes('text'));
  assert.ok(terms.includes('embedding'));
  assert.ok(terms.includes('v4'));
});

test('extractLocalRagTerms removes duplicate terms while preserving order', () => {
  const terms = extractLocalRagTerms('RAG rag 移动端 移动端');

  assert.deepEqual(terms.filter((term) => term === 'rag'), ['rag']);
  assert.deepEqual(terms.filter((term) => term === '移动端'), ['移动端']);
});

test('extractLocalRagTerms drops one-character noise and empty queries', () => {
  assert.deepEqual(extractLocalRagTerms('a 中 ?'), []);
  assert.deepEqual(extractLocalRagTerms('   ，！？  '), []);
});
