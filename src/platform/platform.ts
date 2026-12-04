/**
 * Everything that differs between the Tauri desktop app and the plain
 * browser (npm run dev) lives behind this one interface. Tests use
 * createMemoryPlatform().
 */
import type { FetchLike } from '../core/llm/client';
import { createIdbFs, createTauriFs, MemoryFs } from './fs';
import { StoryRepository } from './repository';

export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** True when keys are protected by the OS credential store. */
  readonly secure: boolean;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface Platform {
  kind: 'tauri' | 'browser' | 'memory';
  repo: StoryRepository;
  secrets: SecretStore;
  fetch: FetchLike;
  /** Save-as dialog. Resolves to the chosen file name, or null if cancelled. */
  saveFile(defaultName: string, contents: string, filters: FileFilter[]): Promise<string | null>;
  /** Open dialog. Resolves to the file, or null if cancelled. */
  openFile(filters: FileFilter[]): Promise<{ name: string; contents: string } | null>;
  openUrl(url: string): Promise<void>;
  windowsAccent(): Promise<string | null>;
  setNativeTheme(dark: boolean): Promise<void>;
  /** Registers a handler that must finish before the window closes (flush unsaved work). */
  onBeforeClose(handler: () => Promise<void>): () => void;
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const SECRET_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function createMemoryPlatform(
  fs = new MemoryFs(),
): Platform & { fs: MemoryFs; savedFiles: Map<string, string> } {
  const secrets = new Map<string, string>();
  const savedFiles = new Map<string, string>();
  return {
    kind: 'memory',
    fs,
    savedFiles,
    repo: new StoryRepository(fs),
    secrets: {
      secure: false,
      get: async (k) => secrets.get(k) ?? null,
      set: async (k, v) => void secrets.set(k, v),
      delete: async (k) => void secrets.delete(k),
    },
    fetch: () => Promise.reject(new Error('Network is disabled in the memory platform')),
    saveFile: async (name, contents) => {
      savedFiles.set(name, contents);
      return name;
    },
    openFile: async () => null,
    openUrl: async () => undefined,
    windowsAccent: async () => null,
    setNativeTheme: async () => undefined,
    onBeforeClose: () => () => undefined,
  };
}

async function createTauriPlatform(): Promise<Platform> {
  const [{ invoke }, http, { openUrl }, { getCurrentWindow }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/plugin-http'),
    import('@tauri-apps/plugin-opener'),
    import('@tauri-apps/api/window'),
  ]);
  const fs = await createTauriFs();
  const win = getCurrentWindow();
  const closeHandlers = new Set<() => Promise<void>>();
  let closing = false;
  // One native listener for the app's lifetime; handlers are added/removed in JS.
  void win.onCloseRequested(async (event) => {
    if (closing || closeHandlers.size === 0) return;
    event.preventDefault();
    closing = true;
    try {
      await Promise.allSettled([...closeHandlers].map((h) => h()));
    } finally {
      await win.destroy();
    }
  });
  return {
    kind: 'tauri',
    repo: new StoryRepository(fs),
    secrets: {
      secure: true,
      get: (key) => invoke<string | null>('secret_get', { key }),
      set: (key, value) => invoke('secret_set', { key, value }),
      delete: (key) => invoke('secret_delete', { key }),
    },
    fetch: http.fetch as FetchLike,
    saveFile: (defaultName, contents, filters) =>
      invoke<string | null>('save_text_file', { defaultName, contents, filters }),
    openFile: (filters) => invoke<{ name: string; contents: string } | null>('open_text_file', { filters }),
    openUrl: (url) => openUrl(url),
    windowsAccent: () => invoke<string | null>('windows_accent_color'),
    setNativeTheme: (dark) => win.setTheme(dark ? 'dark' : 'light'),
    onBeforeClose: (handler) => {
      closeHandlers.add(handler);
      return () => closeHandlers.delete(handler);
    },
  };
}

function browserDownload(name: string, contents: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke after the click has been processed so the download is not cancelled.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function browserPick(filters: FileFilter[]): Promise<{ name: string; contents: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = filters.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',');
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then(
        (contents) => resolve({ name: file.name, contents }),
        () => resolve(null),
      );
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

async function createBrowserPlatform(): Promise<Platform> {
  const fs = await createIdbFs();
  const prefix = 'branchloom.secret.';
  return {
    kind: 'browser',
    repo: new StoryRepository(fs),
    // Dev mode only: the browser has no OS keychain, so keys stay in this tab's sessionStorage.
    secrets: {
      secure: false,
      get: async (k) => (SECRET_KEY_RE.test(k) ? sessionStorage.getItem(prefix + k) : null),
      set: async (k, v) => sessionStorage.setItem(prefix + k, v),
      delete: async (k) => sessionStorage.removeItem(prefix + k),
    },
    fetch: (input, init) => window.fetch(input, init),
    saveFile: async (name, contents) => {
      browserDownload(name, contents);
      return name;
    },
    openFile: browserPick,
    openUrl: async (url) => void window.open(url, '_blank', 'noopener'),
    windowsAccent: async () => null,
    setNativeTheme: async () => undefined,
    onBeforeClose: (handler) => {
      const listener = () => void handler();
      window.addEventListener('pagehide', listener);
      return () => window.removeEventListener('pagehide', listener);
    },
  };
}

export async function createPlatform(): Promise<Platform> {
  return isTauri() ? createTauriPlatform() : createBrowserPlatform();
}
