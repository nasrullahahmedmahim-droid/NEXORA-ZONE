export interface LocalSmartBoard {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  elements: any[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
}
export interface LocalCloudDraft extends LocalSmartBoard { cloudId: string }

const DATABASE = 'nexora-smart-board';
const STORE = 'boards';
const CLOUD_STORE = 'cloudDrafts';
const FALLBACK_KEY = 'nexora_smart_board_local_v1';
const CLOUD_FALLBACK_KEY = 'nexora_smart_board_cloud_drafts_v1';
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB is unavailable.'));
  if (!databasePromise) databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
      if (!request.result.objectStoreNames.contains(CLOUD_STORE)) request.result.createObjectStore(CLOUD_STORE, { keyPath: 'cloudId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local board storage.'));
  });
  return databasePromise;
}

function fallbackBoards(): LocalSmartBoard[] {
  try { return JSON.parse(localStorage.getItem(FALLBACK_KEY) || '[]') as LocalSmartBoard[]; } catch { return []; }
}

function saveFallback(board: LocalSmartBoard): void {
  const boards = fallbackBoards().filter((item) => item.id !== board.id);
  localStorage.setItem(FALLBACK_KEY, JSON.stringify([board, ...boards]));
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Local board storage failed.'));
  });
}

export const smartBoardLocal = {
  async list(): Promise<LocalSmartBoard[]> {
    try {
      const db = await openDatabase();
      const rows = await requestResult(db.transaction(STORE, 'readonly').objectStore(STORE).getAll()) as LocalSmartBoard[];
      return rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    } catch { return fallbackBoards().sort((a, b) => b.updated_at.localeCompare(a.updated_at)); }
  },

  async get(id: string): Promise<LocalSmartBoard | undefined> {
    try {
      const db = await openDatabase();
      return await requestResult(db.transaction(STORE, 'readonly').objectStore(STORE).get(id)) as LocalSmartBoard | undefined;
    } catch { return fallbackBoards().find((board) => board.id === id); }
  },

  async save(board: LocalSmartBoard): Promise<void> {
    try {
      const db = await openDatabase();
      await requestResult(db.transaction(STORE, 'readwrite').objectStore(STORE).put(board));
    } catch { saveFallback(board); }
  },

  async create(title = 'Untitled board'): Promise<LocalSmartBoard> {
    const now = new Date().toISOString();
    const board: LocalSmartBoard = {
      id: crypto.randomUUID(), title, created_at: now, updated_at: now,
      elements: [], appState: { viewBackgroundColor: '#ffffff', gridSize: null }, files: {}
    };
    await this.save(board);
    return board;
  },

  async rename(id: string, title: string): Promise<LocalSmartBoard> {
    const board = await this.get(id);
    if (!board) throw new Error('This local board could not be found.');
    const updated = { ...board, title: title.trim().slice(0, 120) || 'Untitled board', updated_at: new Date().toISOString() };
    await this.save(updated);
    return updated;
  },

  async duplicate(id: string): Promise<LocalSmartBoard> {
    const board = await this.get(id);
    if (!board) throw new Error('This local board could not be found.');
    const now = new Date().toISOString();
    const copy = { ...board, id: crypto.randomUUID(), title: `${board.title} copy`, created_at: now, updated_at: now };
    await this.save(copy);
    return copy;
  },

  async delete(id: string): Promise<void> {
    try {
      const db = await openDatabase();
      await requestResult(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id));
    } catch {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(fallbackBoards().filter((board) => board.id !== id)));
    }
  },

  async getCloudDraft(cloudId: string): Promise<LocalCloudDraft | undefined> {
    try {
      const db = await openDatabase();
      return await requestResult(db.transaction(CLOUD_STORE, 'readonly').objectStore(CLOUD_STORE).get(cloudId)) as LocalCloudDraft | undefined;
    } catch {
      try { return (JSON.parse(localStorage.getItem(CLOUD_FALLBACK_KEY) || '{}') as Record<string, LocalCloudDraft>)[cloudId]; } catch { return undefined; }
    }
  },

  async saveCloudDraft(draft: LocalCloudDraft): Promise<void> {
    try {
      const db = await openDatabase();
      await requestResult(db.transaction(CLOUD_STORE, 'readwrite').objectStore(CLOUD_STORE).put(draft));
    } catch {
      let drafts: Record<string, LocalCloudDraft> = {};
      try { drafts = JSON.parse(localStorage.getItem(CLOUD_FALLBACK_KEY) || '{}') as Record<string, LocalCloudDraft>; } catch {}
      drafts[draft.cloudId] = draft;
      localStorage.setItem(CLOUD_FALLBACK_KEY, JSON.stringify(drafts));
    }
  }
};
