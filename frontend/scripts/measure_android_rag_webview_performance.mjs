#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const item = process.argv[index];
  if (!item.startsWith('--')) {
    continue;
  }
  const key = item.slice(2);
  const next = process.argv[index + 1];
  if (!next || next.startsWith('--')) {
    args.set(key, 'true');
  } else {
    args.set(key, next);
    index += 1;
  }
}

const packageName = args.get('package') || 'com.readverse.app';
const deviceUuid = args.get('device-uuid') || 'android-rag-emulator';
const localPort = Number(args.get('port') || 9222);
const latencyBudgetMs = Number(args.get('latency-budget-ms') || 1200);
const localWaitTimeoutMs = Number(args.get('local-wait-timeout-ms') || latencyBudgetMs);
const outputPath = resolve(
  process.cwd(),
  args.get('output') || '../docs/qa/android-rag-webview-performance.md',
);
const jsonOutputPath = resolve(
  process.cwd(),
  args.get('json-output') || '../backend/reports/android_rag_webview_performance.json',
);
const includeSemantic = args.get('include-semantic') === 'true' || args.get('semantic') === 'true';
const semanticTimeoutMs = Number(args.get('semantic-timeout-ms') || 300000);
const modelMirrorPort = Number(args.get('model-mirror-port') || 9187);
const modelMirrorRoot = resolve(process.cwd(), args.get('model-cache-dir') || '.cache/transformers');
const modelMirrorHostForWebView = args.get('model-mirror-host') || `http://10.0.2.2:${modelMirrorPort}/`;

const runAdb = (adbArgs, options = {}) => {
  const target = options.target || selectedTarget;
  const fullArgs = target ? ['-s', target, ...adbArgs] : adbArgs;
  const result = execFileSync('adb', fullArgs, {
    encoding: 'utf8',
    stdio: options.stdio || ['ignore', 'pipe', 'pipe'],
  });
  // stdout 被设为 'ignore'（如启动 App 的 monkey 调用）时 execFileSync 返回 null，
  // 需兜底避免 null.trim() 崩溃（P1-8）。
  return (result ?? '').trim();
};

const runAdbNoTarget = (adbArgs) => {
  const result = execFileSync('adb', adbArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return (result ?? '').trim();
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => Number(performance.now().toFixed(1));

const contentTypeForPath = (filePath) => {
  const extension = extname(filePath).toLowerCase();
  if (extension === '.json') {
    return 'application/json; charset=utf-8';
  }
  if (extension === '.onnx') {
    return 'application/octet-stream';
  }
  if (extension === '.txt') {
    return 'text/plain; charset=utf-8';
  }
  return 'application/octet-stream';
};

const resolveModelMirrorPath = (requestUrl) => {
  const url = new URL(requestUrl, `http://127.0.0.1:${modelMirrorPort}`);
  const relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const filePath = resolve(modelMirrorRoot, relativePath);
  if (filePath !== modelMirrorRoot && !filePath.startsWith(`${modelMirrorRoot}${sep}`)) {
    return null;
  }
  return filePath;
};

const sendModelMirrorFile = async (request, response, filePath) => {
  let fileStat;
  try {
    fileStat = await stat(filePath);
  } catch {
    response.writeHead(404, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
      'Access-Control-Allow-Headers': 'Range,Content-Type',
    });
    response.end('not found');
    return;
  }

  if (!fileStat.isFile()) {
    response.writeHead(404, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
      'Access-Control-Allow-Headers': 'Range,Content-Type',
    });
    response.end('not found');
    return;
  }

  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
    'Access-Control-Allow-Headers': 'Range,Content-Type',
    'Access-Control-Expose-Headers': 'Content-Length,Content-Range,Accept-Ranges',
    'Accept-Ranges': 'bytes',
    'Content-Type': contentTypeForPath(filePath),
    'Content-Length': String(fileStat.size),
  };

  const range = request.headers.range;
  const matchedRange = typeof range === 'string' ? range.match(/^bytes=(\d+)-(\d*)$/) : null;
  if (matchedRange) {
    const start = Number(matchedRange[1]);
    const requestedEnd = matchedRange[2] ? Number(matchedRange[2]) : fileStat.size - 1;
    const end = Math.min(requestedEnd, fileStat.size - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= fileStat.size) {
      response.writeHead(416, {
        ...headers,
        'Content-Range': `bytes */${fileStat.size}`,
      });
      response.end();
      return;
    }
    response.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${fileStat.size}`,
      'Content-Length': String(end - start + 1),
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(response);
    return;
  }

  response.writeHead(200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(filePath).pipe(response);
};

const startModelMirror = async () => {
  if (!includeSemantic) {
    return null;
  }
  const expectedModelPath = resolve(
    modelMirrorRoot,
    'Xenova/paraphrase-multilingual-MiniLM-L12-v2/onnx/model_quantized.onnx',
  );
  if (!existsSync(expectedModelPath)) {
    throw new Error(
      `Semantic WebView acceptance needs the q8 model cache at ${expectedModelPath}. Run npm run eval:local-embedding-hybrid once to seed it, or pass --model-cache-dir.`,
    );
  }

  const server = createServer((request, response) => {
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
        'Access-Control-Allow-Headers': 'Range,Content-Type',
      });
      response.end();
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
        'Access-Control-Allow-Headers': 'Range,Content-Type',
      });
      response.end('method not allowed');
      return;
    }

    const filePath = resolveModelMirrorPath(request.url || '/');
    if (!filePath) {
      response.writeHead(403, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
        'Access-Control-Allow-Headers': 'Range,Content-Type',
      });
      response.end('forbidden');
      return;
    }
    void sendModelMirrorFile(request, response, filePath);
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(modelMirrorPort, '0.0.0.0', () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
  console.log(`[MODEL] Serving local embedding cache ${modelMirrorRoot} at ${modelMirrorHostForWebView}`);
  return server;
};

class CdpClient {
  constructor(webSocketUrl) {
    this.webSocketUrl = webSocketUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.socket = null;
  }

  async connect() {
    if (typeof WebSocket === 'undefined') {
      throw new Error('This script requires a Node.js runtime with global WebSocket support.');
    }

    this.socket = new WebSocket(this.webSocketUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onError = (event) => {
        cleanup();
        reject(new Error(`CDP WebSocket failed to open: ${event.message || 'unknown error'}`));
      };
      const cleanup = () => {
        this.socket.removeEventListener('open', onOpen);
        this.socket.removeEventListener('error', onError);
      };
      this.socket.addEventListener('open', onOpen);
      this.socket.addEventListener('error', onError);
    });

    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data.toString());
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) {
          return;
        }
        this.pending.delete(message.id);
        if (message.error) {
          pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        } else {
          pending.resolve(message.result || {});
        }
        return;
      }

      if (message.method) {
        const handlers = this.handlers.get(message.method) || [];
        for (const handler of handlers) {
          void handler(message.params || {});
        }
      }
    });
  }

  send(method, params = {}) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error(`CDP WebSocket is not open for ${method}`);
    }
    const id = this.nextId;
    this.nextId += 1;
    const payload = JSON.stringify({ id, method, params });
    this.socket.send(payload);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
    });
  }

  on(method, handler) {
    const handlers = this.handlers.get(method) || [];
    handlers.push(handler);
    this.handlers.set(method, handlers);
  }

  close() {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.close();
    }
  }
}

const evaluate = async (client, expression, options = {}) => {
  const response = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: Boolean(options.userGesture),
  });
  if (response.exceptionDetails) {
    throw new Error(
      response.exceptionDetails.text ||
        response.exceptionDetails.exception?.description ||
        'Runtime.evaluate failed',
    );
  }
  return response.result?.value;
};

const waitForExpression = async (client, expression, timeoutMs, intervalMs = 50) => {
  const startedAt = performance.now();
  while (performance.now() - startedAt < timeoutMs) {
    const value = await evaluate(client, expression).catch(() => false);
    if (value) {
      return value;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for expression: ${expression}`);
};

