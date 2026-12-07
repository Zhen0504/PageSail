import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assertLocalEmbeddingCacheAvailable,
  buildLocalEmbeddingModelFileUrl,
  deleteLocalEmbeddingRuntimeCache,
  MODELSCOPE_LOCAL_EMBEDDING_REMOTE_HOST,
  MODELSCOPE_LOCAL_EMBEDDING_REMOTE_PATH_TEMPLATE,
  resolveLocalEmbeddingRemoteSource,
} from './localEmbeddingRuntime'

test('assertLocalEmbeddingCacheAvailable explains how to restore browser cache access', () => {
  const originalCaches = globalThis.caches
  Reflect.deleteProperty(globalThis, 'caches')

  try {
    assert.throws(
      () => assertLocalEmbeddingCacheAvailable(),
      /http:\/\/localhost:5173/,
    )
  } finally {
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: originalCaches,
    })
  }
})

test('deleteLocalEmbeddingRuntimeCache removes the Transformers browser cache', async () => {
  const originalCaches = globalThis.caches
  let deletedCacheKey = ''

  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      delete: async (cacheKey: string) => {
        deletedCacheKey = cacheKey
        return true
      },
    },
  })

  try {
    assert.equal(await deleteLocalEmbeddingRuntimeCache(), true)
    assert.equal(deletedCacheKey, 'transformers-cache')
  } finally {
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: originalCaches,
    })
  }
})

test('resolveLocalEmbeddingRemoteSource requires host and path template together', () => {
  assert.equal(resolveLocalEmbeddingRemoteSource({}), null)

  assert.throws(
    () =>
      resolveLocalEmbeddingRemoteSource({
        VITE_LOCAL_EMBEDDING_REMOTE_HOST: MODELSCOPE_LOCAL_EMBEDDING_REMOTE_HOST,
      }),
    /必须同时配置/,
  )

  assert.throws(
    () =>
      resolveLocalEmbeddingRemoteSource({
        VITE_LOCAL_EMBEDDING_REMOTE_PATH_TEMPLATE: MODELSCOPE_LOCAL_EMBEDDING_REMOTE_PATH_TEMPLATE,
      }),
    /必须同时配置/,
  )
})

test('ModelScope source builds Transformers.js compatible model file URLs', () => {
  const source = resolveLocalEmbeddingRemoteSource({
    VITE_LOCAL_EMBEDDING_REMOTE_HOST: MODELSCOPE_LOCAL_EMBEDDING_REMOTE_HOST,
    VITE_LOCAL_EMBEDDING_REMOTE_PATH_TEMPLATE: MODELSCOPE_LOCAL_EMBEDDING_REMOTE_PATH_TEMPLATE,
  })

  assert.deepEqual(source, {
    remoteHost: 'https://modelscope.cn/models/',
    remotePathTemplate: '{model}/resolve/{revision}/',
  })
  assert.equal(
    buildLocalEmbeddingModelFileUrl(source!, 'config.json'),
    'https://modelscope.cn/models/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/main/config.json',
  )
  assert.equal(
    buildLocalEmbeddingModelFileUrl(source!, 'onnx/model_quantized.onnx'),
    'https://modelscope.cn/models/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/main/onnx/model_quantized.onnx',
  )
})
