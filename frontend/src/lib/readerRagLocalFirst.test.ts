import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyCloudRagError,
  applyCloudRagResponse,
  applyCloudRagTimeout,
  startLocalFirstRag,
} from './readerRagLocalFirst';
import type { RagHitSourceValue, RagInlineHit, RagInlineResponse } from '../types/rag';

const hit = (chunkId: string, score = 1, source?: RagHitSourceValue): RagInlineHit => ({
  doc_id: `doc-${chunkId}`,
  chunk_id: chunkId,
  content: `content ${chunkId}`,
  score,
  rag_hit_source: source,
});

const response = (hits: RagInlineHit[]): RagInlineResponse => ({
  hits,
  trace: {
    embedding_provider: 'qwen',
    embedding_model: 'text-embedding-v4',
    collection_name: 'demo',
    requested_top_k: 3,
    candidate_count: hits.length,
    returned_count: hits.length,
    rerank_enabled: true,
    rerank_applied: true,
    rerank_model: 'qwen3-rerank',
    degraded_note: hits.length === 0 ? 'no_candidate_above_min_score(0.20)' : null,
    latency_ms: 680,
  },
});

test('startLocalFirstRag shows local hits immediately while cloud enhancement continues', () => {
  const state = startLocalFirstRag([hit('local')], true);

  assert.equal(state.source, 'bm25_local');
  assert.equal(state.loading, false);
  assert.equal(state.shouldRequestCloud, true);
  assert.equal(state.hits[0]?.chunk_id, 'local');
  assert.equal(state.trace, null);
});

test('startLocalFirstRag keeps local hits offline without cloud request', () => {
  const state = startLocalFirstRag([hit('local')], false);

  assert.equal(state.source, 'bm25_local');
  assert.equal(state.loading, false);
  assert.equal(state.shouldRequestCloud, false);
  assert.equal(state.hits[0]?.chunk_id, 'local');
});

test('startLocalFirstRag marks visible source as on-device vector when local hits include vector rank', () => {
  const state = startLocalFirstRag([
    hit('lexical', 1, 'bm25_local'),
    hit('semantic', 0.9, 'on_device_vector'),
  ], true);

  assert.equal(state.source, 'on_device_vector');
  assert.equal(state.loading, false);
  assert.equal(state.shouldRequestCloud, true);
});

test('applyCloudRagResponse merges cloud hits after visible local hits', () => {
  const localState = startLocalFirstRag([hit('local')], true);
  const next = applyCloudRagResponse(localState, response([hit('cloud', 2)]));

  assert.equal(next.source, 'bm25_local');
  assert.equal(next.loading, false);
  assert.equal(next.shouldRequestCloud, false);
  assert.deepEqual(next.hits.map((item) => item.chunk_id), ['local', 'cloud']);
  assert.equal(next.hits[1]?.rag_hit_source, 'cloud');
  assert.equal(next.trace?.returned_count, 1);
});

test('applyCloudRagResponse preserves visible local hits first when cloud is not renderable', () => {
  const localState = startLocalFirstRag([hit('local')], true);
  const next = applyCloudRagResponse(localState, response([hit('cloud', 2)]), {
    preserveCurrentHits: true,
  });

  assert.equal(next.source, 'bm25_local');
  assert.equal(next.loading, false);
  assert.equal(next.shouldRequestCloud, false);
  assert.equal(next.hits[0]?.chunk_id, 'local');
  assert.equal(next.hits[1]?.chunk_id, 'cloud');
  assert.equal(next.trace?.returned_count, 1);
});

test('applyCloudRagResponse keeps on-device vector source when merged with cloud hits', () => {
  const localState = startLocalFirstRag([hit('semantic', 1, 'on_device_vector')], true);
  const next = applyCloudRagResponse(localState, response([hit('cloud', 2)]));

  assert.equal(next.source, 'on_device_vector');
  assert.deepEqual(next.hits.map((item) => item.chunk_id), ['semantic', 'cloud']);
  assert.equal(next.hits[0]?.rag_hit_source, 'on_device_vector');
  assert.equal(next.hits[1]?.rag_hit_source, 'cloud');
});

test('applyCloudRagResponse deduplicates by chunk id and keeps the local entry', () => {
  const localState = startLocalFirstRag([hit('shared', 1, 'on_device_vector')], true);
  const next = applyCloudRagResponse(localState, response([hit('shared', 2, 'cloud')]));

  assert.equal(next.source, 'on_device_vector');
  assert.equal(next.hits.length, 1);
  assert.equal(next.hits[0]?.chunk_id, 'shared');
  assert.equal(next.hits[0]?.score, 1);
  assert.equal(next.hits[0]?.rag_hit_source, 'on_device_vector');
});

