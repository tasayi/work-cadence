const DB_NAME = 'workPlanntrackDB';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

export const KEY_ENCRYPTED_BUFFER = 'encryptedBuffer';
export const KEY_FILE_HANDLE = 'fileHandle';
export const KEY_FILE_NAME = 'fileName';

const memoryFallback = new Map<string, unknown>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) {
    return (memoryFallback.get(key) as T | undefined) ?? null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve((memoryFallback.get(key) as T | undefined) ?? null);
    } catch {
      resolve((memoryFallback.get(key) as T | undefined) ?? null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  memoryFallback.set(key, value);
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  memoryFallback.delete(key);
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveEncryptedBuffer(bytes: Uint8Array): Promise<void> {
  await idbSet(KEY_ENCRYPTED_BUFFER, bytes);
}

export async function loadEncryptedBuffer(): Promise<Uint8Array | null> {
  const value = await idbGet<Uint8Array | ArrayBuffer | string>(KEY_ENCRYPTED_BUFFER);
  if (!value) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (typeof value === 'string') return new TextEncoder().encode(value);
  return null;
}

export async function clearEncryptedBuffer(): Promise<void> {
  await idbDelete(KEY_ENCRYPTED_BUFFER);
}

export async function saveStoredFileHandle(handle: unknown, name: string): Promise<void> {
  await idbSet(KEY_FILE_HANDLE, handle);
  await idbSet(KEY_FILE_NAME, name);
}

export async function loadStoredFileHandle(): Promise<{ handle: unknown; name: string } | null> {
  const handle = await idbGet<unknown>(KEY_FILE_HANDLE);
  const name = await idbGet<string>(KEY_FILE_NAME);
  if (!handle || !name) return null;
  return { handle, name };
}

export async function clearStoredFileHandle(): Promise<void> {
  await idbDelete(KEY_FILE_HANDLE);
  await idbDelete(KEY_FILE_NAME);
}
