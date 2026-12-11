import { buildMindSyncScript } from '../lib/mindSyncScript';
import { duringPodcastGeneration, podcastMode } from '../lib/podcastBackend';
import { useAppStore } from '../store/useAppStore';
import { readCachedDocuments } from './documentRepository';
import { getCachedAudioRecord, removeCachedAudio, saveLocalPodcast } from './audioCache';
import { synthesizePodcast } from './localPodcast';
import { getOrCreateDeviceUUID } from '../utils/device';
import type { AutoMindSyncTriggerRequest, AutoMindSyncTriggerResponse, MindSyncArchiveItem, MindSyncProgressPayload } from '../types/mindSync';

const prefix = 'desktop-mind-' + podcastMode + ':';
const key = () => 'pagesail.mind-sync.v1:' + getOrCreateDeviceUUID() + ':' + podcastMode;
let active: string | undefined;
export const isDesktopArchive = (id: string) => id.startsWith('desktop-mind-');
const read = (): MindSyncArchiveItem[] => JSON.parse(localStorage.getItem(key()) || '[]');
const write = (rows: MindSyncArchiveItem[]) => localStorage.setItem(key(), JSON.stringify(rows));
function save(item: MindSyncArchiveItem) {
  write([item,...read().filter(r => r.archive_id !== item.archive_id)].sort((a,b) => b.created_at.localeCompare(a.created_at)));
}
export async function desktopArchives() {
  const rows = read();
  for (const item of rows) {
    if (item.archive_id === active) continue;
    const previouslyMisclassified = item.status === 'failed' && item.duration_sec > 0
      && item.error_message === '本地生成中断或音频已移除，请重试。';
    if (item.status === 'pending' || item.status === 'ready' || previouslyMisclassified) {
      const record = await getCachedAudioRecord('mind_sync', item.archive_id);
      if (record && item.status === 'ready') continue;
      if (record) {
        Object.assign(item, { status: 'ready', duration_sec: record.durationSec, error_message: null });
      } else if (item.status === 'ready' || previouslyMisclassified) {
        Object.assign(item, { status: 'audio_removed', error_message: null });
      } else {
        Object.assign(item, { status: 'failed', error_message: '本地生成中断，请重试。' });
      }
      save(item);
    }
  }
  return read();
}
function start(item: MindSyncArchiveItem) {
  active = item.archive_id;
  const pref = useAppStore.getState().ttsPreferences;
  const transcript = item.script_text.split('\n').map((line,i) => ({
    id: 'mind-' + i, speaker: line.slice(0,4), text: line.slice(5), voice: i % 2 ? pref.hostB : pref.hostA,
    measuredTiming: true, startTime: 0, endTime: 0,
  }));
  void duringPodcastGeneration(async () => {
    try {
      const { blob, duration } = await synthesizePodcast(transcript, pref.speechRate, new AbortController().signal);
      await saveLocalPodcast(blob, { ownerId:item.archive_id, title:item.theme, theme:item.theme,
        scriptText:item.script_text, sourceDocIds:item.source_doc_ids, durationSec:duration, transcript }, 'mind_sync');
      save({...item,status:'ready',duration_sec:duration});
    } catch (e) {
      save({...item,status:'failed',error_message:e instanceof Error ? e.message : '合成失败，请重试。'});
    } finally { active = undefined; }
  });
  return item;
}
const documents = () => readCachedDocuments().filter(doc => doc.device_uuid === getOrCreateDeviceUUID()).sort((a,b) => (b.created_at || '').localeCompare(a.created_at || ''));
export async function triggerDesktopArchive(manual: boolean, limit = 5) {
  const source = documents().slice(0,limit);
  const docs = await Promise.all(source.map(d => useAppStore.getState().ensureDocumentDetail(d)));
  if (docs.some(d => !d)) throw new Error('本期部分文章尚未缓存正文，请先打开文章后重试。');
  if (active) return read().find(r => r.archive_id === active)!;
  const { theme, lines } = buildMindSyncScript(docs.filter(d => d !== null),manual);
  const item: MindSyncArchiveItem = { archive_id:prefix + crypto.randomUUID(), device_uuid:getOrCreateDeviceUUID(),
    theme, status:'pending', audio_url:'', script_text:lines.map((s,i) => (i % 2 ? '主持人B：' : '主持人A：') + s).join('\n'),
    source_doc_ids:source.map(d => d.id), progress_sec:0, duration_sec:0, created_at:new Date().toISOString() };
  save(item);
  return start(item);
}
export async function autoDesktopArchive(p: AutoMindSyncTriggerRequest): Promise<AutoMindSyncTriggerResponse> {
  const latest = (await desktopArchives())[0];
  const period = p.period_days ?? 7, minimum = p.min_new_docs ?? 2;
  const due = latest ? Date.parse(latest.created_at) + period * 86400000 : 0;
  const docs = documents(), added = docs.filter(d => !latest || (d.created_at || '') > latest.created_at).length;
  const reason = p.enabled === false ? 'disabled' : active ? 'pending_exists' : !docs.length ? 'no_documents'
    : Date.now() < due ? 'not_due' : added < minimum ? 'not_enough_new_docs' : p.dry_run ? 'dry_run' : 'triggered';
  return { status:reason === 'triggered' ? 'triggered' : 'skipped', reason, latest_archive_at:latest?.created_at,
    next_eligible_at:due ? new Date(due).toISOString() : null,new_doc_count:added,period_days:period,min_new_docs:minimum,
    archive:reason === 'triggered' ? await triggerDesktopArchive(false,p.max_source_docs ?? 5) : null };
}
export async function retryDesktopArchive(id: string) {
  const item = (await desktopArchives()).find(r => r.archive_id === id);
  if (!item || !['failed', 'audio_removed'].includes(item.status) || active) throw new Error('当前无法重试，请稍后再试。');
  const pending = {...item,status:'pending',error_message:null};
  save(pending);
  return start(pending);
}
export async function deleteDesktopArchive(id: string) {
  if (id === active) throw new Error('播客正在生成。');
  await removeCachedAudio('mind_sync',id);
  write(read().filter(r => r.archive_id !== id));
  return {archive_id:id,deleted:true,deleted_audio:false};
}
export function saveDesktopProgress(id: string, p: MindSyncProgressPayload) {
  const item = read().find(r => r.archive_id === id);
  if (item) save({...item,progress_sec:p.progress_sec,duration_sec:item.duration_sec || p.duration_sec || 0});
  return {archive_id:id,progress_sec:p.progress_sec,duration_sec:p.duration_sec || 0,updated_at:new Date().toISOString()};
}
