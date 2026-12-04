/**
 * Story persistence on top of AppFs.
 *
 * Layout inside the data folder:
 *   stories/<id>.json        current version
 *   stories/<id>.bak.json    previous good version (automatic backup)
 *   saves/<id>.json          reader save slots for that story
 *   settings.json            app settings
 *
 * Writes are atomic: write <file>.tmp, keep the old file as .bak, then rename.
 * If the main file is ever unreadable, the backup is used automatically.
 */
import { parseStory, serializeStory, StoryFormatError } from '../core/io/json';
import { storySchema, summarize, type Story, type StorySummary } from '../core/model';
import type { SaveSlot } from '../core/runtime';
import type { AppFs } from './fs';

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function checkId(id: string): string {
  if (!ID_RE.test(id)) throw new Error(`Invalid story id: ${id}`);
  return id;
}

export interface LoadResult {
  story: Story;
  /** True when the main file was damaged and the backup was used. */
  recoveredFromBackup: boolean;
}

export class StoryRepository {
  constructor(private readonly fs: AppFs) {}

  private path(id: string, suffix = '') {
    return `stories/${checkId(id)}${suffix}.json`;
  }

  /** Atomic replace with one-step backup. */
  private async writeAtomic(path: string, data: string, backupPath?: string): Promise<void> {
    const tmp = `${path}.tmp`;
    await this.fs.writeText(tmp, data);
    if (backupPath) {
      const old = await this.fs.readText(path);
      if (old !== null) await this.fs.writeText(backupPath, old);
    }
    await this.fs.rename(tmp, path);
  }

  async list(): Promise<StorySummary[]> {
    const names = await this.fs.list('stories');
    const ids = names
      .filter((n) => n.endsWith('.json') && !n.endsWith('.bak.json') && !n.endsWith('.tmp'))
      .map((n) => n.slice(0, -5))
      .filter((id) => ID_RE.test(id));
    const out: StorySummary[] = [];
    for (const id of ids) {
      try {
        out.push(summarize((await this.load(id)).story));
      } catch {
        // A damaged file without a usable backup is skipped, not fatal.
      }
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async load(id: string): Promise<LoadResult> {
    const main = await this.fs.readText(this.path(id));
    let firstError: unknown = null;
    if (main !== null) {
      try {
        return { story: parseStory(main), recoveredFromBackup: false };
      } catch (e) {
        firstError = e;
      }
    }
    const backup = await this.fs.readText(this.path(id, '.bak'));
    if (backup !== null) {
      try {
        return { story: parseStory(backup), recoveredFromBackup: true };
      } catch {
        /* fall through */
      }
    }
    if (firstError) throw firstError;
    throw new StoryFormatError('Story not found.');
  }

  async save(story: Story): Promise<void> {
    // Defence in depth: never write a file that could not be opened again.
    const check = storySchema.safeParse(story);
    if (!check.success) {
      const details = check.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
      throw new StoryFormatError(`Not saved because some data is invalid: ${details.join('; ')}`, details);
    }
    await this.writeAtomic(this.path(story.id), serializeStory(story, false), this.path(story.id, '.bak'));
  }

  async remove(id: string): Promise<void> {
    await this.fs.remove(this.path(id));
    await this.fs.remove(this.path(id, '.bak'));
    await this.fs.remove(`saves/${checkId(id)}.json`);
  }

  async loadSlots(storyId: string): Promise<SaveSlot[]> {
    const raw = await this.fs.readText(`saves/${checkId(storyId)}.json`);
    if (!raw) return [];
    try {
      const data = JSON.parse(raw) as unknown;
      return Array.isArray(data)
        ? (data as SaveSlot[]).filter((s) => s && typeof s.id === 'string' && s.state)
        : [];
    } catch {
      return [];
    }
  }

  async saveSlots(storyId: string, slots: SaveSlot[]): Promise<void> {
    await this.writeAtomic(`saves/${checkId(storyId)}.json`, JSON.stringify(slots));
  }

  async readSettings(): Promise<unknown> {
    const raw = await this.fs.readText('settings.json');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  async writeSettings(data: unknown): Promise<void> {
    await this.writeAtomic('settings.json', JSON.stringify(data, null, 2));
  }
}
