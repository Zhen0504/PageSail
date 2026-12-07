import assert from 'node:assert/strict';
import test from 'node:test';

import {
  expandReaderRenderLimitByBatch,
  expandReaderRenderLimitForIndex,
  getInitialReaderRenderLimit,
  isReaderRenderComplete,
  shouldUseProgressiveReaderRender,
} from './readerProgressiveRender';

test('uses progressive render only for long documents', () => {
  assert.equal(shouldUseProgressiveReaderRender(180), false);
  assert.equal(shouldUseProgressiveReaderRender(181), true);
});

test('initial render limit keeps short documents whole and long documents bounded', () => {
  assert.equal(getInitialReaderRenderLimit(24), 24);
  assert.equal(getInitialReaderRenderLimit(300), 120);
  assert.equal(getInitialReaderRenderLimit(300, 80), 80);
});

test('batch expansion never exceeds total block count', () => {
  assert.equal(expandReaderRenderLimitByBatch(120, 300), 200);
  assert.equal(expandReaderRenderLimitByBatch(260, 300), 300);
});

test('target expansion includes the requested index plus overscan', () => {
  assert.equal(expandReaderRenderLimitForIndex(120, 500, 360, 20), 381);
  assert.equal(expandReaderRenderLimitForIndex(420, 500, 100, 20), 420);
  assert.equal(expandReaderRenderLimitForIndex(120, 500, 999, 20), 500);
});

test('detects whether all reader blocks are rendered', () => {
  assert.equal(isReaderRenderComplete(120, 300), false);
  assert.equal(isReaderRenderComplete(300, 300), true);
  assert.equal(isReaderRenderComplete(350, 300), true);
});
