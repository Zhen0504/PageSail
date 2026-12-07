import { apiFetch } from './client';

export type HealthResponse = {
  status: string;
  db_connected: boolean;
};

export const fetchHealth = () => apiFetch<HealthResponse>('/api/health');
