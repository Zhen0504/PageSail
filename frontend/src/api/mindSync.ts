import { listCachedAudioRecords } from '../offline/audioCache';
import { isTemporaryPodcast } from '../lib/podcastBackend';
import { autoDesktopArchive, deleteDesktopArchive, desktopArchives, isDesktopArchive, retryDesktopArchive, saveDesktopProgress, triggerDesktopArchive } from '../offline/desktopMindSync';
import { apiFetch } from './client';
import type {
  AutoMindSyncTriggerRequest,
  AutoMindSyncTriggerResponse,
  MindSyncArchiveItem,
  MindSyncDeleteResponse,
  MindSyncProgressPayload,
  MindSyncProgressResponse,
  MindSyncTriggerPayload,
} from '../types/mindSync';

export const triggerMindSync = (payload: MindSyncTriggerPayload = {}) =>
  isTemporaryPodcast ? triggerDesktopArchive(true) : apiFetch<MindSyncArchiveItem>('/api/v1/mind-sync/trigger', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const autoTriggerMindSyncIfNeeded = (payload: AutoMindSyncTriggerRequest = {}) =>
  isTemporaryPodcast ? autoDesktopArchive(payload) : apiFetch<AutoMindSyncTriggerResponse>('/api/v1/mind-sync/auto-trigger-if-needed', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchLatestMindSync = async () => {
  if (isTemporaryPodcast) {
    const [latest] = await desktopArchives();
    if (latest) return latest;
  }
  return apiFetch<MindSyncArchiveItem>('/api/v1/mind-sync/latest');
};

export const fetchMindSyncArchives = async (limit = 20, offset = 0) => {
  const local = isTemporaryPodcast ? await desktopArchives() : [];
  const page = local.slice(offset, offset + limit);
  if (page.length === limit) return page;
  const remoteOffset = Math.max(0, offset - local.length);
  try {
    const remote = await apiFetch<MindSyncArchiveItem[]>(
      `/api/v1/mind-sync/archives?limit=${limit - page.length}&offset=${remoteOffset}`,
    );
    return [...page, ...remote];
  } catch (error) {
    if (!local.length) throw error;

    const cached = (await listCachedAudioRecords('mind_sync')).filter(r => !isDesktopArchive(r.ownerId));
    return [...page, ...cached.slice(remoteOffset, remoteOffset + limit - page.length).map(r => ({
      archive_id:r.ownerId,device_uuid:'local-cache',theme:r.theme || r.title,status:'ready',audio_url:r.remoteUrl,
      script_text:r.scriptText || '',source_doc_ids:r.sourceDocIds || [],progress_sec:0,duration_sec:r.durationSec || 0,created_at:r.cachedAt,
    }))];
  }
};

export const retryMindSyncArchive = (archiveId: string, payload: MindSyncTriggerPayload = {}) =>
  isDesktopArchive(archiveId) ? retryDesktopArchive(archiveId) : apiFetch<MindSyncArchiveItem>(`/api/v1/mind-sync/${archiveId}/retry`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const deleteMindSyncArchive = (archiveId: string) =>
  isDesktopArchive(archiveId) ? deleteDesktopArchive(archiveId) : apiFetch<MindSyncDeleteResponse>(`/api/v1/mind-sync/${archiveId}`, {
    method: 'DELETE',
  });

export const updateMindSyncProgress = (
  archiveId: string,
  payload: MindSyncProgressPayload,
  init?: RequestInit,
) =>
  isDesktopArchive(archiveId) ? Promise.resolve(saveDesktopProgress(archiveId, payload)) : apiFetch<MindSyncProgressResponse>(`/api/v1/mind-sync/${archiveId}/progress`, {
    method: 'PUT',
    body: JSON.stringify(payload),
    ...init,
  });
