import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveReaderImageAspectRatio,
  resolveReaderImageSource,
} from './readerImageSource';
import type { ImageAssetItem } from '../types/document';

const assets: ImageAssetItem[] = [
  {
    relative_path: 'images/page 1.png',
    image_url: 'https://oss.example.com/readverse/page-1.png',
    caption: '第一页插图',
    bbox: [0, 0, 600, 300],
  },
];

test('resolveReaderImageSource maps MinerU relative image paths to uploaded OSS URLs', () => {
  assert.deepEqual(
    resolveReaderImageSource('./images/page%201.png', assets),
    {
      src: 'https://oss.example.com/readverse/page-1.png',
      asset: assets[0],
    },
  );
  assert.equal(
    resolveReaderImageSource('<images/page 1.png>', assets).src,
    'https://oss.example.com/readverse/page-1.png',
  );
});

test('resolveReaderImageSource resolves web relative images against document source URL', () => {
  assert.equal(
    resolveReaderImageSource('../media/chart.png', [], 'https://example.com/articles/one/index.html').src,
    'https://example.com/articles/media/chart.png',
  );
});

test('resolveReaderImageSource rejects unsafe and unresolved relative image URLs', () => {
  assert.equal(resolveReaderImageSource('javascript:alert(1)', assets).src, null);
  assert.equal(resolveReaderImageSource('images/missing.png', assets).src, null);
});

test('resolveReaderImageAspectRatio uses explicit dimensions and bbox fallback', () => {
  assert.equal(resolveReaderImageAspectRatio(800, 400), 2);
  assert.equal(resolveReaderImageAspectRatio(undefined, undefined, [10, 20, 610, 320]), 2);
  assert.equal(resolveReaderImageAspectRatio(undefined, undefined, null), 4 / 3);
});
