/**
 * Pure, immutable operations on a Story. Every function returns a new Story
 * object and never mutates its input, which makes undo/redo trivial and keeps
 * React re-renders predictable.
 */
import { renameIdentifier } from './expr';
import { newId, nowIso } from './ids';
import {
  SCHEMA_VERSION,
  type Choice,
  type CodexEntry,
  type CodexTemplate,
  type Passage,
  type Rating,
  type Story,
  type StorySetup,
  type VariableDef,
} from './model';

export const CHILD_OFFSET_X = 320;
export const SIBLING_OFFSET_Y = 170;

export interface NewStoryOptions {
  title: string;
  author?: string;
  rating?: Rating;
  description?: string;
}

export function createPassage(partial: Partial<Passage> = {}): Passage {
  return {
    id: partial.id ?? newId('p_'),
    title: partial.title ?? 'Untitled passage',
    body: partial.body ?? '',
    summary: partial.summary ?? '',
    notes: partial.notes ?? '',
    tags: partial.tags ?? [],
    position: partial.position ?? { x: 0, y: 0 },
    choices: partial.choices ?? [],
    ending: partial.ending ?? false,
  };
}

export function createStory(opts: NewStoryOptions): Story {
  const start = createPassage({ title: 'Beginning' });
  const now = nowIso();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('s_'),
    title: opts.title.trim() || 'Untitled story',
    author: opts.author ?? '',
    description: opts.description ?? '',
    rating: opts.rating ?? 'general',
    mode: 'text',
    tags: [],
    createdAt: now,
    updatedAt: now,
    startPassageId: start.id,
    passages: { [start.id]: start },
    variables: [],
    setup: { premise: '', genre: '', style: '', pov: 'second', tense: 'present', aiInstructions: '' },
    codex: { templates: [], entries: {} },
  };
}

function touch(story: Story, changes: Partial<Story>): Story {
  return { ...story, ...changes, updatedAt: nowIso() };
}

function requirePassage(story: Story, id: string): Passage {
  const p = story.passages[id];
  if (!p) throw new Error(`Passage ${id} does not exist`);
  return p;
}

function withPassage(story: Story, passage: Passage): Story {
  return touch(story, { passages: { ...story.passages, [passage.id]: passage } });
}