test('applyCloudRagResponse caps merged visible hits to five by default', () => {
  const localState = startLocalFirstRag([
    hit('local-1', 1, 'bm25_local'),
    hit('local-2', 0.9, 'bm25_local'),
    hit('local-3', 0.8, 'bm25_local'),
  ], true);
  const next = applyCloudRagResponse(localState, response([
    hit('cloud-1', 2),
    hit('cloud-2', 1.9),
    hit('cloud-3', 1.8),
  ]));

  assert.deepEqual(next.hits.map((item) => item.chunk_id), [
    'local-1',
    'local-2',
    'local-3',
    'cloud-1',
    'cloud-2',
  ]);
});

test('applyCloudRagResponse still uses cloud hits when local is empty', () => {
  const emptyState = startLocalFirstRag([], true);
  const next = applyCloudRagResponse(emptyState, response([hit('cloud', 2)]), {
    preserveCurrentHits: true,
  });

  assert.equal(next.source, 'cloud');
  assert.equal(next.loading, false);
  assert.equal(next.shouldRequestCloud, false);
  assert.equal(next.hits[0]?.chunk_id, 'cloud');
});

test('applyCloudRagResponse preserves degraded note in cloud trace', () => {
  const emptyState = startLocalFirstRag([], true);
  const next = applyCloudRagResponse(emptyState, response([]));

  assert.equal(next.trace?.degraded_note, 'no_candidate_above_min_score(0.20)');
  assert.equal(next.hits.length, 0);
});

test('applyCloudRagResponse keeps local hits and cloud degraded trace when cloud returns empty', () => {
  const localState = startLocalFirstRag([hit('local')], true);
  const next = applyCloudRagResponse(localState, response([]));

  assert.deepEqual(next.hits.map((item) => item.chunk_id), ['local']);
  assert.equal(next.source, 'bm25_local');
  assert.equal(next.trace?.degraded_note, 'no_candidate_above_min_score(0.20)');
});

test('applyCloudRagError keeps local hits instead of surfacing a blocking error', () => {
  const localState = startLocalFirstRag([hit('local')], true);
  const next = applyCloudRagError(localState, 'RAG请求失败');

  assert.equal(next.source, 'bm25_local');
  assert.equal(next.loading, false);
  assert.equal(next.error, null);
  assert.equal(next.hits[0]?.chunk_id, 'local');
});

test('applyCloudRagError preserves local hits when device is online but cloud is unavailable', () => {
  const localState = startLocalFirstRag([hit('local')], true);
  const next = applyCloudRagError(localState, 'HTTP 503');

  assert.equal(localState.shouldRequestCloud, true);
  assert.equal(next.source, 'bm25_local');
  assert.equal(next.loading, false);
  assert.equal(next.error, null);
  assert.equal(next.shouldRequestCloud, false);
  assert.equal(next.hits[0]?.chunk_id, 'local');
});

test('startLocalFirstRag preserves cloud loading when local has no hits', () => {
  const state = startLocalFirstRag([], true);

  assert.equal(state.source, null);
  assert.equal(state.loading, true);
  assert.equal(state.shouldRequestCloud, true);
  assert.deepEqual(state.hits, []);
});

test('startLocalFirstRag stays idle offline when local has no hits', () => {
  const state = startLocalFirstRag([], false);

  assert.equal(state.source, null);
  assert.equal(state.loading, false);
  assert.equal(state.shouldRequestCloud, false);
  assert.deepEqual(state.hits, []);
});

test('applyCloudRagError returns an error when both local and cloud are unavailable', () => {
  const state = startLocalFirstRag([], true);
  const next = applyCloudRagError(state, 'RAG请求失败');

  assert.equal(next.source, null);
  assert.equal(next.loading, false);
  assert.equal(next.error, 'RAG请求失败');
  assert.deepEqual(next.hits, []);
});

test('applyCloudRagTimeout keeps local hits while the slow cloud request continues', () => {
  const localState = startLocalFirstRag([hit('local')], true);
  const next = applyCloudRagTimeout(localState, 'hard');

  assert.equal(next.source, 'bm25_local');
  assert.equal(next.loading, false);
  assert.equal(next.error, null);
  assert.equal(next.hits[0]?.chunk_id, 'local');
  assert.equal(next.shouldRequestCloud, true);
});

test('applyCloudRagTimeout keeps waiting when local has no hits', () => {
  const state = startLocalFirstRag([], true);
  const next = applyCloudRagTimeout(state, 'hard');

  assert.equal(next.source, null);
  assert.equal(next.loading, true);
  assert.equal(next.error, null);
  assert.equal(next.shouldRequestCloud, true);
  assert.deepEqual(next.hits, []);
});

test('applyCloudRagTimeout soft timeout keeps cloud loading when no local hits exist', () => {
  const state = startLocalFirstRag([], true);
  const next = applyCloudRagTimeout(state, 'soft');

  assert.equal(next.loading, true);
  assert.equal(next.shouldRequestCloud, true);
  assert.deepEqual(next.hits, []);
});
