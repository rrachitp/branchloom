import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateMeta, updatePassage } from '../../src/core/ops';
import { createMemoryPlatform } from '../../src/platform/platform';
import { defaultSettings, parseSettings } from '../../src/ui/state/settings';
import {
  AUTOSAVE_DELAY_MS,
  MAX_UNDO,
  pendingTimerCount,
  resetAppStore,
  useApp,
} from '../../src/ui/state/store';
import { sampleStory } from '../helpers/story';

async function setup() {
  const platform = createMemoryPlatform();
  await useApp.getState().init(platform);
  return platform;
}

beforeEach(() => resetAppStore());
afterEach(() => {
  resetAppStore();
  vi.useRealTimers();
});

describe('story lifecycle', () => {
  it('creates, lists, reopens and deletes a story', async () => {
    const platform = await setup();
    const s = await useApp.getState().newStory({ title: 'Alpha' });
    expect(useApp.getState().page).toBe('map');
    expect(useApp.getState().library.map((x) => x.title)).toEqual(['Alpha']);
    expect(platform.fs.files.has(`stories/${s.id}.json`)).toBe(true);
    await useApp.getState().closeStory();
    expect(await useApp.getState().openStory(s.id)).toBe(true);
    expect(useApp.getState().story!.title).toBe('Alpha');
    await useApp.getState().deleteStory(s.id);
    expect(useApp.getState().story).toBeNull();
    expect(useApp.getState().library).toEqual([]);
    expect([...platform.fs.files.keys()]).toEqual([]);
  });

  it('reports errors when opening fails', async () => {
    await setup();
    expect(await useApp.getState().openStory('s_missing')).toBe(false);
    expect(useApp.getState().toasts[0]!.kind).toBe('error');
  });

  it('opens the backup and re-saves when the file is damaged', async () => {
    const platform = await setup();
    const s = await useApp.getState().newStory({ title: 'Beta' });
    useApp.getState().edit((st) => updateMeta(st, { title: 'Beta 2' }));
    await useApp.getState().saveNow();
    platform.fs.files.set(`stories/${s.id}.json`, 'corrupt');
    await useApp.getState().openStory(s.id);
    expect(useApp.getState().story!.title).toBe('Beta');
    expect(useApp.getState().toasts.some((t) => /backup/.test(t.message))).toBe(true);
    expect(JSON.parse(platform.fs.files.get(`stories/${s.id}.json`)!).title).toBe('Beta');
  });

  it('imports with validation and duplicates', async () => {
    await setup();
    const { story } = sampleStory();
    await useApp.getState().importStory(story);
    await useApp.getState().duplicate(story.id);
    expect(
      useApp
        .getState()
        .library.map((s) => s.title)
        .sort(),
    ).toEqual(['Test Tale', 'Test Tale (copy)']);
    await expect(useApp.getState().importStory({ ...story, title: '' })).rejects.toThrow();
  });
});

describe('editing, undo and redo', () => {
  it('undoes and redoes edits and keeps the selection valid', async () => {
    await setup();
    const { story } = sampleStory();
    await useApp.getState().importStory(story);
    const st = useApp.getState();
    st.edit((s) => updateMeta(s, { title: 'One' }));
    st.edit((s) => updateMeta(s, { title: 'Two' }));
    st.undo();
    expect(useApp.getState().story!.title).toBe('One');
    st.undo();
    expect(useApp.getState().story!.title).toBe('Test Tale');
    st.undo(); // nothing left: no-op
    st.redo();
    expect(useApp.getState().story!.title).toBe('One');
    st.edit((s) => updateMeta(s, { title: 'Branch' }));
    expect(useApp.getState().future).toEqual([]);
  });

  it('coalesces typing into one undo step', async () => {
    await setup();
    await useApp.getState().newStory({ title: 'T' });
    const id = useApp.getState().story!.startPassageId!;
    for (const body of ['H', 'He', 'Hel', 'Hello']) {
      useApp.getState().edit((s) => updatePassage(s, id, { body }), { coalesceKey: 'body' });
    }
    expect(useApp.getState().past).toHaveLength(1);
    useApp.getState().undo();
    expect(useApp.getState().story!.passages[id]!.body).toBe('');
  });

  it('bounds undo history', async () => {
    await setup();
    await useApp.getState().newStory({ title: 'T' });
    for (let i = 0; i < MAX_UNDO + 20; i++) useApp.getState().edit((s) => updateMeta(s, { title: `v${i}` }));
    expect(useApp.getState().past).toHaveLength(MAX_UNDO);
  });

  it('turns exceptions from edits into toasts instead of crashing', async () => {
    await setup();
    await useApp.getState().newStory({ title: 'T' });
    const before = useApp.getState().story;
    useApp.getState().edit((s) => updatePassage(s, 'ghost', { body: 'x' }));
    expect(useApp.getState().story).toBe(before);
    expect(useApp.getState().toasts.at(-1)!.kind).toBe('error');
  });

  it('ignores no-op edits', async () => {
    await setup();
    await useApp.getState().newStory({ title: 'T' });
    useApp.getState().edit((s) => s);
    expect(useApp.getState().past).toHaveLength(0);
    expect(useApp.getState().saveState).toBe('saved');
  });
});

