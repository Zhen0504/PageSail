import { Capacitor, registerPlugin } from '@capacitor/core';
import { podcastVoices, type TtsSpeechRate } from './ttsPreferences';

const storageKey = 'pagesail.podcast.service.v1';
type Profile = { kind: 'independent' | 'server'; base: string; mode: string; instance: string };
function readProfile(): Profile | null {
  try { return JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { return null; }
}
export const profile = readProfile();
const historyKey = storageKey + '.verified';
export function verifiedServices(): Profile[] {
  try { return JSON.parse(localStorage.getItem(historyKey) || '[]'); } catch { return []; }
}
export function useVerifiedService(base: string) {
  requireIdle();
  const saved = verifiedServices().find(item => item.base === base);
  if (!saved) throw new Error('未找到已验证服务。');
  localStorage.setItem(storageKey, JSON.stringify(saved));
  window.location.reload();
}
export const defaultBase = import.meta.env?.VITE_PODCAST_TTS_BASE_URL?.trim().replace(/\/?$/, '/') || '';
const buildMode = import.meta.env?.VITE_PODCAST_BACKEND?.trim() || (Capacitor.getPlatform() === 'android' ? 'device' : 'server');
const selected = profile?.kind === 'server' ? 'server' : profile?.kind === 'independent'
  ? (profile.mode === 'mock' ? 'temporary-mock' : 'temporary') : buildMode;
export const isTemporaryPodcast = selected === 'temporary' || selected === 'temporary-mock';
export const isDevicePodcast = selected === 'device';
export const isClientPodcast = isDevicePodcast || isTemporaryPodcast;
export const podcastMode = selected === 'temporary-mock' ? 'mock' : 'cloud';
export const podcastOwner = (docId: string) => isTemporaryPodcast ? 'tts-' + podcastMode + ':' + (profile?.kind === 'independent' && profile.base !== defaultBase ? encodeURIComponent(profile.base) + ':' : '') + docId : docId;
function hostName(id: string) {
  const voice = podcastVoices.find(v => v.id === id);
  return voice ? `${voice.name}（${voice.id}）` : id;
}

export function describePodcast(hostA: string, hostB: string) {
  if (!isTemporaryPodcast) return '使用系统中文离线音色，在本机生成本篇对谈。';
  const hosts = `${hostName(hostA)}和${hostName(hostB)}`;
  return podcastMode === 'mock'
    ? `本次为静音测试，主持人是${hosts}。`
    : `${hosts}将一起为你解读这篇文章。`;
}

const bridge = registerPlugin<{
  fetch(options: {base: string; mode: string; text?: string; voice?: string; rate?: TtsSpeechRate; code?: string; saveCode?: boolean}): Promise<{file?: string; mode: string; instance: string}>;
}>('PodcastService');

let pending = 0;
export async function duringPodcastGeneration<T>(work: () => Promise<T>): Promise<T> {
  pending++;
  try { return await work(); } finally { pending--; }
}
function requireIdle() {
  if (pending) throw new Error('播客正在生成，请完成后再切换服务。');
}
export async function configurePodcast(kind: 'default' | 'server' | 'independent', address: string, code: string) {
  requireIdle();
  let next: Profile | null = null;
  if (kind === 'independent') {
    const url = new URL(address.trim());
    if (url.username || url.password || url.search || url.hash || !['http:', 'https:'].includes(url.protocol))
      throw new Error('请填写完整的 HTTPS 服务地址。');
    const base = url.href.replace(/\/?$/, '/');
    const health = await bridge.fetch({ base, mode: 'auto', code: code.trim(), saveCode: true });
    next = { kind, base, mode: health.mode, instance: health.instance };
  } else if (kind === 'server') {
    next = { kind, base: '', mode: '', instance: '' };
  }
  requireIdle();
  if (next?.kind === 'independent') {
    const saved = verifiedServices().filter(item => item.base !== next.base);
    localStorage.setItem(historyKey, JSON.stringify([next, ...saved]));
  }
  if (next) localStorage.setItem(storageKey, JSON.stringify(next)); else localStorage.removeItem(storageKey);
  window.location.reload();
}

export async function fetchPodcastLines(lines: {text: string; voice: string}[], rate: TtsSpeechRate, signal: AbortSignal) {

  const base = profile?.base || defaultBase;
  if (!base) throw new Error('请在偏好设置中配置播客服务地址。');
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
