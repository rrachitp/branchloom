/**
 * The Codex is Branchloom's flexible "story bible": entries built from
 * templates (built-in or user-made), with keyword triggers that decide which
 * entries are sent to the AI. The idea follows NovelAI's Lorebook, AI
 * Dungeon's Story Cards and SillyTavern's World Info.
 */
import type { CodexEntry, CodexTemplate, Story } from './model';
import { newId } from './ids';

export const BUILT_IN_TEMPLATES: readonly CodexTemplate[] = [
  {
    id: 'character',
    name: 'Character',
    icon: 'user',
    builtIn: true,
    fields: [
      { key: 'age', label: 'Age', kind: 'text', placeholder: 'e.g. 34' },
      { key: 'role', label: 'Role in story', kind: 'text', placeholder: 'Mentor, rival, love interest…' },
      {
        key: 'appearance',
        label: 'Appearance',
        kind: 'longtext',
        placeholder: 'What readers would notice first',
      },
      { key: 'personality', label: 'Personality', kind: 'longtext', placeholder: 'Traits, habits, fears' },
      { key: 'voice', label: 'Voice', kind: 'longtext', placeholder: 'How they talk, favourite phrases' },
      {
        key: 'background',
        label: 'Background',
        kind: 'longtext',
        placeholder: 'History that matters to the story',
      },
      { key: 'goals', label: 'Goals', kind: 'longtext', placeholder: 'What they want and what stops them' },
      { key: 'relationships', label: 'Relationships', kind: 'list', placeholder: 'One per line' },
    ],
  },
  {
    id: 'location',
    name: 'Location',
    icon: 'map-pin',
    builtIn: true,
    fields: [
      { key: 'description', label: 'Description', kind: 'longtext', placeholder: 'Sights, sounds, smells' },
      { key: 'atmosphere', label: 'Atmosphere', kind: 'text', placeholder: 'Tense, cosy, eerie…' },
      {
        key: 'secrets',
        label: 'Secrets',
        kind: 'longtext',
        placeholder: 'Hidden things the reader may find',
      },
    ],
  },
  {
    id: 'faction',
    name: 'Faction',
    icon: 'flag',
    builtIn: true,
    fields: [
      { key: 'description', label: 'Description', kind: 'longtext', placeholder: '' },
      { key: 'goals', label: 'Goals', kind: 'longtext', placeholder: '' },
      { key: 'members', label: 'Notable members', kind: 'list', placeholder: 'One per line' },
    ],
  },
  {
    id: 'item',
    name: 'Item',
    icon: 'gem',
    builtIn: true,
    fields: [
      { key: 'description', label: 'Description', kind: 'longtext', placeholder: '' },
      { key: 'powers', label: 'Powers or use', kind: 'longtext', placeholder: '' },
    ],
  },
  {
    id: 'lore',
    name: 'World rule',
    icon: 'book-open',
    builtIn: true,
    fields: [
      {
        key: 'content',
        label: 'Rule or fact',
        kind: 'longtext',
        placeholder: 'How magic works, laws, history…',
      },
    ],
  },
  {
    id: 'note',
    name: 'Free note',
    icon: 'sticky-note',
    builtIn: true,
    fields: [{ key: 'content', label: 'Content', kind: 'longtext', placeholder: 'Anything, any format' }],
  },
];

export function allTemplates(story: Story): CodexTemplate[] {
  return [...BUILT_IN_TEMPLATES, ...story.codex.templates];
}

export function findTemplate(story: Story, templateId: string): CodexTemplate | undefined {
  return allTemplates(story).find((t) => t.id === templateId);
}

export function createEntry(templateId: string, name: string): CodexEntry {
  return { id: newId('c_'), templateId, name, keywords: [], fields: {}, alwaysInclude: false };
}

export function createTemplate(name: string): CodexTemplate {
  return {
    id: newId('t_'),
    name,
    icon: 'file-text',
    builtIn: false,
    fields: [{ key: 'content', label: 'Content', kind: 'longtext', placeholder: '' }],
  };
}

/** Converts a label into a valid field key (`Hit points` -> `hit_points`). */
export function fieldKeyFromLabel(label: string, taken: Iterable<string> = []): string {
  const base =
    label
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^(\d)/, 'f_$1')
      .slice(0, 34) || 'field';
  const used = new Set(taken);
  let key = base;
  for (let i = 2; used.has(key); i++) key = `${base}_${i}`;
  return key;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** All trigger words for an entry: its name plus its keywords, trimmed and de-duplicated. */
export function triggersOf(entry: CodexEntry): string[] {
  const words = [entry.name, ...entry.keywords].map((w) => w.trim()).filter((w) => w.length >= 2);
  return [...new Set(words.map((w) => w.toLowerCase()))];
}

/**
 * Returns the entries whose triggers appear in `text` (whole-word, case-insensitive),
 * plus every `alwaysInclude` entry. Order: always-include first, then by first mention.
 */
export function triggeredEntries(entries: CodexEntry[], text: string): CodexEntry[] {
  const lower = text.toLowerCase();
  const always: CodexEntry[] = [];
  const hits: { entry: CodexEntry; at: number }[] = [];
  for (const entry of entries) {
    if (entry.alwaysInclude) {
      always.push(entry);
      continue;
    }
    let first = Infinity;
    for (const word of triggersOf(entry)) {
      // \b does not work for non-ASCII letters, so use explicit lookarounds.
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(word)}(?![\\p{L}\\p{N}_])`, 'u');
      const m = re.exec(lower);
      if (m && m.index < first) first = m.index;
    }
    if (first !== Infinity) hits.push({ entry, at: first });
  }
  hits.sort((a, b) => a.at - b.at);
  return [...always, ...hits.map((h) => h.entry)];
}

/** Renders an entry as compact text for an AI prompt, skipping empty fields. */
export function entryToPromptText(entry: CodexEntry, template: CodexTemplate | undefined): string {
  const lines = [`[${template?.name ?? 'Entry'}: ${entry.name}]`];
  const fields = template?.fields ?? Object.keys(entry.fields).map((key) => ({ key, label: key }));
  for (const f of fields) {
    const value = (entry.fields[f.key] ?? '').trim();
    if (value) lines.push(`${f.label}: ${value.replace(/\s*\n\s*/g, '; ')}`);
  }
  return lines.join('\n');
}
