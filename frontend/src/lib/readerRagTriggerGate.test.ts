import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createReaderRagTriggerState,
  isCurrentReaderRagRequest,
  resetReaderRagTrigger,
  scheduleReaderRagTrigger,
  setPendingReaderRagTimer,
  startReaderRagRequest,
} from './readerRagTriggerGate';

test('scheduleReaderRagTrigger keeps only the latest pending paragraph during rapid scroll', () => {
  let state = createReaderRagTriggerState();

  const first = scheduleReaderRagTrigger(state, 'p1');
  assert.equal(first.shouldSchedule, true);
  assert.equal(first.timerToClear, null);
  state = setPendingReaderRagTimer(first.state, 101);

  const second = scheduleReaderRagTrigger(state, 'p2');
  assert.equal(second.shouldSchedule, true);
  assert.equal(second.timerToClear, 101);
  state = setPendingReaderRagTimer(second.state, 102);

  const third = scheduleReaderRagTrigger(state, 'p3');
  assert.equal(third.shouldSchedule, true);
  assert.equal(third.timerToClear, 102);
  state = setPendingReaderRagTimer(third.state, 103);

  assert.equal(state.activeParagraphId, 'p3');
  assert.equal(state.pendingTimerId, 103);
});

test('scheduleReaderRagTrigger ignores repeated active paragraph', () => {
  let state = createReaderRagTriggerState();
  const first = scheduleReaderRagTrigger(state, 'p1');
  state = setPendingReaderRagTimer(first.state, 101);

  const repeated = scheduleReaderRagTrigger(state, 'p1');

  assert.equal(repeated.shouldSchedule, false);
  assert.equal(repeated.timerToClear, null);
  assert.equal(repeated.state, state);
});

test('scheduleReaderRagTrigger invalidates an in-flight request as soon as paragraph changes', () => {
  let state = createReaderRagTriggerState();
  const first = scheduleReaderRagTrigger(state, 'p1');
  state = first.state;
  const started = startReaderRagRequest(state);
  state = started.state;
  assert.equal(isCurrentReaderRagRequest(state, started.requestSeq), true);

  const second = scheduleReaderRagTrigger(state, 'p2');
  state = second.state;

  assert.equal(isCurrentReaderRagRequest(state, started.requestSeq), false);
});

test('resetReaderRagTrigger clears pending timer and invalidates request sequence', () => {
  let state = createReaderRagTriggerState();
  const scheduled = scheduleReaderRagTrigger(state, 'p1');
  state = setPendingReaderRagTimer(scheduled.state, 101);
  const reset = resetReaderRagTrigger(state);

  assert.equal(reset.timerToClear, 101);
  assert.equal(reset.state.activeParagraphId, null);
  assert.equal(reset.state.pendingTimerId, null);
  assert.equal(reset.state.requestSeq, state.requestSeq + 1);
});
