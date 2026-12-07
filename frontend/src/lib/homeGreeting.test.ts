import assert from 'node:assert/strict';
import test from 'node:test';

import { getHomeGreeting, pickHomeGreetingQuote } from './homeGreeting';

const atHour = (hour: number): Date => new Date(2026, 5, 30, hour, 0, 0);

test('getHomeGreeting resolves the visible greeting by local hour', () => {
  assert.equal(getHomeGreeting(atHour(5)), '早上好');
  assert.equal(getHomeGreeting(atHour(11)), '中午好');
  assert.equal(getHomeGreeting(atHour(14)), '下午好');
  assert.equal(getHomeGreeting(atHour(18)), '晚上好');
  assert.equal(getHomeGreeting(atHour(23)), '夜深了');
  assert.equal(getHomeGreeting(atHour(4)), '夜深了');
});

test('pickHomeGreetingQuote returns a stable quote for the same random value', () => {
  assert.equal(pickHomeGreetingQuote(() => 0), '把复杂的想法慢慢读清楚。');
  assert.equal(pickHomeGreetingQuote(() => 0.99), '先读一点，答案会靠近一点。');
});
