import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export type StorageFailure = {
  category: 'STORAGE_UPLOAD_FAILED' | 'STORAGE_FETCH_FAILED' | 'STORAGE_NOT_FOUND' | 'STORAGE_PERMISSION_DENIED' | 'STORAGE_TIMEOUT';
  operation: 'upload' | 'verify' | 'download';
  status?: number;
};
export function storageFailure(error: unknown, operation: StorageFailure['operation']): StorageFailure {
  const e = error as { status?: number; statusCode?: number | string; message?: string; name?: string } | null;
  const status = Number(e?.statusCode || e?.status) || undefined;
  const category = status === 404 ? 'STORAGE_NOT_FOUND' : status === 401 || status === 403 ? 'STORAGE_PERMISSION_DENIED' :
    /timeout|timed out|abort/i.test(e?.message || '') ? 'STORAGE_TIMEOUT' :
    operation === 'upload' ? 'STORAGE_UPLOAD_FAILED' : 'STORAGE_FETCH_FAILED';
  return { category, operation, ...(status ? { status } : {}) };
}
export const fileDigest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Verify the canonical object before reporting a successful upload. */
export async function storeVerifiedFile(db: SupabaseClient, bucket: string, path: string, bytes: Buffer, mime: string):
  Promise<StorageFailure | null> {
  const expected = fileDigest(bytes);
  for (let attempt = 0; attempt < 3; attempt++) {
    let failure: StorageFailure | null = null;
    try {
      const upload = await db.storage.from(bucket).upload(path, bytes, { contentType: mime, upsert: false });
      // A lost upload response can still leave the object stored.
      if (upload.error) failure = storageFailure(upload.error, 'upload');
      const download = await db.storage.from(bucket).download(path);
      if (!download.error && download.data) {
        const actual = Buffer.from(await download.data.arrayBuffer());
        if (actual.length === bytes.length && fileDigest(actual) === expected) return null;
        return { category: 'STORAGE_FETCH_FAILED', operation: 'verify' };
      }
      if (!failure) failure = storageFailure(download.error, 'verify');
    } catch (error) { failure = storageFailure(error, 'upload'); }
    if (failure && (failure.category === 'STORAGE_PERMISSION_DENIED' ||
        (failure.status && failure.status < 500 && failure.status !== 429 && failure.status !== 409))) return failure;
    if (attempt === 2) return failure || { category: 'STORAGE_UPLOAD_FAILED', operation: 'upload' };
    await new Promise(resolve => setTimeout(resolve, 300 * 2 ** attempt + Math.random() * 150));
  }
  return { category: 'STORAGE_UPLOAD_FAILED', operation: 'upload' };
}
