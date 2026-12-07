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
  apiFetch<MindSyncArchiveItem>('/api/v1/mind-sync/trigger', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const autoTriggerMindSyncIfNeeded = (payload: AutoMindSyncTriggerRequest = {}) =>
  apiFetch<AutoMindSyncTriggerResponse>('/api/v1/mind-sync/auto-trigger-if-needed', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchLatestMindSync = () =>
  apiFetch<MindSyncArchiveItem>('/api/v1/mind-sync/latest');

export const fetchMindSyncArchives = (limit = 20, offset = 0) =>
  apiFetch<MindSyncArchiveItem[]>(
    `/api/v1/mind-sync/archives?limit=${limit}&offset=${offset}`,
  );

export const retryMindSyncArchive = (archiveId: string, payload: MindSyncTriggerPayload = {}) =>
  apiFetch<MindSyncArchiveItem>(`/api/v1/mind-sync/${archiveId}/retry`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const deleteMindSyncArchive = (archiveId: string) =>
  apiFetch<MindSyncDeleteResponse>(`/api/v1/mind-sync/${archiveId}`, {
    method: 'DELETE',
  });

export const updateMindSyncProgress = (
  archiveId: string,
  payload: MindSyncProgressPayload,
  init?: RequestInit,
) =>
  apiFetch<MindSyncProgressResponse>(`/api/v1/mind-sync/${archiveId}/progress`, {
    method: 'PUT',
    body: JSON.stringify(payload),
    ...init,
  });
