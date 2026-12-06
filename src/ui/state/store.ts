/**
 * Application state (zustand).
 *
 * - The open story is immutable; every edit goes through `edit()`, which
 *   records undo history (bounded) and schedules an autosave.
 * - Saves are serialized through one promise chain, so two writes of the
 *   same file can never interleave.
 * - Timers are module-level and always cleared before being replaced.
 */
import { create } from 'zustand';
import { parseStory } from '../../core/io/json';
import { summarize, type Story, type StorySummary } from '../../core/model';
import { createStory, duplicateStory, type NewStoryOptions } from '../../core/ops';
import type { Platform } from '../../platform/platform';
import { defaultSettings, parseSettings, type Settings } from './settings';

export const MAX_UNDO = 100;
export const AUTOSAVE_DELAY_MS = 700;
export const COALESCE_MS = 1200;
export const TOAST_MS = 4500;

export type PageId = 'library' | 'story' | 'map' | 'codex' | 'play' | 'settings';
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
}

export interface EditOptions {
  /** Consecutive edits with the same key within COALESCE_MS become one undo step (e.g. typing). */
  coalesceKey?: string;
}

interface AppState {
  platform: Platform | null;
  settings: Settings;
  library: StorySummary[];
  story: Story | null;
  past: Story[];
  future: Story[];
  saveState: SaveState;
  saveError: string | null;
  selectedPassageId: string | null;
  page: PageId;
  toasts: Toast[];
  /** Passage to start Play mode from (set by "Play from here"). */
  playFrom: string | null;
  /** Search dialog visibility (W5). */
  searchOpen: boolean;
  /** Codex entry to open when the Codex page is shown (from search results). */
  focusCodexId: string | null;

  init(platform: Platform): Promise<void>;
  refreshLibrary(): Promise<void>;
  openStory(id: string): Promise<boolean>;
  closeStory(): Promise<void>;
  newStory(opts: NewStoryOptions): Promise<Story>;
  importStory(story: Story): Promise<Story>;
  duplicate(id: string): Promise<void>;
  deleteStory(id: string): Promise<void>;
  edit(fn: (s: Story) => Story, opts?: EditOptions): void;
  undo(): void;
  redo(): void;
  saveNow(): Promise<void>;
  select(passageId: string | null): void;
  navigate(page: PageId): void;
  setPlayFrom(passageId: string | null): void;
  setSearchOpen(open: boolean): void;
  focusCodex(entryId: string | null): void;
  toast(message: string, kind?: Toast['kind']): void;
  dismissToast(id: number): void;
  updateSettings(fn: (s: Settings) => Settings): void;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let settingsTimer: ReturnType<typeof setTimeout> | undefined;
let saveChain: Promise<void> = Promise.resolve();
let lastCoalesce: { key: string; at: number } | null = null;
let toastSeq = 0;
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const useApp = create<AppState>()((set, get) => {
  /** Writes the current story; queued so saves never overlap. */
  const persist = (): Promise<void> => {
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    saveChain = saveChain.then(async () => {
      const { platform, story, saveState } = get();
      if (!platform || !story || saveState === 'saved') return;
      set({ saveState: 'saving' });
      try {
        await platform.repo.save(story);
        // Only mark saved if nothing changed while we were writing.
        if (get().story === story) set({ saveState: 'saved', saveError: null });
        else set({ saveState: 'dirty' });
        const summary = summarize(story);
        set((st) => ({ library: [summary, ...st.library.filter((x) => x.id !== story.id)] }));
      } catch (e) {
        set({ saveState: 'error', saveError: errorMessage(e) });
      }
    });
    return saveChain;
  };

  const scheduleSave = () => {
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      void persist();
    }, AUTOSAVE_DELAY_MS);
  };

