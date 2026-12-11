import { Capacitor, registerPlugin } from '@capacitor/core';
import type { TtsSpeechRate } from './ttsPreferences';

const selected = import.meta.env?.VITE_PODCAST_BACKEND?.trim() || (Capacitor.getPlatform() === 'android' ? 'device' : 'server');
export const isTemporaryPodcast = selected === 'temporary' || selected === 'temporary-mock';
export const isDevicePodcast = selected === 'device';
export const isClientPodcast = isDevicePodcast || isTemporaryPodcast;
export const podcastMode = selected === 'temporary-mock' ? 'mock' : 'cloud';
export const podcastOwner = (docId: string) => isTemporaryPodcast ? 'tts-' + podcastMode + ':' + docId : docId;
export const describePodcast = (hostA: string, hostB: string) => isTemporaryPodcast
  ? (podcastMode === 'mock' ? '电脑替身 · 静音测试' : '电脑百炼 · OSS 音频') + `，主持人 A 使用 ${hostA}，主持人 B 使用 ${hostB}。`
  : '使用系统中文离线音色，在本机生成本篇对谈。';

const bridge = registerPlugin<{
  fetch(options: {base: string; mode: string; text?: string; voice?: string; rate?: TtsSpeechRate}): Promise<{file?: string}>;
}>('PodcastService');

export async function fetchPodcastLines(lines: {text: string; voice: string}[], rate: TtsSpeechRate, signal: AbortSignal) {
  const base = import.meta.env.VITE_PODCAST_TTS_BASE_URL?.trim().replace(/\/?$/, '/');
  if (!base) throw new Error('请配置电脑播客服务地址并重新构建。');
  const options = { base, mode: podcastMode };
  signal.throwIfAborted();
  await bridge.fetch(options);
  const files: string[] = [];
  for (const line of lines) {
    signal.throwIfAborted();
    const { file } = await bridge.fetch({ ...options, text: line.text, voice: line.voice, rate });
    if (!file) throw new Error('服务未返回音频。');
    files.push(file);
  }
  signal.throwIfAborted();
  return { files };
}