export function uniqueTitle(story: Story, base: string): string {
  const taken = new Set(Object.values(story.passages).map((p) => p.title.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const t = `${base} ${i}`;
    if (!taken.has(t.toLowerCase())) return t;
  }
}

// ------------------------------------------------------------------ meta
export function updateMeta(
  story: Story,
  patch: Partial<Pick<Story, 'title' | 'author' | 'description' | 'rating' | 'tags'>>,
): Story {
  return touch(story, patch);
}

export function updateSetup(story: Story, patch: Partial<StorySetup>): Story {
  return touch(story, { setup: { ...story.setup, ...patch } });
}

// ------------------------------------------------------------------ passages
export function addPassage(story: Story, partial: Partial<Passage> = {}): [Story, Passage] {
  const passage = createPassage({
    ...partial,
    title: uniqueTitle(story, partial.title ?? 'Untitled passage'),
  });
  let next = withPassage(story, passage);
  if (next.startPassageId === null) next = { ...next, startPassageId: passage.id };
  return [next, passage];
}

export function updatePassage(story: Story, id: string, patch: Partial<Omit<Passage, 'id'>>): Story {
  const p = requirePassage(story, id);
  return withPassage(story, { ...p, ...patch, id });
}

/** Deletes a passage. Choices pointing at it become unlinked (target null) rather than vanishing. */
export function deletePassage(story: Story, id: string): Story {
  requirePassage(story, id);
  const passages: Record<string, Passage> = {};
  for (const p of Object.values(story.passages)) {
    if (p.id === id) continue;
    const touched = p.choices.some((c) => c.target === id);
    passages[p.id] = touched
      ? { ...p, choices: p.choices.map((c) => (c.target === id ? { ...c, target: null } : c)) }
      : p;
  }
  const remaining = Object.keys(passages);
  const startPassageId = story.startPassageId === id ? (remaining[0] ?? null) : story.startPassageId;
  return touch(story, { passages, startPassageId });
}

export function setStart(story: Story, id: string): Story {
  requirePassage(story, id);
  return touch(story, { startPassageId: id });
}

export function movePassages(story: Story, moves: Record<string, { x: number; y: number }>): Story {
  const passages = { ...story.passages };
  let changed = false;
  for (const [id, pos] of Object.entries(moves)) {
    const p = passages[id];
    if (!p || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) continue;
    if (p.position.x === pos.x && p.position.y === pos.y) continue;
    passages[id] = { ...p, position: { x: Math.round(pos.x), y: Math.round(pos.y) } };
    changed = true;
  }
  return changed ? touch(story, { passages }) : story;
}

// ------------------------------------------------------------------ choices
export function addChoice(story: Story, passageId: string, partial: Partial<Choice> = {}): [Story, Choice] {
  const p = requirePassage(story, passageId);
  if (partial.target && !story.passages[partial.target])
    throw new Error(`Target ${partial.target} does not exist`);
  const choice: Choice = {
    id: partial.id ?? newId('ch_'),
    label: partial.label ?? 'Continue',
    target: partial.target ?? null,
    condition: partial.condition ?? '',
    effects: partial.effects ?? '',
  };
  return [withPassage(story, { ...p, choices: [...p.choices, choice], ending: false }), choice];
}

export function updateChoice(
  story: Story,
  passageId: string,
  choiceId: string,
  patch: Partial<Omit<Choice, 'id'>>,
): Story {
  const p = requirePassage(story, passageId);
  if (patch.target && !story.passages[patch.target]) throw new Error(`Target ${patch.target} does not exist`);
  if (!p.choices.some((c) => c.id === choiceId)) throw new Error(`Choice ${choiceId} does not exist`);
  return withPassage(story, {
    ...p,
    choices: p.choices.map((c) => (c.id === choiceId ? { ...c, ...patch, id: choiceId } : c)),
  });
}

export function deleteChoice(story: Story, passageId: string, choiceId: string): Story {
  const p = requirePassage(story, passageId);
  return withPassage(story, { ...p, choices: p.choices.filter((c) => c.id !== choiceId) });
}

export function moveChoice(story: Story, passageId: string, from: number, to: number): Story {
  const p = requirePassage(story, passageId);
  if (from < 0 || from >= p.choices.length || to < 0 || to >= p.choices.length || from === to) return story;
  const choices = [...p.choices];
  const [c] = choices.splice(from, 1);
  choices.splice(to, 0, c!);
  return withPassage(story, { ...p, choices });
}

/** Creates a new passage to the right of `fromId` and links it with a new choice. */
export function addChildPassage(
  story: Story,
  fromId: string,
  label = 'Continue',
  partial: Partial<Passage> = {},
): { story: Story; passage: Passage; choice: Choice } {
  const from = requirePassage(story, fromId);
  const position = partial.position ?? {
    x: from.position.x + CHILD_OFFSET_X,
    y: from.position.y + from.choices.length * SIBLING_OFFSET_Y,
  };
  const [s1, passage] = addPassage(story, {
    title: label.slice(0, 60) || 'Untitled passage',
    ...partial,
    position,
  });
  const [s2, choice] = addChoice(s1, fromId, { label, target: passage.id });
  return { story: s2, passage, choice };
}

/** Links an existing unlinked choice to a brand-new passage. */
export function createTargetForChoice(
  story: Story,
  passageId: string,
  choiceId: string,
  partial: Partial<Passage> = {},
): { story: Story; passage: Passage } {
  const from = requirePassage(story, passageId);
  const index = from.choices.findIndex((c) => c.id === choiceId);
  if (index < 0) throw new Error(`Choice ${choiceId} does not exist`);
  const choice = from.choices[index]!;
  const [s1, passage] = addPassage(story, {
    title: choice.label.slice(0, 60) || 'Untitled passage',
    position: { x: from.position.x + CHILD_OFFSET_X, y: from.position.y + index * SIBLING_OFFSET_Y },
    ...partial,
  });
  return { story: updateChoice(s1, passageId, choiceId, { target: passage.id }), passage };
}

// ------------------------------------------------------------------ variables
export function setVariables(story: Story, variables: VariableDef[]): Story {
  const seen = new Set<string>();
  for (const v of variables) {
    if (seen.has(v.name)) throw new Error(`Variable "${v.name}" is declared twice`);
    seen.add(v.name);
    const ok =
      (v.type === 'number' && typeof v.initial === 'number' && Number.isFinite(v.initial)) ||
      (v.type === 'boolean' && typeof v.initial === 'boolean') ||
      (v.type === 'string' && typeof v.initial === 'string');
    if (!ok) throw new Error(`Initial value of "${v.name}" must be a ${v.type}`);
  }
  return touch(story, { variables });
}

/**
 * Renames a variable everywhere it is used: the declaration, every choice
 * condition and effect, and `{{name}}` placeholders in passage text and recaps.
 */
export function renameVariable(story: Story, from: string, to: string): Story {
  if (from === to) return story;
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(to)) throw new Error(`"${to}" is not a valid variable name`);
  if (!story.variables.some((v) => v.name === from)) throw new Error(`Variable "${from}" does not exist`);
  if (story.variables.some((v) => v.name === to)) throw new Error(`Variable "${to}" already exists`);
  const placeholder = new RegExp(`\\{\\{(\\s*)${from}(\\s*)\\}\\}`, 'g');
  const text = (s: string) => (s.includes(from) ? s.replace(placeholder, `{{$1${to}$2}}`) : s);
  const passages: Record<string, Passage> = {};
  for (const p of Object.values(story.passages)) {
    passages[p.id] = {
      ...p,
      body: text(p.body),
      summary: text(p.summary),
      choices: p.choices.map((c) => ({
        ...c,
        condition: renameIdentifier(c.condition, from, to),
        effects: renameIdentifier(c.effects, from, to),
      })),
    };
  }
  return touch(story, {
    passages,
    variables: story.variables.map((v) => (v.name === from ? { ...v, name: to } : v)),
  });
}

