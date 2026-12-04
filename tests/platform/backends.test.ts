// @vitest-environment jsdom
/**
 * Platform backends. Tauri APIs are mocked, so these tests check that the
 * glue calls the right commands with the right arguments; the Rust side has
 * its own tests (cargo test).
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const tauriFetch = vi.fn();
const openUrl = vi.fn();
const setTheme = vi.fn().mockResolvedValue(undefined);
const destroy = vi.fn().mockResolvedValue(undefined);
let closeHandler: ((e: { preventDefault: () => void }) => Promise<void>) | null = null;
const files = new Map<string, string>();
const dirs = new Set<string>(['']);

vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: (...a: unknown[]) => tauriFetch(...a) }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: (...a: unknown[]) => openUrl(...a) }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTheme,
    destroy,
    onCloseRequested: async (h: typeof closeHandler) => {
      closeHandler = h;
      return () => undefined;
    },
  }),
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppData: 14 },
  exists: async (p: string) => files.has(p) || dirs.has(p),
  mkdir: async (p: string) => void dirs.add(p),
  readTextFile: async (p: string) => files.get(p)!,
  writeTextFile: async (p: string, d: string) => void files.set(p, d),
  rename: async (a: string, b: string) => {
    files.set(b, files.get(a)!);
    files.delete(a);
  },
  remove: async (p: string) => void files.delete(p),
  readDir: async (dir: string) =>
    [...files.keys()]
      .filter((k) => k.startsWith(dir + '/'))
      .map((k) => ({ name: k.slice(dir.length + 1), isFile: true, isDirectory: false, isSymlink: false })),
}));

import { createIdbFs, createTauriFs } from '../../src/platform/fs';
import { createPlatform, isTauri } from '../../src/platform/platform';
import { sampleStory } from '../helpers/story';

beforeEach(() => {
  files.clear();
  dirs.clear();
  dirs.add('');
  invoke.mockReset();
  closeHandler = null;
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  sessionStorage.clear();
});
afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe('Tauri file system', () => {
  it('reads, writes (creating folders), renames, lists and removes', async () => {
    const fs = await createTauriFs();
    expect(await fs.readText('stories/a.json')).toBeNull();
    await fs.writeText('stories/a.json', '1');
    expect(dirs.has('stories')).toBe(true);
    await fs.rename('stories/a.json', 'stories/b.json');
    expect(await fs.list('stories')).toEqual(['b.json']);
    expect(await fs.list('missing')).toEqual([]);
    await fs.remove('stories/b.json');
    await fs.remove('stories/b.json'); // removing twice is fine
    expect(await fs.readText('stories/b.json')).toBeNull();
    await expect(fs.writeText('../escape', 'x')).rejects.toThrow(/Unsafe/);
  });
});

describe('IndexedDB file system (browser dev mode)', () => {
  it('behaves like the other backends', async () => {
    const fs = await createIdbFs();
    await fs.writeText('stories/a.json', 'A');
    await fs.writeText('stories/sub/x.json', 'X');
    expect(await fs.readText('stories/a.json')).toBe('A');
    await fs.rename('stories/a.json', 'stories/b.json');
    expect(await fs.list('stories')).toEqual(['b.json']);
    await fs.remove('stories/b.json');
    expect(await fs.readText('stories/b.json')).toBeNull();
    await expect(fs.rename('nope', 'x')).rejects.toThrow(/No such file/);
    await expect(fs.readText('/abs')).rejects.toThrow(/Unsafe/);
  });
});

describe('Tauri platform', () => {
  async function tauriPlatform() {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    expect(isTauri()).toBe(true);
    return createPlatform();
  }

  it('routes secrets, dialogs and the accent colour through Rust commands', async () => {
    const p = await tauriPlatform();
    expect(p.kind).toBe('tauri');
    expect(p.secrets.secure).toBe(true);
    invoke.mockResolvedValueOnce('k');
    expect(await p.secrets.get('prov_1')).toBe('k');
    expect(invoke).toHaveBeenLastCalledWith('secret_get', { key: 'prov_1' });
    await p.secrets.set('prov_1', 'v');
    expect(invoke).toHaveBeenLastCalledWith('secret_set', { key: 'prov_1', value: 'v' });
    await p.secrets.delete('prov_1');
    expect(invoke).toHaveBeenLastCalledWith('secret_delete', { key: 'prov_1' });
    const filters = [{ name: 'Story', extensions: ['json'] }];
    await p.saveFile('a.json', '{}', filters);
    expect(invoke).toHaveBeenLastCalledWith('save_text_file', {
      defaultName: 'a.json',
      contents: '{}',
      filters,
    });
    await p.openFile(filters);
    expect(invoke).toHaveBeenLastCalledWith('open_text_file', { filters });
    await p.windowsAccent();
    expect(invoke).toHaveBeenLastCalledWith('windows_accent_color');
    await p.openUrl('https://example.com');
    expect(openUrl).toHaveBeenCalledWith('https://example.com');
    await p.setNativeTheme(true);
    expect(setTheme).toHaveBeenCalledWith('dark');
    expect(p.fetch).toBeTypeOf('function');
  });

  it('stores stories on disk through the repository', async () => {
    const p = await tauriPlatform();
    const { story } = sampleStory();
    await p.repo.save(story);
    expect(files.has(`stories/${story.id}.json`)).toBe(true);
    expect((await p.repo.list()).map((s) => s.id)).toEqual([story.id]);
  });

  it('flushes unsaved work before the window closes', async () => {
    const p = await tauriPlatform();
    const order: string[] = [];
    const off = p.onBeforeClose(async () => {
      await new Promise((r) => setTimeout(r, 5));
      order.push('saved');
    });
    const preventDefault = vi.fn();
    destroy.mockImplementationOnce(async () => void order.push('destroyed'));
    await closeHandler!({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(order).toEqual(['saved', 'destroyed']);
    off();
  });

  it('closes normally when nothing needs saving', async () => {
    await tauriPlatform();
    const preventDefault = vi.fn();
    await closeHandler!({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe('browser platform', () => {
  it('keeps keys in sessionStorage only and rejects odd key names', async () => {
    const p = await createPlatform();
    expect(p.kind).toBe('browser');
    expect(p.secrets.secure).toBe(false);
    await p.secrets.set('prov_1', 'k');
    expect(await p.secrets.get('prov_1')).toBe('k');
    expect(await p.secrets.get('../x')).toBeNull();
    await p.secrets.delete('prov_1');
    expect(await p.secrets.get('prov_1')).toBeNull();
    expect(await p.windowsAccent()).toBeNull();
    await p.setNativeTheme(true);
  });

  it('downloads exports and revokes the object URL afterwards', async () => {
    vi.useFakeTimers();
    const p = await createPlatform();
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    expect(await p.saveFile('story.json', '{}', [])).toBe('story.json');
    expect(click).toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
    vi.advanceTimersByTime(1500);
    expect(revoke).toHaveBeenCalledWith('blob:x');
    vi.useRealTimers();
  });

  it('opens files through a file input', async () => {
    const p = await createPlatform();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
      this: HTMLInputElement,
    ) {
      const file = new File(['hello'], 'a.twee');
      Object.defineProperty(this, 'files', { value: [file] });
      this.dispatchEvent(new Event('change'));
    });
    expect(await p.openFile([{ name: 'Twee', extensions: ['twee'] }])).toEqual({
      name: 'a.twee',
      contents: 'hello',
    });
    click.mockImplementation(function (this: HTMLInputElement) {
      this.dispatchEvent(new Event('cancel'));
    });
    expect(await p.openFile([])).toBeNull();
  });

  it('flushes on pagehide and unregisters cleanly', async () => {
    const p = await createPlatform();
    const handler = vi.fn().mockResolvedValue(undefined);
    const off = p.onBeforeClose(handler);
    window.dispatchEvent(new Event('pagehide'));
    expect(handler).toHaveBeenCalledTimes(1);
    off();
    window.dispatchEvent(new Event('pagehide'));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('opens links in a new tab without opener access', async () => {
    const p = await createPlatform();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await p.openUrl('https://example.com');
    expect(open).toHaveBeenCalledWith('https://example.com', '_blank', 'noopener');
  });
});