const parseFirstDevice = () => {
  const output = runAdbNoTarget(['devices']);
  const matched = output
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts.length >= 2 && parts[1] === 'device');
  return matched?.[0] || null;
};

let selectedTarget = args.get('target') || process.env.ANDROID_SERIAL || parseFirstDevice();
if (!selectedTarget) {
  throw new Error('No online adb device found. Connect an emulator/device or pass --target.');
}

const resolvePid = async () => {
  let pid = '';
  try {
    pid = runAdb(['shell', 'pidof', packageName]);
  } catch {
    // Fall through and try to launch below.
  }
  if (pid) {
    return pid.split(/\s+/)[0];
  }

  runAdb(['shell', 'monkey', '-p', packageName, '-c', 'android.intent.category.LAUNCHER', '1'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  await sleep(1500);
  pid = runAdb(['shell', 'pidof', packageName]);
  if (!pid) {
    throw new Error(`Unable to start or locate ${packageName}`);
  }
  return pid.split(/\s+/)[0];
};

const resolveWebViewSocket = (pid) => {
  const socketOutput = runAdb(['shell', 'grep', 'webview_devtools', '/proc/net/unix']);
  const sockets = socketOutput
    .split('\n')
    .map((line) => line.match(/@?(webview_devtools_remote_[^\s]+)/)?.[1])
    .filter(Boolean);
  const pidSocket = `webview_devtools_remote_${pid}`;
  if (sockets.includes(pidSocket)) {
    return pidSocket;
  }
  if (sockets.length === 1) {
    return sockets[0];
  }
  throw new Error(`Unable to choose WebView devtools socket for pid=${pid}. Found: ${sockets.join(', ')}`);
};

const setupForward = (socketName) => {
  try {
    runAdb(['forward', '--remove', `tcp:${localPort}`]);
  } catch {
    // The forward may not exist yet.
  }
  runAdb(['forward', `tcp:${localPort}`, `localabstract:${socketName}`]);
};

const fetchCdpJson = async (path) => {
  const response = await fetch(`http://127.0.0.1:${localPort}${path}`);
  if (!response.ok) {
    throw new Error(`CDP ${path} failed with ${response.status}`);
  }
  return response.json();
};

const resolveCdpTarget = async () => {
  const targets = await fetchCdpJson('/json/list');
  const pageTargets = targets.filter((item) => item.type === 'page');
  const selected =
    pageTargets.find((item) => item.title?.includes('ReadVerse')) ||
    pageTargets.find((item) => item.url?.startsWith('http://localhost')) ||
    pageTargets[0];
  if (!selected) {
    throw new Error('No WebView page target found through adb CDP.');
  }
  return selected;
};

const documentId = 'android-rag-current-doc';
const localEvidenceDocId = 'android-rag-local-evidence';
const paragraphText =
  '本地优先 RAG 会先返回本地命中，再等待云端增强。硬超时后界面应保留本地结果，并且旧请求不能覆盖当前段落。';

const currentDocument = {
  id: documentId,
  device_uuid: deviceUuid,
  title: 'Android RAG 性能采样文档',
  raw_content: `# Android RAG 性能采样文档\n\n${paragraphText}\n\n第二段用于快速滚动和请求切换验证。新段落触发后，旧的云端请求应被取消或失效。`,
  source_url: null,
  created_at: '2026-06-02T00:00:00+00:00',
  updated_at: '2026-06-02T00:00:00+00:00',
  document_type: 'markdown',
  parse_status: 'ready',
  source_file_name: 'android-rag.md',
  image_assets: [],
};

const cachedDocumentsPayload = {
  version: 1,
  updatedAt: new Date().toISOString(),
  documents: [currentDocument],
};

const vectorStorePayload = {
  deviceUuid,
  version: 'android-rag-fixture',
  collectionName: 'android-rag-fixture',
  updatedAt: new Date().toISOString(),
  chunks: [
    {
      chunkId: 'android-rag-local-evidence-chunk-0',
      docId: localEvidenceDocId,
      content: '本地优先 RAG 会先返回本地命中，并在云端增强返回前提供可见联想。',
      chunkIndex: 0,
      sourceUrl: null,
      sectionTitle: '本地优先调度',
      contentType: 'paragraph',
      docTitle: '本地优先 RAG 证据文档',
      lastAccessedAt: null,
    },
    {
      chunkId: 'android-rag-local-evidence-chunk-1',
      docId: localEvidenceDocId,
      content: '硬超时后界面应保留本地结果，旧请求不能覆盖当前段落。',
      chunkIndex: 1,
      sourceUrl: null,
      sectionTitle: '超时与取消',
      contentType: 'paragraph',
      docTitle: '本地优先 RAG 证据文档',
      lastAccessedAt: null,
    },
  ],
};

const cloudResponse = (latencyMs) => ({
  hits: [
    {
      doc_id: 'android-rag-cloud-evidence',
      chunk_id: 'android-rag-cloud-evidence-chunk-0',
      content: '本地优先 RAG 会先返回本地命中，再等待云端增强。',
      score: 0.98,
      embedding_score: 0.82,
      rerank_score: 0.98,
      section_title: '云端增强',
      content_type: 'paragraph',
    },
  ],
  trace: {
    embedding_provider: 'qwen',
    embedding_model: 'text-embedding-v4',
    collection_name: 'android-rag-fixture',
    requested_top_k: 3,
    candidate_count: 8,
    returned_count: 1,
    rerank_enabled: true,
    rerank_applied: true,
    rerank_model: 'qwen3-rerank',
    latency_ms: latencyMs,
  },
});

const seedWebViewState = async (client) => {
  const source = `
(() => {
  const deviceUuid = ${JSON.stringify(deviceUuid)};
  const docs = ${JSON.stringify(cachedDocumentsPayload)};
  const vectors = ${JSON.stringify(vectorStorePayload)};
  const scenario = new URLSearchParams(window.location.search).get('scenario') || '';
  const forceOffline = scenario === 'offline-local-only' || scenario === 'semantic-offline';
  const cloudResponse = ${cloudResponse.toString()};
  const eventNow = () => Number(performance.now().toFixed(1));
  const pushEvent = (event) => {
    window.__readverseAndroidRagEvents = window.__readverseAndroidRagEvents || [];
    window.__readverseAndroidRagEvents.push({ ...event, atMs: eventNow() });
  };
  const jsonResponse = (status, payload) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  window.localStorage.setItem('readverse_device_uuid', deviceUuid);
  window.localStorage.setItem('readverse.offline.documents.v1', JSON.stringify(docs));
  window.localStorage.setItem(
    'readverse.offline.vector-store.v1:' + deviceUuid,
    JSON.stringify(vectors)
  );
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    get: () => !forceOffline,
  });

  window.__readverseAndroidRagEvents = [];
  if (window.__readverseAndroidRagFetchPatched) {
    return;
  }
  Object.defineProperty(window, '__readverseAndroidRagFetchPatched', {
    configurable: true,
    value: true,
  });

  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input && typeof input.url === 'string'
            ? input.url
            : '';

    const isRemoteHttpUrl =
      /^https?:\\/\\//.test(url) &&
      !/^https?:\\/\\/(localhost|127\\.0\\.0\\.1|10\\.0\\.2\\.2)(:\\d+)?\\/?/.test(url);

    if (forceOffline && isRemoteHttpUrl) {
      pushEvent({ kind: 'remote-blocked', url });
      return Promise.reject(new TypeError('android offline fixture blocks remote fetch'));
    }

    if (/\\/api\\/v1\\/documents\\/?$/.test(url)) {
      pushEvent({ kind: 'documents-request', url: '/api/v1/documents/' });
      return Promise.resolve(jsonResponse(503, {
        detail: 'android fixture uses cached documents',
      }));
    }

    if (url.includes('/api/v1/rag/inline')) {
      pushEvent({ kind: 'cloud-request', url: '/api/v1/rag/inline' });
      if (scenario === 'cloud-error-local-preserved' || forceOffline) {
        pushEvent({ kind: 'cloud-error', status: 503 });
        return Promise.resolve(jsonResponse(503, {
          detail: 'android fixture simulates unavailable cloud RAG',
        }));
      }

      const delayMs = scenario === 'cloud-timeout' ? 5000 : 900;
      return new Promise((resolve, reject) => {
        const timerId = window.setTimeout(() => {
          pushEvent({ kind: 'cloud-response', delayMs });
          resolve(jsonResponse(200, cloudResponse(delayMs)));
        }, delayMs);
        init?.signal?.addEventListener('abort', () => {
          window.clearTimeout(timerId);
          pushEvent({ kind: 'cloud-abort' });
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        }, { once: true });
      });
    }

    return nativeFetch(input, init);
  };
})();`;
  await client.send('Page.addScriptToEvaluateOnNewDocument', { source });
};

const readPageEvents = (client) =>
  evaluate(
    client,
    'Array.isArray(window.__readverseAndroidRagEvents) ? window.__readverseAndroidRagEvents : []',
  );

const waitForPageEvent = async (client, kind, timeoutMs) => {
  const startedAt = performance.now();
  while (performance.now() - startedAt < timeoutMs) {
    const found = await evaluate(
      client,
      `Array.isArray(window.__readverseAndroidRagEvents) && window.__readverseAndroidRagEvents.some((event) => event.kind === ${JSON.stringify(kind)})`,
    ).catch(() => false);
    if (found) {
      return;
    }
    await sleep(25);
  }
};

const readRagDebug = (client) =>
  evaluate(client, 'window.__readverseRagDebug || null');

const readScenarioDiagnostics = (client) =>
  evaluate(
    client,
    `(() => {
      const storageKeys = Object.keys(window.localStorage || {});
      const vectorKeys = storageKeys.filter((key) => key.startsWith('readverse.offline.vector-store.v1:'));
      return {
        url: window.location.href,
        title: document.title,
        readyState: document.readyState,
        bodyText: (document.body?.innerText || '').slice(0, 1200),
        headingText: Array.from(document.querySelectorAll('h1,h2,h3,h4,[role="heading"]'))
          .map((node) => (node.textContent || '').trim())
          .filter(Boolean)
          .slice(0, 12),
        paragraphCount: document.querySelectorAll('[data-rag-paragraph]').length,
        wavyCount: document.querySelectorAll('.wavy-underline').length,
        deviceUuid: window.localStorage.getItem('readverse_device_uuid'),
        documentsCacheBytes: window.localStorage.getItem('readverse.offline.documents.v1')?.length ?? 0,
        vectorCaches: vectorKeys.map((key) => ({
          key,
          bytes: window.localStorage.getItem(key)?.length ?? 0,
        })),
        ragDebug: window.__readverseRagDebug || null,
        androidRagEvents: Array.isArray(window.__readverseAndroidRagEvents)
          ? window.__readverseAndroidRagEvents
          : [],
      };
    })()`,
  ).catch((error) => ({ error: String(error?.message || error) }));

const readSemanticStatus = (client) =>
  evaluate(
    client,
    'window.__readverseRagQa?.readLocalSemanticStatus ? window.__readverseRagQa.readLocalSemanticStatus() : null',
  );

const prepareSemanticIndex = async (client) => {
  await waitForExpression(
    client,
    'Boolean(window.__readverseRagQa?.prepareLocalSemanticIndex)',
    10000,
    100,
  );
  return evaluate(client, 'window.__readverseRagQa.prepareLocalSemanticIndex()', {
    userGesture: true,
  });
};

const openFixtureReader = async (client, scenario, options = {}) => {
  await client.send('Page.navigate', {
    url: `http://localhost/?scenario=${scenario}&t=${Date.now()}`,
  });
  await waitForExpression(client, 'document.readyState !== "loading"', 10000);
  if (options.beforeOpenReader) {
    await options.beforeOpenReader();
  }
  const clickExpression = `
(() => {
  const title = ${JSON.stringify(currentDocument.title)};
  const nodes = Array.from(document.querySelectorAll('h1,h2,h3,h4,[role="heading"]'));
  const heading = nodes.find((node) => (node.textContent || '').includes(title));
  if (!heading) {
    return false;
  }
  heading.click();
  return true;
})();`;
  await waitForExpression(client, clickExpression, 5000, 100);
  await waitForExpression(client, 'Boolean(document.querySelector("[data-rag-paragraph]"))', 5000);
};

const resolveCloudResultMs = (item) => {
  if (item.cloudResponseAtMs != null && item.cloudRequestAtMs != null) {
    return Math.max(0, Number((item.cloudResponseAtMs - item.cloudRequestAtMs).toFixed(1)));
  }
  if (item.cloudErrorAtMs != null && item.cloudRequestAtMs != null) {
    return Math.max(0, Number((item.cloudErrorAtMs - item.cloudRequestAtMs).toFixed(1)));
  }
  if (item.cloudAbortAtMs != null && item.cloudRequestAtMs != null) {
    return Math.max(0, Number((item.cloudAbortAtMs - item.cloudRequestAtMs).toFixed(1)));
  }
  return null;
};

const measureScenario = async (client, scenario) => {
  const startMs = now();
  await openFixtureReader(client, scenario);
  const readerVisibleMs = now() - startMs;
  const navigatorOnLine = await evaluate(client, 'navigator.onLine');
  const paragraphCount = await evaluate(
    client,
    'document.querySelectorAll("[data-rag-paragraph]").length',
  );
  try {
    await waitForExpression(client, 'Boolean(document.querySelector(".wavy-underline"))', localWaitTimeoutMs);
  } catch (error) {
    const diagnostics = await readScenarioDiagnostics(client);
    throw new Error(`${error.message}\nDiagnostics: ${JSON.stringify(diagnostics, null, 2)}`);
  }
  const localVisibleMs = now() - startMs;

  if (scenario === 'cloud-success') {
    await waitForPageEvent(client, 'cloud-response', 2500);
  } else if (scenario === 'cloud-error-local-preserved') {
    await waitForPageEvent(client, 'cloud-error', 2500);
    await sleep(500);
  } else if (scenario === 'offline-local-only') {
    await sleep(1500);
  } else {
    await sleep(3200);
  }

  const finalWavyCount = await evaluate(client, 'document.querySelectorAll(".wavy-underline").length');
  const eventSnapshot = await readPageEvents(client);
  const cloudRequestCount = eventSnapshot.filter((event) => event.kind === 'cloud-request').length;
  const cloudRequest = eventSnapshot.find((event) => event.kind === 'cloud-request');
  const cloudResponseEvent = eventSnapshot.find((event) => event.kind === 'cloud-response');
  const cloudErrorEvent = eventSnapshot.find((event) => event.kind === 'cloud-error');
  const cloudAbortEvent = eventSnapshot.find(
    (event) =>
      event.kind === 'requestfailed' ||
      event.kind === 'cloud-abort' ||
      event.kind === 'cloud-fulfill-failed-after-abort',
  );

  return {
    scenario,
    readerVisibleMs,
    localVisibleMs,
    localAfterReaderMs: Math.max(0, Number((localVisibleMs - readerVisibleMs).toFixed(1))),
    navigatorOnLine,
    cloudRequestAtMs: cloudRequest?.atMs ?? null,
    cloudResponseAtMs: cloudResponseEvent?.atMs ?? null,
    cloudErrorAtMs: cloudErrorEvent?.atMs ?? null,
    cloudAbortAtMs: cloudAbortEvent?.atMs ?? null,
    cloudRequestCount,
    finalWavyCount,
    paragraphCount,
    preservedLocalAfterTimeout:
      scenario === 'cloud-timeout' || scenario === 'offline-local-only'
        ? finalWavyCount > 0
        : null,
    preservedLocalAfterError:
      scenario === 'cloud-error-local-preserved' ? finalWavyCount > 0 : null,
    offlineNoCloudRequest:
      scenario === 'offline-local-only' ? cloudRequestCount === 0 : null,
    networkEvents: eventSnapshot,
  };
};

const measureSemanticScenario = async (client, scenario, options = {}) => {
  const startMs = now();
  let prepareResult = null;
  let prepareMs = null;
  await openFixtureReader(client, scenario, {
    beforeOpenReader: async () => {
      if (!options.prepareIndex) {
        return;
      }
      const prepareStartMs = now();
      prepareResult = await prepareSemanticIndex(client);
      prepareMs = Math.max(0, Number((now() - prepareStartMs).toFixed(1)));
    },
  });
  const readerVisibleMs = now() - startMs;
  const navigatorOnLine = await evaluate(client, 'navigator.onLine');
  const semanticExpression = `
(() => {
  const debug = window.__readverseRagDebug;
  return Boolean(
    debug &&
      debug.hitSource === 'on_device_vector' &&
      debug.localHits > 0 &&
      debug.displayedHits > 0
  );
})();`;
  await waitForExpression(client, semanticExpression, semanticTimeoutMs, 100);
  const semanticReadyMs = now() - startMs;
  await waitForExpression(client, 'Boolean(document.querySelector(".wavy-underline"))', latencyBudgetMs);

  if (scenario === 'semantic-online') {
    await waitForPageEvent(client, 'cloud-response', 2500);
  } else {
    await sleep(1500);
  }

  const debug = await readRagDebug(client);
  const semanticStatus = await readSemanticStatus(client);
  const finalWavyCount = await evaluate(client, 'document.querySelectorAll(".wavy-underline").length');
  const paragraphCount = await evaluate(
    client,
    'document.querySelectorAll("[data-rag-paragraph]").length',
  );
  const eventSnapshot = await readPageEvents(client);
  const cloudRequestCount = eventSnapshot.filter((event) => event.kind === 'cloud-request').length;

  return {
    scenario,
    readerVisibleMs,
    semanticReadyMs,
    semanticAfterReaderMs: Math.max(0, Number((semanticReadyMs - readerVisibleMs).toFixed(1))),
    navigatorOnLine,
    prepareMs,
    prepareResult,
    semanticStatus,
    debug,
    cloudRequestCount,
    finalWavyCount,
    paragraphCount,
    networkEvents: eventSnapshot,
  };
};

const resolveVerdict = (results) => {
  const failures = [];
  for (const item of results) {
    if (item.finalWavyCount <= 0) {
      failures.push(`${item.scenario}: no local highlight remained visible`);
    }
    if (item.paragraphCount <= 0) {
      failures.push(`${item.scenario}: Reader paragraph not visible`);
    }
    if (item.localAfterReaderMs > latencyBudgetMs) {
      failures.push(`${item.scenario}: local latency ${item.localAfterReaderMs}ms > ${latencyBudgetMs}ms`);
    }
  }

  const timeout = results.find((item) => item.scenario === 'cloud-timeout');
  if (timeout?.cloudRequestCount !== 1) {
    failures.push('cloud-timeout: expected exactly one cloud request');
  }
  if (timeout?.cloudAbortAtMs == null) {
    failures.push('cloud-timeout: cloud abort was not observed');
  }
  if (timeout?.preservedLocalAfterTimeout !== true) {
    failures.push('cloud-timeout: local highlight was not preserved');
  }

  const error = results.find((item) => item.scenario === 'cloud-error-local-preserved');
  if (error?.cloudRequestCount !== 1) {
    failures.push('cloud-error-local-preserved: expected exactly one cloud request');
  }
  if (error?.cloudErrorAtMs == null) {
    failures.push('cloud-error-local-preserved: cloud error was not observed');
  }
  if (error?.preservedLocalAfterError !== true) {
    failures.push('cloud-error-local-preserved: local highlight was not preserved');
  }

  const success = results.find((item) => item.scenario === 'cloud-success');
  if (success?.cloudRequestCount !== 1) {
    failures.push('cloud-success: expected exactly one cloud request');
  }
  if (success?.cloudResponseAtMs == null) {
    failures.push('cloud-success: cloud response was not observed');
  }

  const offline = results.find((item) => item.scenario === 'offline-local-only');
  if (offline?.navigatorOnLine !== false) {
    failures.push('offline-local-only: navigator.onLine was not false');
  }
  if (offline?.offlineNoCloudRequest !== true) {
    failures.push('offline-local-only: cloud request was observed');
  }

  return {
    verdict: failures.length === 0 ? 'pass' : 'fail',
    failures,
  };
};

const resolveSemanticVerdict = (results) => {
  if (results.length === 0) {
    return { verdict: 'not_run', failures: [] };
  }

  const failures = [];
  for (const item of results) {
    if (item.paragraphCount <= 0) {
      failures.push(`${item.scenario}: Reader paragraph not visible`);
    }
    if (item.finalWavyCount <= 0) {
      failures.push(`${item.scenario}: no semantic local highlight remained visible`);
    }
    if (item.debug?.hitSource !== 'on_device_vector') {
      failures.push(`${item.scenario}: expected debug hitSource=on_device_vector, got ${item.debug?.hitSource ?? 'null'}`);
    }
    if (!item.debug || item.debug.localHits <= 0 || item.debug.displayedHits <= 0) {
      failures.push(`${item.scenario}: expected visible local semantic hits`);
    }
    if (item.semanticStatus?.modelState?.runtimeMode !== 'hybrid_available') {
      failures.push(`${item.scenario}: local embedding model runtime is not hybrid_available`);
    }
    if (item.semanticStatus?.index?.status !== 'ready') {
      failures.push(`${item.scenario}: local embedding index is not ready`);
    }
    if ((item.semanticStatus?.vectorChunkCount ?? 0) <= 0) {
      failures.push(`${item.scenario}: no local vector chunks were available`);
    }
  }

  const online = results.find((item) => item.scenario === 'semantic-online');
  if (online?.prepareResult?.ok !== true) {
    failures.push('semantic-online: model load + local embedding backfill did not report ok=true');
  }

  const offline = results.find((item) => item.scenario === 'semantic-offline');
  if (offline?.navigatorOnLine !== false) {
    failures.push('semantic-offline: navigator.onLine was not false');
  }
  if (offline?.cloudRequestCount !== 0) {
    failures.push('semantic-offline: cloud request was observed');
  }
  if (offline?.networkEvents?.some((event) => event.kind === 'remote-blocked')) {
    failures.push('semantic-offline: remote model fetch was attempted while offline');
  }

  return {
    verdict: failures.length === 0 ? 'pass' : 'fail',
    failures,
  };
};

const resolveOverallVerdict = (performanceVerdict, semanticVerdict) => {
  const failures = [
    ...performanceVerdict.failures,
    ...(semanticVerdict.verdict === 'fail' ? semanticVerdict.failures : []),
  ];
  return {
    verdict: failures.length === 0 ? 'pass' : 'fail',
    failures,
  };
};

const buildReport = ({
  pid,
  socketName,
  cdpTarget,
  results,
  semanticResults,
  verdict,
  performanceVerdict,
  semanticVerdict,
}) => {
  const lines = [
    '# Android WebView RAG Performance Report',
    '',
    `Generated at: ${new Date().toISOString()}`,
    `ADB target: ${selectedTarget}`,
    `Package: ${packageName}`,
    `PID: ${pid}`,
    `WebView socket: ${socketName}`,
    `CDP target: ${cdpTarget.url}`,
    `Device UUID: ${deviceUuid}`,
    `Verdict: ${verdict.verdict}`,
    `Performance verdict: ${performanceVerdict.verdict}`,
    `Semantic verdict: ${semanticVerdict.verdict}`,
    `Local latency budget: ${latencyBudgetMs}ms after Reader ready`,
    ...(localWaitTimeoutMs !== latencyBudgetMs ? [`Local wait timeout: ${localWaitTimeoutMs}ms`] : []),
    ...(includeSemantic ? [`Semantic timeout budget: ${semanticTimeoutMs}ms`] : []),
    '',
    '## Performance Summary',
    '',
    '| Scenario | navigator.onLine | Reader visible ms | Local after Reader ms | Cloud requests | Cloud result ms | Preserved local |',
    '|---|---:|---:|---:|---:|---:|---|',
    ...results.map((item) => {
      const cloudMs = resolveCloudResultMs(item);
      return `| ${item.scenario} | ${item.navigatorOnLine} | ${item.readerVisibleMs.toFixed(1)} | ${item.localAfterReaderMs.toFixed(1)} | ${
        item.cloudRequestCount
      } | ${
        cloudMs ?? 'n/a'
      } | ${item.preservedLocalAfterTimeout ?? item.preservedLocalAfterError ?? 'n/a'} |`;
    }),
    '',
  ];

  if (semanticResults.length > 0) {
    lines.push(
      '## Semantic Acceptance',
      '',
      '| Scenario | navigator.onLine | Prepare ms | Semantic after Reader ms | hitSource | Local hits | Displayed hits | Cloud requests | Index |',
      '|---|---:|---:|---:|---|---:|---:|---:|---|',
      ...semanticResults.map((item) => {
        const debug = item.debug || {};
        const index = item.semanticStatus?.index;
        const indexLabel = index
          ? `${index.status} ${index.readyChunks}/${index.totalChunks}`
          : 'n/a';
        return `| ${item.scenario} | ${item.navigatorOnLine} | ${item.prepareMs ?? 'n/a'} | ${
          item.semanticAfterReaderMs.toFixed(1)
        } | ${debug.hitSource ?? 'n/a'} | ${debug.localHits ?? 'n/a'} | ${
          debug.displayedHits ?? 'n/a'
        } | ${item.cloudRequestCount} | ${indexLabel} |`;
      }),
      '',
    );
  }

  lines.push(
    '## Notes',
    '',
    '- This sampler runs against the Capacitor Android WebView through adb + CDP, not desktop Chrome.',
    '- It seeds cached documents and local chunks before the app bootstraps, then opens the Reader from Home.',
    '- `offline-local-only` forces `navigator.onLine=false` inside the WebView; `Cloud requests=0` confirms Reader skips `/api/v1/rag/inline` while offline.',
    '- `cloud-timeout` and `cloud-error-local-preserved` confirm local highlights remain visible when cloud enhancement aborts or fails.',
  );

  if (semanticResults.length > 0) {
    lines.push(
      `- Semantic mode serves the local q8 model cache from ${modelMirrorRoot} via ${modelMirrorHostForWebView}, avoiding external Hugging Face access from the Android WebView target.`,
      '- `semantic-online` uses a QA-only WebView hook to call the production `loadLocalEmbeddingModel()` and `backfillLocalEmbeddings()` path before Reader opens.',
      '- `semantic-online` and `semantic-offline` then require Reader debug `hitSource:on_device_vector`, visible local hits, and a ready local embedding index.',
      '- `semantic-offline` forces `navigator.onLine=false`, expects zero cloud requests, and blocks remote HTTP model fetches so the query encoder must come from the cached WebView runtime.',
    );
  } else {
    lines.push(
      '- Browser App runtime now creates real query embeddings when the local model is ready; run this sampler with `--include-semantic` to assert natural Android WebView `on_device_vector`.',
      '- Android WebView semantic acceptance gate: model ready + local embedding backfill + Reader debug `hitSource:on_device_vector` + offline hit.',
    );
  }

  lines.push(
    '',
    '## Runbook',
    '',
    '1. Build and sync the Android app from `frontend`: `npm run build && npm run cap:sync`',
    '2. Install/launch the app on an emulator or device: `npx cap run android --target <device-or-emulator-id>`',
    `3. Run proxy/performance sampler from \`frontend\`: \`npm run test:rag:android-webview-performance -- --target ${selectedTarget}\``,
    `4. Run semantic acceptance from \`frontend\`: \`npm run test:rag:android-webview-performance -- --target ${selectedTarget} --include-semantic\``,
  );

  if (verdict.failures.length > 0) {
    lines.push('', '## Failures', '', ...verdict.failures.map((item) => `- ${item}`));
  }

  lines.push(
    '',
    '## Raw Events',
    '',
    '```json',
    JSON.stringify({ performance: results, semantic: semanticResults }, null, 2),
    '```',
    '',
  );
  return lines.join('\n');
};

// P1-9：验收前确保模拟器/设备装的是当前代码，避免「旧 APK 与前端代码不一致」导致
// 找不到 seed 文档 / openFixtureReader 超时这类假失败。默认自动重建并安装 offline 包；
// 确信设备已最新时可加 --skip-rebuild 跳过以快速重跑。
const ensureFreshBuild = () => {
  if (args.get('skip-rebuild') === 'true') {
    console.log('[BUILD] --skip-rebuild 已设置，跳过自动重建/安装（假设设备已是最新代码）');
    if (includeSemantic) {
      console.log(
        '[BUILD] 语义验收需要设备包已用 VITE_SHOW_RAG_DEBUG=true、VITE_ENABLE_RAG_QA_HOOKS=true 与 VITE_LOCAL_EMBEDDING_REMOTE_HOST 构建',
      );
    }
    return;
  }
  const frontendDir = process.cwd();
  const buildEnv = includeSemantic
    ? {
        ...process.env,
        VITE_SHOW_RAG_DEBUG: 'true',
        VITE_ENABLE_RAG_QA_HOOKS: 'true',
        VITE_LOCAL_EMBEDDING_REMOTE_HOST: modelMirrorHostForWebView,
        VITE_LOCAL_EMBEDDING_REMOTE_PATH_TEMPLATE: '{model}/',
      }
    : process.env;
  console.log(
    includeSemantic
      ? '[BUILD] 确保设备为最新 QA 语义验收包：build:android:offline(VITE_SHOW_RAG_DEBUG/VITE_ENABLE_RAG_QA_HOOKS) → cap sync → gradlew installDebug...'
      : '[BUILD] 确保设备为最新代码：build:android:offline → cap sync → gradlew installDebug（如已最新可加 --skip-rebuild 跳过）...',
  );
  execFileSync('npm', ['run', 'build:android:offline'], { cwd: frontendDir, stdio: 'inherit', env: buildEnv });
  execFileSync('npx', ['cap', 'sync', 'android'], { cwd: frontendDir, stdio: 'inherit', env: buildEnv });
  execFileSync('./gradlew', ['installDebug'], {
    cwd: resolve(frontendDir, 'android'),
    stdio: 'inherit',
    env: { ...process.env, ANDROID_SERIAL: selectedTarget },
  });
  console.log(`[BUILD] 设备 ${selectedTarget} 已更新为最新 offline 包`);
};

const modelMirrorServer = await startModelMirror();
ensureFreshBuild();

const pid = await resolvePid();
const socketName = resolveWebViewSocket(pid);
setupForward(socketName);
const cdpTarget = await resolveCdpTarget();

const client = new CdpClient(cdpTarget.webSocketDebuggerUrl);
await client.connect();
try {
  await client.send('Runtime.enable');
  await client.send('Page.enable');
  await seedWebViewState(client);

  const results = [
    await measureScenario(client, 'cloud-success'),
    await measureScenario(client, 'cloud-timeout'),
    await measureScenario(client, 'cloud-error-local-preserved'),
    await measureScenario(client, 'offline-local-only'),
  ];
  const semanticResults = includeSemantic
    ? [
        await measureSemanticScenario(client, 'semantic-online', { prepareIndex: true }),
        await measureSemanticScenario(client, 'semantic-offline', { prepareIndex: true }),
      ]
    : [];
  const performanceVerdict = resolveVerdict(results);
  const semanticVerdict = resolveSemanticVerdict(semanticResults);
  const verdict = resolveOverallVerdict(performanceVerdict, semanticVerdict);
  const report = buildReport({
    pid,
    socketName,
    cdpTarget,
    results,
    semanticResults,
    verdict,
    performanceVerdict,
    semanticVerdict,
  });

  await mkdir(dirname(outputPath), { recursive: true });
  await mkdir(dirname(jsonOutputPath), { recursive: true });
  await writeFile(outputPath, report, 'utf-8');
  await writeFile(jsonOutputPath, JSON.stringify({ performance: results, semantic: semanticResults }, null, 2), 'utf-8');

  console.log(report);
  if (verdict.verdict !== 'pass') {
    process.exitCode = 1;
  }
} finally {
  client.close();
  if (modelMirrorServer) {
    await new Promise((resolveClose) => modelMirrorServer.close(resolveClose));
  }
}
