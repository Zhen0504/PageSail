import { apiFetch } from './client';
import type {
  DocumentPodcastGeneratePayload,
  DocumentPodcastItem,
  DocumentPodcastProgressPayload,
  DocumentPodcastProgressResponse,
} from '../types/documentPodcast';

export const fetchLatestDocumentPodcast = (docId: string) =>
  apiFetch<DocumentPodcastItem>(`/api/v1/documents/${docId}/podcast/latest`);

export const generateDocumentPodcast = (
  docId: string,
  payload: DocumentPodcastGeneratePayload = {},
) =>
  apiFetch<DocumentPodcastItem>(`/api/v1/documents/${docId}/podcast/generate`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateDocumentPodcastProgress = (
  docId: string,
  podcastId: string,
  payload: DocumentPodcastProgressPayload,
  init?: RequestInit,
) =>
  apiFetch<DocumentPodcastProgressResponse>(
    `/api/v1/documents/${docId}/podcast/${podcastId}/progress`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
      ...init,
    },
  );
