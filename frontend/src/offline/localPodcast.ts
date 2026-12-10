import { Capacitor, registerPlugin } from '@capacitor/core';
import type { TtsSpeechRate } from '../lib/ttsPreferences';
import { saveLocalPodcast } from './audioCache';

const plugin = registerPlugin<{
  synthesize(options: { lines: string[]; rate: TtsSpeechRate }): Promise<{ files: string[] }>;
}>('LocalPodcast');

export const supportsLocalPodcast = () => Capacitor.getPlatform() === 'android';

function readWave(encoded: string) {
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('系统返回的音频格式无法播放。');
  let rate = 0;
  let channels = 0;
  for (let p = 12; p + 8 <= bytes.length;) {
    const length = view.getUint32(p + 4, true);
    const start = p + 8;
    if (start + length > bytes.length) break;
    if (tag(p) === 'fmt ' && length >= 16 && view.getUint16(start, true) === 1 && view.getUint16(start + 14, true) === 16) {
      channels = view.getUint16(start + 2, true);
      rate = view.getUint32(start + 4, true);
    }
    if (tag(p) === 'data' && rate && channels && length > 0 && length % (channels * 2) === 0) {
      return { rate, channels, data: bytes.slice(start, start + length), duration: length / (rate * channels * 2) };
    }
    p = start + length + length % 2;
  }
  throw new Error('系统未返回完整的 PCM 音频，请检查中文离线语音包。');
}

export async function generateLocalPodcast(docId: string, title: string, blocks: { id: string; kind: string; plainText: string }[], rate: TtsSpeechRate) {
  const readable = blocks.map((b, index) => ({ ...b, index })).filter(b => b.plainText.trim());
  const prose = readable.filter(block => block.kind !== 'heading' && block.kind !== 'code');
  const paragraphs = prose.length ? prose : readable;
  if (!paragraphs.length) throw new Error('请先缓存完整正文，再生成伴读播客。');
  const last = paragraphs.length - 1;
  const prompts = [
    (s: string) => `今天聊聊《${title.slice(0, 36)}》。开头提到，${s}。`,
    (s: string) => `这里还有一句值得留意。原文写道，${s}。`,
    (s: string) => `读到这里，可以和前面的话对照一下。文中说，${s}。`,
    (s: string) => `最后再听听这句话，${s}。带着它回到原文，你会怎样理解这一段？`,
  ];
  const transcript = [0, Math.min(1, last), Math.floor(paragraphs.length / 2), last].map((position, i) => {
    const block = paragraphs[position];
    const sentence = block.plainText.trim().split(/[。！？\n]/u).find(Boolean) || block.plainText;
    return { id: `chunk-${i + 1}`, speaker: i % 2 ? '主持人B' : '主持人A', text: prompts[i](sentence.slice(0, 104)),
      source_doc_id: docId, source_paragraph_id: block.id, source_paragraph_index: block.index, startTime: 0, endTime: 0 };
  });
  const { files } = await plugin.synthesize({ lines: transcript.map(chunk => chunk.text), rate });
  if (files.length !== transcript.length) throw new Error('部分台词缺少音频，请重试。');
  const waves = files.map(readWave);
  const { channels, rate: sampleRate } = waves[0];
  let duration = 0;
  let size = 0;
  waves.forEach((wave, index) => {
    if (wave.channels !== channels || wave.rate !== sampleRate) throw new Error('语音引擎返回的采样格式不一致。');
    transcript[index].startTime = duration;
    duration += wave.duration;
    transcript[index].endTime = duration;
    size += wave.data.length;
  });
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const tag = (offset: number, value: string) => new Uint8Array(header).set(new TextEncoder().encode(value), offset);
  tag(0, 'RIFF');
  view.setUint32(4, size + 36, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, size, true);
  const blob = new Blob([header, ...waves.map(w => w.data)], { type: 'audio/wav' });
  await saveLocalPodcast(blob, { ownerId: docId, title, theme: `单篇伴读：${title}`, transcript, durationSec: duration,
    scriptText: transcript.map(t => `${t.speaker}：${t.text}`).join('\n') });
}