  const persistSettings = () => {
    if (settingsTimer !== undefined) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      settingsTimer = undefined;
      const { platform, settings } = get();
      platform?.repo
        .writeSettings(settings)
        .catch((e) => get().toast(`Could not save settings: ${errorMessage(e)}`, 'error'));
    }, 300);
  };

  const openLoaded = (story: Story) => {
    lastCoalesce = null;
    set({
      story,
      past: [],
      future: [],
      saveState: 'saved',
      saveError: null,
      selectedPassageId: story.startPassageId,
      playFrom: null,
    });
  };

  return {
    platform: null,
    settings: defaultSettings(),
    library: [],
    story: null,
    past: [],
    future: [],
    saveState: 'saved',
    saveError: null,
    selectedPassageId: null,
    page: 'library',
    toasts: [],
    playFrom: null,
    searchOpen: false,
    focusCodexId: null,

    async init(platform) {
      set({ platform });
      try {
        set({ settings: parseSettings(await platform.repo.readSettings()) });
      } catch (e) {
        get().toast(`Settings could not be read, defaults are used: ${errorMessage(e)}`, 'error');
      }
      await get().refreshLibrary();
    },

    async refreshLibrary() {
      const { platform } = get();
      if (!platform) return;
      try {
        set({ library: await platform.repo.list() });
      } catch (e) {
        get().toast(`Could not read your stories: ${errorMessage(e)}`, 'error');
      }
    },

    async openStory(id) {
      const { platform } = get();
      if (!platform) return false;
      await get().closeStory();
      try {
        const { story, recoveredFromBackup } = await platform.repo.load(id);
        openLoaded(story);
        if (recoveredFromBackup) {
          get().toast(
            'The story file was damaged, so the last backup was opened. Recent edits may be missing.',
            'error',
          );
          set({ saveState: 'dirty' });
          await persist();
        }
        set({ page: 'map' });
        return true;
      } catch (e) {
        get().toast(`Could not open the story: ${errorMessage(e)}`, 'error');
        return false;
      }
    },

    async closeStory() {
      if (get().story) await persist();
      lastCoalesce = null;
      set({
        story: null,
        past: [],
        future: [],
        selectedPassageId: null,
        saveState: 'saved',
        playFrom: null,
        searchOpen: false,
      });
    },

    async newStory(opts) {
      const story = createStory(opts);
      return get().importStory(story);
    },

    async importStory(story) {
      await get().closeStory();
      // Re-validate, so imported data always matches the schema.
      const valid = parseStory(JSON.parse(JSON.stringify(story)));
      openLoaded(valid);
      set({ saveState: 'dirty', page: 'map' });
      await persist();
      return valid;
    },

    async duplicate(id) {
      const { platform } = get();
      if (!platform) return;
      try {
        const copy = duplicateStory((await platform.repo.load(id)).story);
        await platform.repo.save(copy);
        await get().refreshLibrary();
        get().toast(`Created "${copy.title}".`, 'success');
      } catch (e) {
        get().toast(`Could not duplicate: ${errorMessage(e)}`, 'error');
      }
    },

    async deleteStory(id) {
      const { platform, story } = get();
      if (!platform) return;
      if (story?.id === id) {
        if (saveTimer !== undefined) clearTimeout(saveTimer);
        saveTimer = undefined;
        set({ story: null, past: [], future: [], saveState: 'saved', page: 'library' });
      }
      try {
        await saveChain;
        await platform.repo.remove(id);
        set((st) => ({ library: st.library.filter((s) => s.id !== id) }));
      } catch (e) {
        get().toast(`Could not delete: ${errorMessage(e)}`, 'error');
      }
    },

    edit(fn, opts = {}) {
      const { story, past } = get();
      if (!story) return;
      let next: Story;
      try {
        next = fn(story);
      } catch (e) {
        get().toast(errorMessage(e), 'error');
        return;
      }
      if (next === story) return;
      const now = Date.now();
      const coalesce =
        opts.coalesceKey !== undefined &&
        lastCoalesce?.key === opts.coalesceKey &&
        now - lastCoalesce.at < COALESCE_MS;
      lastCoalesce = opts.coalesceKey !== undefined ? { key: opts.coalesceKey, at: now } : null;
      const nextPast = coalesce ? past : [...past, story].slice(-MAX_UNDO);
      set({ story: next, past: nextPast, future: [], saveState: 'dirty' });
      scheduleSave();
    },

    undo() {
      const { story, past, future } = get();
      const prev = past[past.length - 1];
      if (!story || !prev) return;
      lastCoalesce = null;
      const selected = get().selectedPassageId;
      set({
        story: prev,
        past: past.slice(0, -1),
        future: [story, ...future].slice(0, MAX_UNDO),
        saveState: 'dirty',
        selectedPassageId: selected && prev.passages[selected] ? selected : prev.startPassageId,
      });
      scheduleSave();
    },

    redo() {
      const { story, past, future } = get();
      const next = future[0];
      if (!story || !next) return;
      lastCoalesce = null;
      const selected = get().selectedPassageId;
      set({
        story: next,
        past: [...past, story].slice(-MAX_UNDO),
        future: future.slice(1),
        saveState: 'dirty',
        selectedPassageId: selected && next.passages[selected] ? selected : next.startPassageId,
      });
      scheduleSave();
    },

    saveNow: persist,

    select(passageId) {
      set({ selectedPassageId: passageId });
    },

    navigate(page) {
      if (page !== 'library' && page !== 'settings' && !get().story) return;
      set({ page });
    },

    setPlayFrom(passageId) {
      set({ playFrom: passageId });
    },

    setSearchOpen(open) {
      set({ searchOpen: open && get().story !== null });
    },

    focusCodex(entryId) {
      set({ focusCodexId: entryId });
    },

    toast(message, kind = 'info') {
      const id = ++toastSeq;
      set((st) => ({ toasts: [...st.toasts.slice(-3), { id, message, kind }] }));
      toastTimers.set(
        id,
        setTimeout(() => get().dismissToast(id), kind === 'error' ? TOAST_MS * 2 : TOAST_MS),
      );
    },

    dismissToast(id) {
      const t = toastTimers.get(id);
      if (t !== undefined) clearTimeout(t);
      toastTimers.delete(id);
      set((st) => ({ toasts: st.toasts.filter((x) => x.id !== id) }));
    },

    updateSettings(fn) {
      set((st) => ({ settings: parseSettings(fn(st.settings)) }));
      persistSettings();
    },
  };
});

/** Test helper: cancels timers and resets the store between tests. */
export function resetAppStore(): void {
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  if (settingsTimer !== undefined) clearTimeout(settingsTimer);
  saveTimer = settingsTimer = undefined;
  toastTimers.forEach((t) => clearTimeout(t));
  toastTimers.clear();
  saveChain = Promise.resolve();
  lastCoalesce = null;
  useApp.setState({
    platform: null,
    settings: defaultSettings(),
    library: [],
    story: null,
    past: [],
    future: [],
    saveState: 'saved',
    saveError: null,
    selectedPassageId: null,
    page: 'library',
    toasts: [],
    playFrom: null,
    searchOpen: false,
    focusCodexId: null,
  });
}

/** Number of pending timers, for leak tests. */
export function pendingTimerCount(): number {
  return (saveTimer ? 1 : 0) + (settingsTimer ? 1 : 0) + toastTimers.size;
}
