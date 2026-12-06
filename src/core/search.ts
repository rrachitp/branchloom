/**
 * W5 search & replace across the story: passage titles, text, recaps, notes,
 * choice labels and codex entries. Conditions and effects are deliberately
 * excluded: renaming variables there is done safely by ops.renameVariable.
 */
import type { CodexEntry, Passage, Story } from './model';

export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export type SearchField = 'title' | 'body' | 'summary' | 'notes' | 'choice' | 'codex-name' | 'codex-field';

export interface SearchHit {
  kind: 'passage' | 'codex';
  /** Passage id or codex entry id. */
  id: string;
  field: SearchField;
  /** Choice id or codex field key, when relevant. */
  sub?: string;
  /** Passage title / entry name, for display. */
  label: string;
  snippet: string;
  count: number;
}

export const MAX_HITS = 500;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function searchRegex(query: string, opts: SearchOptions = {}): RegExp | null {
  if (!query) return null;
  const body = escapeRegExp(query);
  const pattern = opts.wholeWord ? `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])` : body;
  return new RegExp(pattern, `gu${opts.caseSensitive ? '' : 'i'}`);
}

function countIn(text: string, re: RegExp): number {
  re.lastIndex = 0;
  let n = 0;
  while (re.exec(text)) {
    n++;
    if (n > 10_000) break;
  }
  return n;
}

function snippet(text: string, re: RegExp): string {
  re.lastIndex = 0;
  const m = re.exec(text);
  if (!m) return '';
  const start = Math.max(0, m.index - 40);
  const end = Math.min(text.length, m.index + m[0].length + 60);
  return (
    (start > 0 ? '…' : '') +
    text.slice(start, end).replace(/\s+/g, ' ').trim() +
    (end < text.length ? '…' : '')
  );
}

export function searchStory(story: Story, query: string, opts: SearchOptions = {}): SearchHit[] {
  const re = searchRegex(query, opts);
  if (!re) return [];
  const hits: SearchHit[] = [];
  const add = (hit: Omit<SearchHit, 'count' | 'snippet'>, text: string) => {
    if (hits.length >= MAX_HITS || !text) return;
    const count = countIn(text, re);
    if (count) hits.push({ ...hit, count, snippet: snippet(text, re) });
  };
  for (const p of Object.values(story.passages)) {
    const label = p.title || 'Untitled passage';
    add({ kind: 'passage', id: p.id, field: 'title', label }, p.title);
    add({ kind: 'passage', id: p.id, field: 'body', label }, p.body);
    add({ kind: 'passage', id: p.id, field: 'summary', label }, p.summary);
    add({ kind: 'passage', id: p.id, field: 'notes', label }, p.notes);
    for (const c of p.choices) add({ kind: 'passage', id: p.id, field: 'choice', sub: c.id, label }, c.label);
  }
  for (const e of Object.values(story.codex.entries)) {
    add({ kind: 'codex', id: e.id, field: 'codex-name', label: e.name }, e.name);
    for (const [k, v] of Object.entries(e.fields))
      add({ kind: 'codex', id: e.id, field: 'codex-field', sub: k, label: e.name }, v);
  }
  return hits;
}

/** Replaces every match (literal replacement, `$` has no special meaning). */
export function replaceInStory(
  story: Story,
  query: string,
  replacement: string,
  opts: SearchOptions = {},
): { story: Story; count: number } {
  const re = searchRegex(query, opts);
  if (!re) return { story, count: 0 };
  let count = 0;
  const rep = (text: string) => {
    if (!text) return text;
    re.lastIndex = 0;
    return text.replace(re, () => {
      count++;
      return replacement;
    });
  };
  const passages: Record<string, Passage> = {};
  let changed = false;
  for (const p of Object.values(story.passages)) {
    const before = count;
    const next: Passage = {
      ...p,
      title: rep(p.title).slice(0, 200),
      body: rep(p.body),
      summary: rep(p.summary).slice(0, 2000),
      notes: rep(p.notes),
      choices: p.choices.map((c) => ({ ...c, label: rep(c.label).slice(0, 500) })),
    };
    passages[p.id] = count > before ? next : p;
    if (count > before) changed = true;
  }
  const entries: Record<string, CodexEntry> = {};
  for (const e of Object.values(story.codex.entries)) {
    const before = count;
    const name = rep(e.name).trim();
    const next: CodexEntry = {
      ...e,
      // A name can never become empty (the file would be invalid); keep the old one.
      name: (name || e.name).slice(0, 120),
      fields: Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k, rep(v)])),
    };
    entries[e.id] = count > before ? next : e;
    if (count > before) changed = true;
  }
  if (!changed) return { story, count: 0 };
  return {
    story: { ...story, passages, codex: { ...story.codex, entries }, updatedAt: new Date().toISOString() },
    count,
  };
}
