#!/usr/bin/env node
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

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

const appUrl = args.get('url') || 'http://localhost:5173';
const deviceUuid = args.get('device-uuid') || 'wangshanchong';
const browserChannel = args.get('channel') || '';
const outputPath = resolve(
  process.cwd(),
  args.get('output') || '../docs/qa/browser-rag-performance.md',
);
const jsonOutputPath = resolve(
  process.cwd(),
  args.get('json-output') || '../backend/reports/browser_rag_performance.json',
);

const require = createRequire(import.meta.url);

const findCachedPlaywrightPackage = () => {
  const cacheRoots = [
    process.env.npm_config_cache,
    process.env.NPM_CONFIG_CACHE,
    join(homedir(), '.npm'),
  ].filter(Boolean);

  for (const cacheRoot of cacheRoots) {
    const npxRoot = join(cacheRoot, '_npx');
    if (!existsSync(npxRoot)) {
      continue;
    }

    for (const entry of readdirSync(npxRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }

      const packageJsonPath = join(
        npxRoot,
        entry.name,
        'node_modules',
        'playwright',
        'package.json',
      );
      if (existsSync(packageJsonPath)) {
        return packageJsonPath;
      }
    }
  }

  return null;
};

const loadPlaywright = () => {
  try {
    return require('playwright');
  } catch (directError) {
    const cachedPackageJson = findCachedPlaywrightPackage();
    if (cachedPackageJson) {
      return createRequire(cachedPackageJson)('playwright');
    }

    const message = [
      'Unable to load Playwright.',
      '',
      'Install it in frontend devDependencies, or warm the npm cache once with:',
      '  npx --yes --package playwright node -e "console.log(require.resolve(\'playwright\'))"',
      '',
      `Original error: ${directError instanceof Error ? directError.message : String(directError)}`,
    ].join('\n');
    throw new Error(message);
  }
};

const { chromium } = loadPlaywright();

const now = () => Number(performance.now().toFixed(1));

const documentId = 'browser-rag-current-doc';
const localEvidenceDocId = 'browser-rag-local-evidence';
const paragraphText =
  '本地优先 RAG 会先返回本地命中，再等待云端增强。硬超时后界面应保留本地结果，并且旧请求不能覆盖当前段落。';

const currentDocument = {
  id: documentId,
  device_uuid: deviceUuid,
  title: '浏览器 RAG 性能采样文档',
  raw_content: `# 浏览器 RAG 性能采样文档\n\n${paragraphText}\n\n第二段用于快速滚动和请求切换验证。新段落触发后，旧的云端请求应被取消或失效。`,
  source_url: null,
  created_at: '2026-06-02T00:00:00+00:00',
  updated_at: '2026-06-02T00:00:00+00:00',
  document_type: 'markdown',
  parse_status: 'ready',
  source_file_name: 'browser-rag.md',
  image_assets: [],
};

const cachedDocumentsPayload = {
  version: 1,
  updatedAt: new Date().toISOString(),
  documents: [currentDocument],
};

const vectorStorePayload = {
  deviceUuid,
  version: 'browser-rag-fixture',
  collectionName: 'browser-rag-fixture',
  updatedAt: new Date().toISOString(),
  chunks: [
    {
      chunkId: 'browser-rag-local-evidence-chunk-0',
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
      chunkId: 'browser-rag-local-evidence-chunk-1',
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
      doc_id: 'browser-rag-cloud-evidence',
      chunk_id: 'browser-rag-cloud-evidence-chunk-0',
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
    collection_name: 'browser-rag-fixture',
    requested_top_k: 3,
    candidate_count: 8,
    returned_count: 1,
    rerank_enabled: true,
    rerank_applied: true,
    rerank_model: 'qwen3-rerank',
    latency_ms: latencyMs,
  },
});

const seedBrowserState = async (page, options = {}) => {
  await page.addInitScript(
    ({ deviceUuid: initDeviceUuid, docs, vectors, forceOffline }) => {
      window.localStorage.setItem('readverse_device_uuid', initDeviceUuid);
      window.localStorage.setItem('readverse.offline.documents.v1', JSON.stringify(docs));
      window.localStorage.setItem(
        `readverse.offline.vector-store.v1:${initDeviceUuid}`,
        JSON.stringify(vectors),
      );
      if (forceOffline) {
        Object.defineProperty(window.navigator, 'onLine', {
          configurable: true,
          get: () => false,
        });
      }
    },
    {
      deviceUuid,
      docs: cachedDocumentsPayload,
      vectors: vectorStorePayload,
      forceOffline: Boolean(options.forceOffline),
    },
  );
};

const installRoutes = async (page, scenario) => {
  const networkEvents = [];

  page.on('requestfailed', (request) => {
    if (request.url().includes('/api/v1/rag/inline')) {
      networkEvents.push({
        kind: 'requestfailed',
        url: request.url(),
        errorText: request.failure()?.errorText || '',
        atMs: now(),
      });
    }
  });

  await page.route(/\/api\/v1\/documents\/?$/, async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ detail: 'browser fixture uses cached documents' }),
    });
  });

  await page.route('**/api/v1/rag/inline', async (route) => {
    networkEvents.push({ kind: 'cloud-request', atMs: now() });
    if (scenario === 'cloud-error-local-preserved') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'browser fixture simulates unavailable cloud RAG' }),
      });
      networkEvents.push({ kind: 'cloud-error', atMs: now(), status: 503 });
      return;
    }

    const delayMs = scenario === 'cloud-timeout' ? 5000 : 900;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    try {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(cloudResponse(delayMs)),
      });
      networkEvents.push({ kind: 'cloud-response', atMs: now(), delayMs });
    } catch (error) {
      networkEvents.push({
        kind: 'cloud-fulfill-failed-after-abort',
        atMs: now(),
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });

  return networkEvents;
};

