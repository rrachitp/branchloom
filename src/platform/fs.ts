/**
 * Minimal file-system abstraction over the app's private data folder.
 * Implementations: Tauri (real disk), IndexedDB (browser dev mode), memory (tests).
 * Paths are relative, forward-slash, and never leave the data folder.
 */
export interface AppFs {
  readText(path: string): Promise<string | null>;
  writeText(path: string, data: string): Promise<void>;
  /** Moves `from` over `to`, replacing it. */
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** File names (not paths) directly inside `dir`. */
  list(dir: string): Promise<string[]>;
}

export function assertSafePath(path: string): void {
  if (
    !path ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').some((s) => s === '..' || s === '')
  ) {
    throw new Error(`Unsafe path: ${path}`);
  }
}

export class MemoryFs implements AppFs {
  readonly files = new Map<string, string>();
  /** Test hook: make the next write fail, to simulate a full disk or crash. */
  failNextWrite = false;

  async readText(path: string) {
    assertSafePath(path);
    return this.files.get(path) ?? null;
  }
  async writeText(path: string, data: string) {
    assertSafePath(path);
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error('Simulated write failure');
    }
    this.files.set(path, data);
  }
  async rename(from: string, to: string) {
    assertSafePath(from);
    assertSafePath(to);
    const v = this.files.get(from);
    if (v === undefined) throw new Error(`No such file: ${from}`);
    this.files.set(to, v);
    this.files.delete(from);
  }
  async remove(path: string) {
    assertSafePath(path);
    this.files.delete(path);
  }
  async list(dir: string) {
    const prefix = dir ? `${dir}/` : '';
    return [...this.files.keys()]
      .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
      .map((k) => k.slice(prefix.length));
  }
}

/** Browser fallback (npm run dev without Tauri) backed by IndexedDB. */
export async function createIdbFs(): Promise<AppFs> {
  const idb = await import('idb-keyval');
  const store = idb.createStore('branchloom', 'files');
  return {
    async readText(path) {
      assertSafePath(path);
      return (await idb.get<string>(path, store)) ?? null;
    },
    async writeText(path, data) {
      assertSafePath(path);
      await idb.set(path, data, store);
    },
    async rename(from, to) {
      assertSafePath(from);
      assertSafePath(to);
      const v = await idb.get<string>(from, store);
      if (v === undefined) throw new Error(`No such file: ${from}`);
      await idb.setMany([[to, v]], store);
      await idb.del(from, store);
    },
    async remove(path) {
      assertSafePath(path);
      await idb.del(path, store);
    },
    async list(dir) {
      const prefix = dir ? `${dir}/` : '';
      const keys = (await idb.keys(store)).map(String);
      return keys
        .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map((k) => k.slice(prefix.length));
    },
  };
}

/** Real disk inside the OS app-data folder (e.g. %APPDATA%\dev.rrachitp.branchloom). */
export async function createTauriFs(): Promise<AppFs> {
  const fs = await import('@tauri-apps/plugin-fs');
  const base = { baseDir: fs.BaseDirectory.AppData };
  const ensureDir = async (path: string) => {
    const dir = path.split('/').slice(0, -1).join('/');
    if (dir && !(await fs.exists(dir, base))) await fs.mkdir(dir, { ...base, recursive: true });
  };
  if (!(await fs.exists('', base))) await fs.mkdir('', { ...base, recursive: true });
  return {
    async readText(path) {
      assertSafePath(path);
      if (!(await fs.exists(path, base))) return null;
      return fs.readTextFile(path, base);
    },
    async writeText(path, data) {
      assertSafePath(path);
      await ensureDir(path);
      await fs.writeTextFile(path, data, base);
    },
    async rename(from, to) {
      assertSafePath(from);
      assertSafePath(to);
      await fs.rename(from, to, {
        oldPathBaseDir: fs.BaseDirectory.AppData,
        newPathBaseDir: fs.BaseDirectory.AppData,
      });
    },
    async remove(path) {
      assertSafePath(path);
      if (await fs.exists(path, base)) await fs.remove(path, base);
    },
    async list(dir) {
      if (!(await fs.exists(dir, base))) return [];
      return (await fs.readDir(dir, base)).filter((e) => e.isFile).map((e) => e.name);
    },
  };
}
