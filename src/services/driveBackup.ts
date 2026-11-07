import { supabase } from './supabase';
import { storageService } from './storage';

export interface DriveBackupStatus {
  configured: boolean;
  connected: boolean;
  email?: string;
  connectedAt?: string;
  reason?: string;
}

async function currentSession() {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

async function accessToken(): Promise<string> {
  const session = await currentSession();
  if (!session?.access_token) throw new Error('Sign in to NEXORA before connecting Google Drive.');
  return session.access_token;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await accessToken();
  const response = await fetch(path, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Google Drive request failed (${response.status}).`);
  return data as T;
}

export const driveBackupService = {
  status(): Promise<DriveBackupStatus> {
    return request('/api/drive/status');
  },

  async connect(): Promise<void> {
    const { authorizationUrl } = await request<{ authorizationUrl: string }>('/api/drive/authorize', {
      method: 'POST', body: JSON.stringify({})
    });
    window.location.assign(authorizationUrl);
  },

  disconnect(): Promise<{ disconnected: boolean }> {
    return request('/api/drive/disconnect', { method: 'POST', body: JSON.stringify({}) });
  },

  async backup(): Promise<{ updated: string[]; unchanged: string[]; backedUpAt: string }> {
    const session = await currentSession();
    if (!session?.user?.id) throw new Error('Sign in to NEXORA before backing up.');
    return request('/api/drive/backup', {
      method: 'POST', body: JSON.stringify({ snapshot: storageService.getBackupSnapshot(session.user.id) })
    });
  },

  restore(): Promise<{ snapshot: Record<string, any>; backedUpAt?: string }> {
    return request('/api/drive/restore');
  }
};
