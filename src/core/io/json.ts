/**
 * Story file (de)serialization with validation and forward migration.
 * Anything loaded from disk or the internet goes through `parseStory`.
 */
import { SCHEMA_VERSION, storySchema, type Story } from '../model';

export const FILE_EXTENSION = '.branchloom.json';
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export class StoryFormatError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
    this.name = 'StoryFormatError';
  }
}

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * MIGRATIONS[n] upgrades a version-n document to version n+1. Add one here
 * whenever SCHEMA_VERSION is bumped, plus a fixture test (see tests/core/json.test.ts).
 */
const MIGRATIONS: Record<number, Migration> = {};

export function migrate(raw: Record<string, unknown>): Record<string, unknown> {
  let doc = raw;
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 0;
  if (version > SCHEMA_VERSION) {
    throw new StoryFormatError(
      `This story was saved by a newer version of Branchloom (format ${version}). Please update the app.`,
    );
  }
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new StoryFormatError(`Unsupported story format version ${version}.`);
    doc = step(doc);
    version++;
  }
  return doc;
}

export function parseStory(input: string | unknown): Story {
  let raw: unknown = input;
  if (typeof input === 'string') {
    if (input.length > MAX_FILE_BYTES) throw new StoryFormatError('The file is too large to be a story.');
    try {
      raw = JSON.parse(input);
    } catch {
      throw new StoryFormatError('The file is not valid JSON.');
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new StoryFormatError('The file is not a Branchloom story.');
  const migrated = migrate(raw as Record<string, unknown>);
  const result = storySchema.safeParse(migrated);
  if (!result.success) {
    const details = result.error.issues
      .slice(0, 10)
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new StoryFormatError('The story file is damaged or incomplete.', details);
  }
  const story = result.data;
  // Repair references instead of rejecting the whole file.
  for (const [key, p] of Object.entries(story.passages)) {
    if (p.id !== key) throw new StoryFormatError(`Passage key "${key}" does not match its id "${p.id}".`);
  }
  if (story.startPassageId && !story.passages[story.startPassageId]) story.startPassageId = null;
  return story;
}

export function serializeStory(story: Story, pretty = true): string {
  return JSON.stringify(story, null, pretty ? 2 : undefined);
}

/** Safe file name from a title: `My Story!` -> `my-story`. */
export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'story'
  );
}
