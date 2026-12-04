import { describe, expect, it } from 'vitest';
import { serializeStory } from '../../src/core/io/json';
import { updateMeta } from '../../src/core/ops';
import { startRun } from '../../src/core/runtime';
import { assertSafePath, MemoryFs } from '../../src/platform/fs';
import { createMemoryPlatform } from '../../src/platform/platform';
import { StoryRepository } from '../../src/platform/repository';
import { sampleStory } from '../helpers/story';

function setup() {
  const fs = new MemoryFs();
  return { fs, repo: new StoryRepository(fs) };
}

describe('StoryRepository', () => {
  it('saves, loads and lists stories newest first', async () => {
    const { repo } = setup();
    const a = sampleStory().story;
    const b = updateMeta(sampleStory().story, { title: 'Second' });
    await repo.save(a);
    await new Promise((r) => setTimeout(r, 2));
    await repo.save(updateMeta(b, {}));
    expect((await repo.load(a.id)).story).toEqual(a);
    const list = await repo.list();
    expect(list.map((s) => s.title)).toEqual(['Second', 'Test Tale']);
    expect(list[1]).toMatchObject({ passageCount: 4, rating: 'general' });
  });

  it('writes atomically and keeps the previous version as a backup', async () => {
    const { fs, repo } = setup();
    const s = sampleStory().story;
    await repo.save(s);
    const v2 = updateMeta(s, { title: 'Version 2' });
    await repo.save(v2);
    expect(fs.files.has(`stories/${s.id}.json.tmp`)).toBe(false);
    expect(JSON.parse(fs.files.get(`stories/${s.id}.bak.json`)!).title).toBe('Test Tale');
    expect(JSON.parse(fs.files.get(`stories/${s.id}.json`)!).title).toBe('Version 2');
  });

  it('keeps the old file intact when a write fails', async () => {
    const { fs, repo } = setup();
    const s = sampleStory().story;
    await repo.save(s);
    fs.failNextWrite = true;
    await expect(repo.save(updateMeta(s, { title: 'Lost' }))).rejects.toThrow(/Simulated/);
    expect((await repo.load(s.id)).story.title).toBe('Test Tale');
  });

  it('refuses to write invalid data, keeping the last good file', async () => {
    const { fs, repo } = setup();
    const s = sampleStory().story;
    await repo.save(s);
    const bad = { ...s, title: '' };
    await expect(repo.save(bad)).rejects.toThrow(/Not saved because some data is invalid: title/);
    expect(JSON.parse(fs.files.get(`stories/${s.id}.json`)!).title).toBe('Test Tale');
  });

  it('recovers from a damaged file using the backup', async () => {
    const { fs, repo } = setup();
    const s = sampleStory().story;
    await repo.save(s);
    await repo.save(updateMeta(s, { title: 'Newer' }));
    fs.files.set(`stories/${s.id}.json`, '{"truncated": ');
    const res = await repo.load(s.id);
    expect(res.recoveredFromBackup).toBe(true);
    expect(res.story.title).toBe('Test Tale');
  });

  it('reports damage when there is no usable backup, and skips it in the list', async () => {
    const { fs, repo } = setup();
    fs.files.set('stories/s_bad.json', 'garbage');
    await expect(repo.load('s_bad')).rejects.toThrow(/not valid JSON/);
    await expect(repo.load('s_none')).rejects.toThrow(/not found/);
    expect(await repo.list()).toEqual([]);
  });

  it('ignores backup, temp and foreign files when listing', async () => {
    const { fs, repo } = setup();
    const s = sampleStory().story;
    await repo.save(s);
    fs.files.set('stories/x.json.tmp', 'x');
    fs.files.set('stories/readme.txt', 'x');
    fs.files.set(`stories/${s.id}.bak.json`, serializeStory(s));
    expect((await repo.list()).map((x) => x.id)).toEqual([s.id]);
  });

  it('removes a story with its backup and saves', async () => {
    const { fs, repo } = setup();
    const s = sampleStory().story;
    await repo.save(s);
    await repo.save(s);
    await repo.saveSlots(s.id, []);
    await repo.remove(s.id);
    expect([...fs.files.keys()]).toEqual([]);
  });

  it('rejects ids that could escape the stories folder', async () => {
    const { repo } = setup();
    await expect(repo.load('../settings')).rejects.toThrow(/Invalid story id/);
    await expect(repo.loadSlots('a/b')).rejects.toThrow(/Invalid/);
  });

  it('stores save slots and tolerates corrupt slot files', async () => {
    const { fs, repo } = setup();
    const { story } = sampleStory();
    const slot = {
      id: 'slot1',
      name: 'Before the bridge',
      createdAt: 'now',
      storyId: story.id,
      passageTitle: 'x',
      state: startRun(story),
    };
    await repo.saveSlots(story.id, [slot]);
    expect(await repo.loadSlots(story.id)).toEqual([slot]);
    fs.files.set(`saves/${story.id}.json`, 'nope');
    expect(await repo.loadSlots(story.id)).toEqual([]);
    fs.files.set(`saves/${story.id}.json`, '[{"bad":1}, null]');
    expect(await repo.loadSlots(story.id)).toEqual([]);
    expect(await repo.loadSlots('s_empty')).toEqual([]);
  });

  it('reads and writes settings, tolerating corruption', async () => {
    const { fs, repo } = setup();
    expect(await repo.readSettings()).toBeNull();
    await repo.writeSettings({ theme: 'dark' });
    expect(await repo.readSettings()).toEqual({ theme: 'dark' });
    fs.files.set('settings.json', '{');
    expect(await repo.readSettings()).toBeNull();
  });
});

describe('MemoryFs and path safety', () => {
  it.each(['', '/etc/passwd', '../x', 'a/../b', 'a\\b', 'a//b'])('rejects %j', (p) => {
    expect(() => assertSafePath(p)).toThrow(/Unsafe path/);
  });

  it('lists only direct children and renames', async () => {
    const fs = new MemoryFs();
    await fs.writeText('a/one.json', '1');
    await fs.writeText('a/b/two.json', '2');
    await fs.writeText('top.json', '3');
    expect(await fs.list('a')).toEqual(['one.json']);
    expect(await fs.list('')).toEqual(['top.json']);
    await fs.rename('a/one.json', 'a/uno.json');
    expect(await fs.readText('a/one.json')).toBeNull();
    await expect(fs.rename('missing', 'x')).rejects.toThrow();
  });
});

describe('memory platform', () => {
  it('stores secrets and saved files', async () => {
    const p = createMemoryPlatform();
    await p.secrets.set('prov_1', 'key');
    expect(await p.secrets.get('prov_1')).toBe('key');
    await p.secrets.delete('prov_1');
    expect(await p.secrets.get('prov_1')).toBeNull();
    expect(await p.saveFile('a.txt', 'hi', [])).toBe('a.txt');
    expect(p.savedFiles.get('a.txt')).toBe('hi');
    await expect(p.fetch('x')).rejects.toThrow(/disabled/);
  });
});