const openFixtureReader = async (page) => {
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: currentDocument.title }).click({ force: true });
  await page.waitForSelector('[data-rag-paragraph]', { timeout: 5000 });
};

const waitForEvent = async (events, kind, timeoutMs) => {
  const startedAt = performance.now();
  while (performance.now() - startedAt < timeoutMs) {
    if (events.some((event) => event.kind === kind)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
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

const measureScenario = async (browser, scenario) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await seedBrowserState(page, { forceOffline: scenario === 'offline-local-only' });
  const networkEvents = await installRoutes(page, scenario);

  const startMs = now();
  await openFixtureReader(page);
  const readerVisibleMs = now() - startMs;
  await page.waitForSelector('.wavy-underline', { timeout: 2000 });
  const localVisibleMs = now() - startMs;

  if (scenario === 'cloud-success') {
    await waitForEvent(networkEvents, 'cloud-response', 2500);
  } else if (scenario === 'cloud-error-local-preserved') {
    await waitForEvent(networkEvents, 'cloud-error', 2500);
    await page.waitForTimeout(500);
  } else if (scenario === 'offline-local-only') {
    await page.waitForTimeout(1500);
  } else {
    await page.waitForTimeout(3200);
  }

  const finalWavyCount = await page.locator('.wavy-underline').count();
  const eventSnapshot = [...networkEvents];
  const cloudRequestCount = eventSnapshot.filter((event) => event.kind === 'cloud-request').length;
  const cloudRequest = eventSnapshot.find((event) => event.kind === 'cloud-request');
  const cloudResponseEvent = eventSnapshot.find((event) => event.kind === 'cloud-response');
  const cloudErrorEvent = eventSnapshot.find((event) => event.kind === 'cloud-error');
  const cloudAbortEvent = eventSnapshot.find(
    (event) =>
      event.kind === 'requestfailed' || event.kind === 'cloud-fulfill-failed-after-abort',
  );

  await context.close();
  return {
    scenario,
    readerVisibleMs,
    localVisibleMs,
    localAfterReaderMs: Math.max(0, Number((localVisibleMs - readerVisibleMs).toFixed(1))),
    cloudRequestAtMs: cloudRequest?.atMs ?? null,
    cloudResponseAtMs: cloudResponseEvent?.atMs ?? null,
    cloudErrorAtMs: cloudErrorEvent?.atMs ?? null,
    cloudAbortAtMs: cloudAbortEvent?.atMs ?? null,
    cloudRequestCount,
    finalWavyCount,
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

const browser = await chromium.launch({
  headless: true,
  ...(browserChannel ? { channel: browserChannel } : {}),
});
try {
  const results = [
    await measureScenario(browser, 'cloud-success'),
    await measureScenario(browser, 'cloud-timeout'),
    await measureScenario(browser, 'cloud-error-local-preserved'),
    await measureScenario(browser, 'offline-local-only'),
  ];

  const report = [
    '# Browser RAG Performance Report',
    '',
    `Generated at: ${new Date().toISOString()}`,
    `App URL: ${appUrl}`,
    `Device UUID: ${deviceUuid}`,
    '',
    '## Summary',
    '',
    '| Scenario | Reader visible ms | Local after Reader ms | Cloud requests | Cloud result ms | Preserved local |',
    '|---|---:|---:|---:|---:|---|',
    ...results.map((item) => {
      const cloudMs = resolveCloudResultMs(item);
      return `| ${item.scenario} | ${item.readerVisibleMs.toFixed(1)} | ${item.localAfterReaderMs.toFixed(1)} | ${
        item.cloudRequestCount
      } | ${
        cloudMs ?? 'n/a'
      } | ${item.preservedLocalAfterTimeout ?? item.preservedLocalAfterError ?? 'n/a'} |`;
    }),
    '',
    '## Notes',
    '',
    '- `Reader visible ms` includes Vite dev server page load and offline document fallback time.',
    '- `Local after Reader ms` is the primary local RAG visible-latency metric after the Reader is ready.',
    '- `cloud-timeout` expects `net::ERR_ABORTED`; `Preserved local=true` confirms timeout does not clear local highlights.',
    '- `cloud-error-local-preserved` simulates HTTP 503 while online; `Preserved local=true` confirms cloud errors do not clear local highlights.',
    '- `offline-local-only` forces `navigator.onLine=false`; `Cloud requests=0` confirms Reader does not call `/api/v1/rag/inline` while offline.',
    '',
    '## Runbook',
    '',
    '1. Start the frontend dev server: `npm run dev`',
    '2. Run the browser sampler from `frontend`: `npm run test:rag:browser-performance`',
    '3. Use `-- --url http://localhost:5173 --device-uuid wangshanchong` to override defaults.',
    '',
    '## Raw Events',
    '',
    '```json',
    JSON.stringify(results, null, 2),
    '```',
    '',
  ].join('\n');

  await mkdir(dirname(outputPath), { recursive: true });
  await mkdir(dirname(jsonOutputPath), { recursive: true });
  await writeFile(outputPath, report, 'utf-8');
  await writeFile(jsonOutputPath, JSON.stringify(results, null, 2), 'utf-8');

  console.log(report);
} finally {
  await browser.close();
}
