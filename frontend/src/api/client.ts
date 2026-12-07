import { getOrCreateDeviceSecret, getOrCreateDeviceUUID } from '../utils/device';

const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL?.trim() ?? '';
const API_REQUEST_TIMEOUT_MS = 12_000;

export const buildApiUrl = (path: string): string => {
  if (!API_BASE_URL) {
    return path;
  }

  return new URL(path, API_BASE_URL).toString();
};

export const apiFetch = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const deviceUUID = getOrCreateDeviceUUID();
  const deviceSecret = getOrCreateDeviceSecret();

  const headers = new Headers(init?.headers);
  headers.set('X-Device-UUID', deviceUUID);
  headers.set('X-Device-Secret', deviceSecret);

  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  if (!headers.has('Content-Type') && init?.body && !isFormData) {
    headers.set('Content-Type', 'application/json');
  }

  const timeoutController = new AbortController();
  const requestController = new AbortController();
  const externalSignal = init?.signal;
  let timedOut = false;
  const abortRequest = () => {
    if (!requestController.signal.aborted) {
      requestController.abort();
    }
  };
  const abortByExternalSignal = () => abortRequest();
  const abortByTimeout = () => {
    timedOut = true;
    abortRequest();
  };
  if (externalSignal?.aborted) {
    abortByExternalSignal();
  } else {
    externalSignal?.addEventListener('abort', abortByExternalSignal, { once: true });
  }
  timeoutController.signal.addEventListener('abort', abortByTimeout, { once: true });
  const timeoutId = window.setTimeout(() => {
    timeoutController.abort();
  }, API_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      ...init,
      headers,
      signal: requestController.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      if (timedOut) {
        throw new Error('API request timed out');
      }
      throw error;
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', abortByExternalSignal);
    timeoutController.signal.removeEventListener('abort', abortByTimeout);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const payload = (await response.json()) as { detail?: unknown };
        const rawDetail = payload.detail;
        if (typeof rawDetail === 'string') {
          detail = rawDetail;
        } else if (rawDetail && typeof rawDetail === 'object') {
          // 后端统一错误格式 { code, trace_id, message }：优先展示 message，附 trace 便于排查。
          const obj = rawDetail as { message?: unknown; trace_id?: unknown };
          const message = typeof obj.message === 'string' ? obj.message : JSON.stringify(rawDetail);
          detail = typeof obj.trace_id === 'string' ? `${message}（trace ${obj.trace_id}）` : message;
        } else {
          detail = '';
        }
      } else {
        detail = await response.text();
      }
    } catch {
      detail = '';
    }
    const suffix = detail ? ` - ${detail}` : '';
    throw new Error(`API request failed: ${response.status} ${response.statusText}${suffix}`);
  }

  return (await response.json()) as T;
};