// ------------------------------------------------------------------ codex
export function upsertEntry(story: Story, entry: CodexEntry): Story {
  return touch(story, { codex: { ...story.codex, entries: { ...story.codex.entries, [entry.id]: entry } } });
}

export function deleteEntry(story: Story, id: string): Story {
  const entries = { ...story.codex.entries };
  delete entries[id];
  return touch(story, { codex: { ...story.codex, entries } });
}

export function upsertTemplate(story: Story, template: CodexTemplate): Story {
  if (template.builtIn) throw new Error('Built-in templates cannot be edited');
  const keys = new Set<string>();
  for (const f of template.fields) {
    if (keys.has(f.key)) throw new Error(`Field key "${f.key}" is used twice`);
    keys.add(f.key);
  }
  const exists = story.codex.templates.some((t) => t.id === template.id);
  const templates = exists
    ? story.codex.templates.map((t) => (t.id === template.id ? template : t))
    : [...story.codex.templates, template];
  return touch(story, { codex: { ...story.codex, templates } });
}

/**
 * Deletes a custom template without losing data: entries that used it are
 * converted to "Free note" entries with their fields merged into the content.
 */
export function deleteTemplate(story: Story, templateId: string): Story {
  const template = story.codex.templates.find((t) => t.id === templateId);
  if (!template) return story;
  const entries: Record<string, CodexEntry> = {};
  for (const e of Object.values(story.codex.entries)) {
    if (e.templateId !== templateId) {
      entries[e.id] = e;
      continue;
    }
    const content = template.fields
      .map((f) => [f.label, (e.fields[f.key] ?? '').trim()] as const)
      .filter(([, v]) => v)
      .map(([label, v]) => `${label}: ${v}`)
      .join('\n');
    entries[e.id] = { ...e, templateId: 'note', fields: { content } };
  }
  return touch(story, {
    codex: { templates: story.codex.templates.filter((t) => t.id !== templateId), entries },
  });
}

// ------------------------------------------------------------------ whole story
export function duplicateStory(story: Story): Story {
  const now = nowIso();
  return {
    ...structuredClone(story),
    id: newId('s_'),
    title: `${story.title} (copy)`,
    createdAt: now,
    updatedAt: now,
  };
}
