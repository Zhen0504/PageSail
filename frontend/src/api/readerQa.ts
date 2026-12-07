import { buildApiUrl } from './client';
import type { ReaderQaRequest, ReaderQaResponse, ReaderQaSource } from '../types/readerQa';
import { getOrCreateDeviceSecret, getOrCreateDeviceUUID } from '../utils/device';
import { askLocalReaderQaStream, canUseLocalReaderQa } from '../offline/localReaderQa';

type ReaderQaStreamHandlers = {
  onMeta?: (meta: {
    sources: ReaderQaSource[];
    used_rag: boolean;
    degraded_note?: string | null;
  }) => void;
  onDelta?: (content: string) => void;
};

const parseSseBlock = (block: string): { event: string; data: unknown } | null => {
  const lines = block.split('\n');
  const eventLine = lines.find((line) => line.startsWith('event:'));
  const dataLines = lines.filter((line) => line.startsWith('data:'));
  if (!eventLine || dataLines.length === 0) {
    return null;
  }

  const event = eventLine.slice('event:'.length).trim();
  const dataText = dataLines.map((line) => line.slice('data:'.length).trimStart()).join('\n');
  return {
    event,
    data: JSON.parse(dataText),
  };
};

export const askReaderQaStream = async (
  payload: ReaderQaRequest,
  handlers: ReaderQaStreamHandlers = {},
): Promise<ReaderQaResponse> => {
  const connectController = new AbortController();
  const connectTimeoutId = window.setTimeout(() => connectController.abort(), 20_000);
  let response: Response;
  try {
    response = await fetch(buildApiUrl('/api/v1/reader/qa/stream'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-UUID': getOrCreateDeviceUUID(),
        'X-Device-Secret': getOrCreateDeviceSecret(),
      },
      body: JSON.stringify(payload),
      signal: connectController.signal,
    });
  } finally {
    window.clearTimeout(connectTimeoutId);
  }

  if (!response.ok || !response.body) {
    throw new Error(`API request failed: ${response.status} ${response.statusText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  let sources: ReaderQaSource[] = [];
  let usedRag = false;
  let degradedNote: string | null = null;

  const handleEvent = (block: string) => {
    const parsed = parseSseBlock(block.trim());
    if (!parsed) {
      return;
    }

    if (parsed.event === 'meta') {
      const meta = parsed.data as ReaderQaResponse;
      sources = meta.sources ?? [];
      usedRag = Boolean(meta.used_rag);
      degradedNote = meta.degraded_note ?? null;
      handlers.onMeta?.({ sources, used_rag: usedRag, degraded_note: degradedNote });
      return;
    }

    if (parsed.event === 'delta') {
      const delta = parsed.data as { content?: string };
      const content = delta.content ?? '';
      answer += content;
      handlers.onDelta?.(content);
      return;
    }

    if (parsed.event === 'done') {
      const done = parsed.data as { answer?: string };
      if (done.answer != null) {
        answer = done.answer;
      }
      return;
    }

    if (parsed.event === 'error') {
      const errorPayload = parsed.data as { message?: string; detail?: string };
      throw new Error(errorPayload.message || errorPayload.detail || '问答请求失败，请稍后重试');
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';
    blocks.forEach(handleEvent);
    if (done) {
      break;
    }
  }

  if (buffer.trim()) {
    handleEvent(buffer);
  }

  return {
    answer,
    sources,
    used_rag: usedRag,
    degraded_note: degradedNote,
  };
};

export const askReaderQaLocalFirst = async (
  payload: ReaderQaRequest,
  handlers: ReaderQaStreamHandlers = {},
): Promise<ReaderQaResponse> => {
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    if (!(await canUseLocalReaderQa())) {
      throw new Error('当前已离线，但此设备未检测到可用的端侧 BlueLM 模型');
    }
    return askLocalReaderQaStream(payload, handlers);
  }

  let cloudDeltaReceived = false;
  try {
    return await askReaderQaStream(payload, {
      onMeta: handlers.onMeta,
      onDelta: (content) => {
        cloudDeltaReceived = true;
        handlers.onDelta?.(content);
      },
    });
  } catch (cloudError) {
    if (cloudDeltaReceived || !(await canUseLocalReaderQa())) {
      throw cloudError;
    }
    return askLocalReaderQaStream(payload, handlers);
  }
};
