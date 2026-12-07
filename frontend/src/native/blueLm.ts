import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

const DEFAULT_MODEL_PATH =
  import.meta.env?.VITE_BLUELM_MODEL_PATH?.trim() ||
  '/sdcard/1225/1.7.0.4_1225_mtk9500';

type BlueLmStatus = {
  available: boolean;
  initialized: boolean;
  initializing: boolean;
  generating: boolean;
  moderationReady: boolean;
  modelPath: string;
};

type BlueLmInitializeResult = {
  initialized: boolean;
  modelPath: string;
  initializationMs?: number;
};

type BlueLmTokenEvent = {
  requestId: string;
  token: string;
  firstTokenMs?: number;
};

type BlueLmCompleteEvent = {
  requestId: string;
  durationMs?: number;
  moderated?: boolean;
};

type BlueLmErrorEvent = {
  requestId: string;
  code?: number;
  moderationResult?: number;
  moderationStage?: 'input' | 'output' | 'generation';
  message?: string;
};

export class BlueLmModerationError extends Error {
  readonly stage: 'input' | 'output';
  readonly moderationResult: number;

  constructor(stage: 'input' | 'output', moderationResult: number) {
    super(
      stage === 'input'
        ? '问题未通过端侧文本安全审核，请调整表述后重试。'
        : '端侧模型生成的回答未通过文本安全审核，内容已停止展示。',
    );
    this.name = 'BlueLmModerationError';
    this.stage = stage;
    this.moderationResult = moderationResult;
  }
}

type BlueLmPlugin = {
  status(options?: { modelPath?: string }): Promise<BlueLmStatus>;
  initialize(options?: { modelPath?: string }): Promise<BlueLmInitializeResult>;
  generate(options: {
    prompt: string;
    moderationText: string;
    requestId: string;
  }): Promise<{ requestId: string }>;
  interrupt(): Promise<void>;
  release(): Promise<void>;
  addListener(
    eventName: 'token',
    listener: (event: BlueLmTokenEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'complete',
    listener: (event: BlueLmCompleteEvent) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'error',
    listener: (event: BlueLmErrorEvent) => void,
  ): Promise<PluginListenerHandle>;
};

const BlueLm = registerPlugin<BlueLmPlugin>('BlueLm');
let initializationPromise: Promise<BlueLmInitializeResult> | null = null;

export const isBlueLmNativePlatform = (): boolean =>
  Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('BlueLm');

export const getBlueLmStatus = async (): Promise<BlueLmStatus> => {
  if (!isBlueLmNativePlatform()) {
    return {
      available: false,
      initialized: false,
      initializing: false,
      generating: false,
      moderationReady: false,
      modelPath: DEFAULT_MODEL_PATH,
    };
  }
  return BlueLm.status({ modelPath: DEFAULT_MODEL_PATH });
};

export const initializeBlueLm = async (): Promise<BlueLmInitializeResult> => {
  if (!isBlueLmNativePlatform()) {
    throw new Error('端侧 BlueLM 仅支持兼容的 Android 真机');
  }
  if (!initializationPromise) {
    initializationPromise = BlueLm.initialize({ modelPath: DEFAULT_MODEL_PATH }).catch((error) => {
      initializationPromise = null;
      throw error;
    });
  }
  return initializationPromise;
};

export const generateBlueLmStream = async (
  prompt: string,
  moderationText: string,
  onToken: (token: string) => void,
): Promise<string> => {
  await initializeBlueLm();
  const requestId = crypto.randomUUID();
  let answer = '';
  const listeners: PluginListenerHandle[] = [];

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = async (result: { answer?: string; error?: Error }) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timeoutId);
      await Promise.all(listeners.map((listener) => listener.remove().catch(() => undefined)));
      if (result.error) {
        reject(result.error);
      } else {
        resolve(result.answer ?? answer);
      }
    };
    const timeoutId = window.setTimeout(() => {
      void BlueLm.interrupt();
      void finish({ error: new Error('端侧生成超时，已停止本次回答') });
    }, 240_000);

    void Promise.all([
      BlueLm.addListener('token', (event) => {
        if (event.requestId !== requestId || !event.token) {
          return;
        }
        answer += event.token;
        onToken(event.token);
      }),
      BlueLm.addListener('complete', (event) => {
        if (event.requestId === requestId) {
          void finish({ answer });
        }
      }),
      BlueLm.addListener('error', (event) => {
        if (event.requestId === requestId) {
          if (
            (event.moderationStage === 'input' || event.moderationStage === 'output') &&
            (event.moderationResult === 1 || event.moderationResult === 2)
          ) {
            void finish({
              error: new BlueLmModerationError(
                event.moderationStage,
                event.moderationResult,
              ),
            });
            return;
          }
          void finish({
            error: new Error(event.message || `端侧生成失败${event.code ? ` (${event.code})` : ''}`),
          });
        }
      }),
    ])
      .then((handles) => {
        listeners.push(...handles);
        return BlueLm.generate({ prompt, moderationText, requestId });
      })
      .catch((error) => {
        void finish({
          error: error instanceof Error ? error : new Error('端侧生成启动失败'),
        });
      });
  });
};

export const interruptBlueLm = (): Promise<void> =>
  isBlueLmNativePlatform() ? BlueLm.interrupt() : Promise.resolve();
