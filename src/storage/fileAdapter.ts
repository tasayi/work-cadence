export interface MinimalFileWritable {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface MinimalFileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<MinimalFileWritable>;
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (opts?: {
    multiple?: boolean;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<MinimalFileHandle[]>;
  showSaveFilePicker?: (opts?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<MinimalFileHandle>;
}

const WPT_FILE_TYPES = [
  {
    description: 'workPlanntrack Encrypted Data (*.wpt)',
    accept: { 'application/json': ['.wpt'] },
  },
];

export function hasFileSystemAccess(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as PickerWindow;
  return typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function';
}

export async function pickOpenWptFile(): Promise<{
  text: string;
  name: string;
  handle: MinimalFileHandle | null;
} | null> {
  if (hasFileSystemAccess()) {
    const w = window as PickerWindow;
    try {
      const [handle] = await w.showOpenFilePicker!({ multiple: false, types: WPT_FILE_TYPES });
      if (!handle) return null;
      const file = await handle.getFile();
      const text = await file.text();
      return { text, name: handle.name, handle };
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return null;
      throw err;
    }
  }
  return pickFileViaInput();
}

export async function pickSaveWptHandle(
  suggestedName = 'workplan.wpt',
): Promise<MinimalFileHandle | null> {
  if (!hasFileSystemAccess()) return null;
  const w = window as PickerWindow;
  try {
    return await w.showSaveFilePicker!({ suggestedName, types: WPT_FILE_TYPES });
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') return null;
    throw err;
  }
}

export async function writeToFileHandle(
  handle: MinimalFileHandle,
  contents: string,
  requestIfNeeded = true,
): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        if (!requestIfNeeded || !handle.requestPermission) return false;
        const next = await handle.requestPermission({ mode: 'readwrite' });
        if (next !== 'granted') return false;
      }
    }
    const writable = await handle.createWritable();
    await writable.write(contents);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function readFromFileHandle(handle: MinimalFileHandle): Promise<string | null> {
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'read' });
      if (state !== 'granted' && handle.requestPermission) {
        const next = await handle.requestPermission({ mode: 'read' });
        if (next !== 'granted') return null;
      } else if (state !== 'granted') {
        return null;
      }
    }
    const file = await handle.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

export function triggerFileDownload(filename: string, contents: string, mime = 'application/json') {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickFileViaInput(): Promise<{ text: string; name: string; handle: null } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.wpt,.json,application/json';
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      const text = await file.text();
      resolve({ text, name: file.name, handle: null });
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    document.body.appendChild(input);
    input.click();
  });
}