describe('autosave', () => {
  it('debounces saves and writes the latest version', async () => {
    const platform = await setup();
    const s = await useApp.getState().newStory({ title: 'T' });
    vi.useFakeTimers();
    useApp.getState().edit((st) => updateMeta(st, { title: 'A' }));
    useApp.getState().edit((st) => updateMeta(st, { title: 'B' }));
    expect(useApp.getState().saveState).toBe('dirty');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS + 10);
    expect(useApp.getState().saveState).toBe('saved');
    expect(JSON.parse(platform.fs.files.get(`stories/${s.id}.json`)!).title).toBe('B');
    expect(pendingTimerCount()).toBe(0);
  });

  it('flushes pending edits when another story is opened', async () => {
    const platform = await setup();
    const a = await useApp.getState().newStory({ title: 'A' });
    const b = await useApp.getState().newStory({ title: 'B' });
    await useApp.getState().openStory(a.id);
    useApp.getState().edit((st) => updateMeta(st, { title: 'A edited' }));
    await useApp.getState().openStory(b.id);
    expect(JSON.parse(platform.fs.files.get(`stories/${a.id}.json`)!).title).toBe('A edited');
  });

  it('marks failed saves and recovers on the next save', async () => {
    const platform = await setup();
    await useApp.getState().newStory({ title: 'T' });
    useApp.getState().edit((st) => updateMeta(st, { title: 'X' }));
    platform.fs.failNextWrite = true;
    await useApp.getState().saveNow();
    expect(useApp.getState().saveState).toBe('error');
    expect(useApp.getState().saveError).toMatch(/Simulated/);
    useApp.getState().edit((st) => updateMeta(st, { title: 'Y' }));
    await useApp.getState().saveNow();
    expect(useApp.getState().saveState).toBe('saved');
  });

  it('serializes concurrent saves', async () => {
    const platform = await setup();
    const s = await useApp.getState().newStory({ title: 'T' });
    const writes: string[] = [];
    const orig = platform.fs.writeText.bind(platform.fs);
    platform.fs.writeText = async (path, data) => {
      writes.push(path);
      await new Promise((r) => setTimeout(r, 5));
      return orig(path, data);
    };
    useApp.getState().edit((st) => updateMeta(st, { title: '1' }));
    const p1 = useApp.getState().saveNow();
    await new Promise((r) => setTimeout(r, 1)); // first save is now mid-write
    expect(writes).toHaveLength(1);
    useApp.getState().edit((st) => updateMeta(st, { title: '2' }));
    const p2 = useApp.getState().saveNow();
    await Promise.all([p1, p2]);
    expect(JSON.parse(platform.fs.files.get(`stories/${s.id}.json`)!).title).toBe('2');
    // tmp, backup per save, never interleaved
    expect(writes).toEqual([
      `stories/${s.id}.json.tmp`,
      `stories/${s.id}.bak.json`,
      `stories/${s.id}.json.tmp`,
      `stories/${s.id}.bak.json`,
    ]);
  });
});

describe('navigation, toasts and settings', () => {
  it('blocks story pages without a story', async () => {
    await setup();
    useApp.getState().navigate('map');
    expect(useApp.getState().page).toBe('library');
    useApp.getState().navigate('settings');
    expect(useApp.getState().page).toBe('settings');
  });

  it('auto-dismisses toasts and clears their timers', async () => {
    vi.useFakeTimers();
    useApp.getState().toast('hello');
    useApp.getState().toast('oops', 'error');
    expect(useApp.getState().toasts).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(useApp.getState().toasts).toHaveLength(0);
    expect(pendingTimerCount()).toBe(0);
  });

  it('keeps at most four toasts', () => {
    for (let i = 0; i < 10; i++) useApp.getState().toast(`t${i}`);
    expect(useApp.getState().toasts).toHaveLength(4);
  });

  it('persists settings and validates them', async () => {
    const platform = await setup();
    vi.useFakeTimers();
    useApp.getState().updateSettings((s) => ({ ...s, theme: { ...s.theme, mode: 'dark' } }));
    await vi.advanceTimersByTimeAsync(400);
    expect(JSON.parse(platform.fs.files.get('settings.json')!).theme.mode).toBe('dark');
    useApp.getState().updateSettings((s) => ({ ...s, theme: { ...s.theme, accent: 'not-a-colour' } }));
    expect(useApp.getState().settings.theme.accent).toBe('#7C3AED');
  });

  it('parses damaged settings safely', () => {
    expect(parseSettings(null)).toEqual(defaultSettings());
    expect(parseSettings('x')).toEqual(defaultSettings());
    const partial = parseSettings({
      theme: { mode: 'neon' },
      ai: { temperature: 99, providers: 'x' },
      advancedMode: true,
    });
    expect(partial.theme.mode).toBe('system');
    expect(partial.ai.temperature).toBe(0.8);
    expect(partial.ai.providers).toEqual([]);
    expect(partial.advancedMode).toBe(true);
  });
});
