import test from 'node:test';
import assert from 'node:assert/strict';
import { storeVerifiedFile, storageFailure } from '../src/server/fileStorage';

test('storage failure categories retain operation and status', () => {
  assert.deepEqual(storageFailure({ statusCode: '503' }, 'upload'), { category: 'STORAGE_UPLOAD_FAILED', operation: 'upload', status: 503 });
  assert.equal(storageFailure({ message: 'fetch timeout' }, 'download').category, 'STORAGE_TIMEOUT');
  assert.equal(storageFailure({ statusCode: 404 }, 'download').category, 'STORAGE_NOT_FOUND');
});
test('upload is verified against the stored binary', async () => {
  const bytes = Buffer.from('student document');
  let stored: Buffer = Buffer.alloc(0);
  const db = { storage: { from: () => ({
    upload: async (_path: string, data: Buffer) => { stored = data; return { error: null }; },
    download: async () => ({ data: new Blob([Uint8Array.from(stored)]), error: null })
  }) } };
  assert.equal(await storeVerifiedFile(db as any, 'private', 'file', bytes, 'text/plain'), null);
  stored = Buffer.from('different');
  db.storage.from = () => ({
    upload: async () => ({ error: null }),
    download: async () => ({ data: new Blob([Uint8Array.from(stored)]), error: null })
  }) as any;
  assert.equal((await storeVerifiedFile(db as any, 'private', 'file', bytes, 'text/plain'))?.category, 'STORAGE_FETCH_FAILED');
});


