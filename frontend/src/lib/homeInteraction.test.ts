import assert from 'node:assert/strict';
import test from 'node:test';

import { nextHomeArticleLimit, shouldOpenHomeDrawerFromSwipe, shouldShowHomeScrollTop } from './homeInteraction';

test('only a deliberate horizontal swipe from the left edge opens Home drawer', () => {
  assert.equal(shouldOpenHomeDrawerFromSwipe({ startX: 10, startY: 100, endX: 80, endY: 110 }), true);
  assert.equal(shouldOpenHomeDrawerFromSwipe({ startX: 30, startY: 100, endX: 120, endY: 100 }), false);
  assert.equal(shouldOpenHomeDrawerFromSwipe({ startX: 10, startY: 100, endX: 45, endY: 100 }), false);
  assert.equal(shouldOpenHomeDrawerFromSwipe({ startX: 10, startY: 100, endX: 80, endY: 170 }), false);
});

test('Home pagination advances by one page without exceeding total', () => {
  assert.equal(nextHomeArticleLimit(24, 100), 48);
  assert.equal(nextHomeArticleLimit(96, 100), 100);
});

test('Home scroll-to-top button appears after a short viewport-relative scroll', () => {
  assert.equal(shouldShowHomeScrollTop(250, 800), false);
  assert.equal(shouldShowHomeScrollTop(281, 800), true);
  assert.equal(shouldShowHomeScrollTop(321, 1200), true);
});
