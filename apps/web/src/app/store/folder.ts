import { del, get, set } from 'idb-keyval';

/** An opaque handle to a folder the person chose. Only this module and FsStore know what is inside. */
export type Folder = FileSystemDirectoryHandle;

const KEY = 'memigo:folder';

export const supportsFolders = (): boolean => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

/** How long the page waits for the browser's own storage before it carries on without it. A healthy browser answers in milliseconds. */
export const STORAGE_PATIENCE_MS = 1500;

/** The value of a promise, or `fallback` when it fails or has not answered in time. Storage that never answers must not freeze the page. */
export function withinTime<T>(work: Promise<T>, fallback: T, ms: number = STORAGE_PATIENCE_MS): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/** Remembering the folder is a convenience: if the browser cannot keep it, the page still works, it just asks again next time. */
export const rememberFolder = (handle: Folder): Promise<void> => withinTime(set(KEY, handle), undefined);

export const recallFolder = (): Promise<Folder | null> => withinTime(get<Folder>(KEY).then((h) => h ?? null), null);

export const forgetFolder = (): Promise<void> => del(KEY);

/** The text of the folder's path as the person typed it in "Connect your agent" (browsers never reveal it). */
const PATH_KEY = 'memigo:folder-path';
export async function recallFolderPath(): Promise<string> {
  try {
    return (await get<string>(PATH_KEY)) ?? '';
  } catch {
    return '';
  }
}
export const rememberFolderPath = (path: string): Promise<void> => set(PATH_KEY, path).catch(() => undefined);

export type FolderAccess = 'granted' | 'prompt' | 'denied';

export async function folderAccess(handle: Folder): Promise<FolderAccess> {
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

/** Must be called from a click: Chrome only shows the permission prompt for a user gesture. */
export async function requestFolderAccess(handle: Folder): Promise<boolean> {
  try {
    return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

/** Opens the system folder picker. Returns null if the person closes it. */
export async function pickFolder(): Promise<Folder | null> {
  try {
    return await window.showDirectoryPicker!({ id: 'memigo', mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

export function describePickerError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'SecurityError') {
    return "Your browser doesn't allow this folder (system folders and folders like Documents or Downloads are blocked). Create a new folder, for example \"Memigo\", and choose that one.";
  }
  return error instanceof Error ? error.message : 'The folder could not be opened.';
}
