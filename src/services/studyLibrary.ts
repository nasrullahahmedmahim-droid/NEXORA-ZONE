import { supabase } from './supabase';

export type StudyMaterialStatus = 'queued' | 'uploading' | 'saved' | 'history_only' | 'failed' | 'disconnected' | 'local_only';
export interface StudyMaterial {
  id: string; title: string; subject?: string; category: string; description: string;
  mime_type: string; file_name: string; drive_file_id?: string; drive_web_view_link?: string;
  content_size?: number; status: StudyMaterialStatus; last_error?: string; created_at: string; updated_at: string;
  content?: string;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!supabase) throw new Error('Sign in to NEXORA to use your Study Library.');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Sign in to NEXORA to save study materials.');
  const response = await fetch(path, { ...init, headers: {
    Authorization: `Bearer ${session.access_token}`,
    ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers
  } });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) throw new Error('Study Library service is not available on the running NEXORA server. Restart the updated server, then try again.');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Study Library request failed (${response.status}).`), { code: data.code, status: response.status });
  return data as T;
}

export const studyLibraryService = {
  list(query = '', category = '', offset = 0) {
    const params = new URLSearchParams({ q: query, category, offset: String(offset), limit: '30' });
    return request<{ materials: StudyMaterial[]; nextOffset: number | null }>(`/api/study-materials?${params}`).then((result) => {
      if (!Array.isArray(result.materials)) throw new Error('Study Library returned an invalid response. Apply the Study Library database migration and restart NEXORA.');
      return { materials: result.materials, nextOffset: typeof result.nextOffset === 'number' ? result.nextOffset : null };
    });
  },
  save(input: { idempotencyKey: string; title: string; subject?: string; category: string; description: string; fileName: string; mimeType: string; content: string; allowHistoryRetry?: boolean; }) {
    return request<{ material: StudyMaterial }>(`/api/study-materials`, { method: 'POST', body: JSON.stringify(input) }).then((result) => {
      if (!result.material) throw new Error('Google Drive did not confirm this save. The material is not marked as saved.');
      return result;
    });
  },
  saveHistory(input: { id: string; description: string }) {
    return request<{ material: StudyMaterial }>(`/api/study-materials/${encodeURIComponent(input.id)}/history-only`, { method: 'POST', body: JSON.stringify({ description: input.description }) });
  },
  open(id: string) { return request<{ content: string; material: StudyMaterial }>(`/api/study-materials/${encodeURIComponent(id)}/content`); },
  update(id: string, content: string) { return request<{ material: StudyMaterial }>(`/api/study-materials/${encodeURIComponent(id)}/content`, { method: 'PUT', body: JSON.stringify({ content }) }); },
  remove(id: string) { return request<{ deleted: boolean }>(`/api/study-materials/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
};

export function downloadStudyMaterial(fileName: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = fileName; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
