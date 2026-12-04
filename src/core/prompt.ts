/**
 * Builds AI prompts from a story.
 *
 * The hard part of AI-assisted branching fiction is context: a passage deep
 * in one branch must only "remember" what happened on ITS path. So context =
 *   story setup  +  codex entries triggered by recent text  +
 *   summaries of earlier passages on the path  +  the last few passages in full.
 * Everything is trimmed to a token budget so small free-tier limits still work.
 */
import { entryToPromptText, findTemplate, triggeredEntries } from './codex';
import { pathTo } from './graph';
import type { ChatMessage } from './llm/client';
import { excerpt, toPlainText } from './markup';
import type { CodexEntry, CodexTemplate, Passage, Story } from './model';

export interface PromptOptions {
  /** Approximate token budget for context (not counting the reply). */
  budgetTokens: number;
  /** How many passages before the current one are sent in full. */
  recentFull: number;
  /** Target length for generated passages, in words. */
  targetWords: number;
}

export const DEFAULT_PROMPT_OPTIONS: PromptOptions = { budgetTokens: 5000, recentFull: 2, targetWords: 220 };

/** ~4 characters per token is a good average for English with modern tokenizers. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

const RATING_RULES: Record<Story['rating'], string> = {
  general: 'Keep all content suitable for all ages.',
  teen: 'Keep content suitable for teenagers: no explicit sexual content and no graphic gore.',
  mature:
    'This story is for adults; mature themes are allowed where the story calls for them. Any sexual content must involve only adult characters.',
};

export function systemPrompt(story: Story): string {
  const s = story.setup;
  const parts = [
    'You are a skilled co-writer for an interactive, branching "choose your own adventure" story.',
    'Write vivid, coherent prose that stays consistent with the setup and the codex below.',
    'Reply with only the requested text: no preamble, no notes, no headings unless asked.',
    `Write in ${s.pov} person, ${s.tense} tense.`,
    RATING_RULES[story.rating],
  ];
  if (story.title) parts.push(`Story title: ${story.title}`);
  if (s.genre.trim()) parts.push(`Genre: ${s.genre.trim()}`);
  if (s.premise.trim()) parts.push(`Premise: ${s.premise.trim()}`);
  if (s.style.trim()) parts.push(`Style guide: ${s.style.trim()}`);
  if (s.aiInstructions.trim()) parts.push(`Author's instructions: ${s.aiInstructions.trim()}`);
  return parts.join('\n');
}

export interface ContextReport {
  codexIncluded: string[];
  codexDropped: string[];
  pathLength: number;
  summarized: number;
  tokens: number;
}

interface Built {
  context: string;
  report: ContextReport;
}

/** Plain text of a passage for the prompt, capped to keep one huge passage from eating the budget. */
function passageText(p: Passage, maxChars = 6000): string {
  const t = toPlainText(p.body);
  return t.length > maxChars ? '…' + t.slice(t.length - maxChars) : t;
}

/**
 * Story-so-far + codex for the passage `passageId`. `extraText` (e.g. the
 * choice the reader just took) also counts for codex triggering.
 */
export function buildContext(
  story: Story,
  passageId: string | null,
  opts: PromptOptions,
  extraText = '',
): Built {
  const path = passageId ? (pathTo(story, passageId) ?? [passageId]) : [];
  const passages = path.map((id) => story.passages[id]).filter((p): p is Passage => Boolean(p));
  const recent = passages.slice(-(opts.recentFull + 1));
  const older = passages.slice(0, Math.max(0, passages.length - recent.length));

  const recentBlocks = recent.map((p) => `## ${p.title}\n${passageText(p)}`);
  let summaryLines = older.map((p) => `- ${p.title}: ${p.summary.trim() || excerpt(p.body, 220)}`);

  const triggerText = [...recent.map((p) => `${p.title}\n${p.body}`), extraText].join('\n');
  const entries = triggeredEntries(Object.values(story.codex.entries), triggerText);
  const templates = new Map<string, CodexTemplate | undefined>();
  const codexBlocks = entries.map((e: CodexEntry) => {
    if (!templates.has(e.templateId)) templates.set(e.templateId, findTemplate(story, e.templateId));
    return { id: e.id, name: e.name, text: entryToPromptText(e, templates.get(e.templateId)) };
  });

  const assemble = () =>
    [
      codexBlocks.length ? `# Codex\n${codexBlocks.map((b) => b.text).join('\n\n')}` : '',
      summaryLines.length ? `# Earlier on this path\n${summaryLines.join('\n')}` : '',
      recentBlocks.length ? `# Most recent passages\n${recentBlocks.join('\n\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

  const dropped: string[] = [];
  let context = assemble();
  // Trim in order of least value: oldest summaries, then codex from the end,
  // then shorten the oldest "recent" passage. The current passage is kept.
  while (estimateTokens(context) > opts.budgetTokens) {
    if (summaryLines.length > 0) summaryLines = summaryLines.slice(1);
    else if (codexBlocks.length > 0) dropped.push(codexBlocks.pop()!.name);
    else if (recentBlocks.length > 1) recentBlocks.shift();
    else {
      const only = recentBlocks[0] ?? '';
      const keep = Math.max(200, opts.budgetTokens * 4 - 50);
      if (only.length <= keep) break;
      recentBlocks[0] = '…' + only.slice(only.length - keep);
    }
    context = assemble();
  }
  return {
    context,
    report: {
      codexIncluded: codexBlocks.map((b) => b.name),
      codexDropped: dropped,
      pathLength: passages.length,
      summarized: summaryLines.length,
      tokens: estimateTokens(context),
    },
  };
}

// ------------------------------------------------------------------ actions
export type AiAction =
  | { kind: 'continue'; passageId: string }
  | { kind: 'suggest-choices'; passageId: string; count: number }
  | { kind: 'write-for-choice'; passageId: string; choiceLabel: string }
  | { kind: 'rewrite'; passageId: string; instruction: string }
  | { kind: 'summarize'; passageId: string }
  | { kind: 'bridge'; fromId: string; toId: string }
  | { kind: 'flesh-out'; entryId: string; idea: string };

export interface BuiltPrompt {
  messages: ChatMessage[];
  report: ContextReport;
  maxTokens: number;
  temperature: number;
}

function wordsToTokens(words: number): number {
  return Math.min(4000, Math.round(words * 1.6) + 80);
}

export function buildPrompt(
  story: Story,
  action: AiAction,
  opts: PromptOptions = DEFAULT_PROMPT_OPTIONS,
): BuiltPrompt {
  const sys = systemPrompt(story);
  const words = opts.targetWords;
  const passage = (id: string) => {
    const p = story.passages[id];
    if (!p) throw new Error('That passage no longer exists.');
    return p;
  };
  const make = (context: Built, task: string, maxTokens: number, temperature = 0.85): BuiltPrompt => ({
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: `${context.context ? context.context + '\n\n' : ''}# Task\n${task}` },
    ],
    report: context.report,
    maxTokens,
    temperature,
  });

  switch (action.kind) {
    case 'continue': {
      const p = passage(action.passageId);
      const ctx = buildContext(story, p.id, opts);
      const task = p.body.trim()
        ? `Continue the passage "${p.title}" exactly where it stops, adding about ${words} words. Do not repeat existing text and do not write choices.`
        : `Write the passage "${p.title}" (about ${words} words). Do not write choices.`;
      return make(ctx, task, wordsToTokens(words));
    }
    case 'suggest-choices': {
      const p = passage(action.passageId);
      const ctx = buildContext(story, p.id, opts);
      const existing = p.choices.map((c) => c.label).filter(Boolean);
      const task = [
        `Suggest ${action.count} distinct, interesting choices the reader could make at the end of "${p.title}".`,
        existing.length
          ? `Avoid repeating these existing choices: ${existing.map((c) => `"${c}"`).join(', ')}.`
          : '',
        'Respond with ONLY a JSON array, no other text, like:',
        '[{"label": "Open the sealed door", "idea": "One sentence on what happens next."}]',
        'Keep each label under 12 words, written as an action the reader takes.',
      ]
        .filter(Boolean)
        .join('\n');
      return make(ctx, task, 400, 0.9);
    }
    case 'write-for-choice': {
      const p = passage(action.passageId);
      const ctx = buildContext(story, p.id, opts, action.choiceLabel);
      const task = [
        `At the end of "${p.title}" the reader chose: "${action.choiceLabel}".`,
        `Write the next passage (about ${words} words) showing what happens because of that choice. Do not write choices.`,
        'Start your reply with a short title on its own line in the form "TITLE: <title>", then a blank line, then the passage.',
      ].join('\n');
      return make(ctx, task, wordsToTokens(words) + 30);
    }
    case 'rewrite': {
      const p = passage(action.passageId);
      const ctx = buildContext(story, p.id, opts);
      const task = `Rewrite the passage "${p.title}" following this instruction: ${action.instruction.trim() || 'improve the prose'}.\nKeep the same events unless the instruction says otherwise. Reply with the full rewritten passage only.`;
      return make(
        ctx,
        task,
        wordsToTokens(Math.max(words, Math.round(p.body.split(/\s+/).length * 1.3))),
        0.7,
      );
    }
    case 'summarize': {
      const p = passage(action.passageId);
      const task = `Summarize what happens in this passage in one or two sentences (under 50 words), for use as a recap.\n\n## ${p.title}\n${passageText(p, 12000)}`;
      return {
        messages: [
          { role: 'system', content: 'You write short, factual story recaps. Reply with the recap only.' },
          { role: 'user', content: task },
        ],
        report: {
          codexIncluded: [],
          codexDropped: [],
          pathLength: 1,
          summarized: 0,
          tokens: estimateTokens(task),
        },
        maxTokens: 120,
        temperature: 0.3,
      };
    }
    case 'bridge': {
      const from = passage(action.fromId);
      const to = passage(action.toId);
      const ctx = buildContext(story, from.id, opts, `${to.title}\n${to.body}`);
      const task = [
        `Write a passage (about ${words} words) that connects "${from.title}" to the later passage below, so the story flows naturally between them.`,
        `## Later passage: ${to.title}\n${passageText(to, 3000)}`,
        'Start your reply with "TITLE: <title>", then a blank line, then the passage. Do not write choices.',
      ].join('\n');
      return make(ctx, task, wordsToTokens(words) + 30);
    }
    case 'flesh-out': {
      const entry = story.codex.entries[action.entryId];
      if (!entry) throw new Error('That codex entry no longer exists.');
      const template = findTemplate(story, entry.templateId);
      const fields = template?.fields ?? [
        { key: 'content', label: 'Content', kind: 'longtext' as const, placeholder: '' },
      ];
      const ctx = buildContext(story, null, opts, entry.name);
      const current = fields
        .map((f) => [f.key, (entry.fields[f.key] ?? '').trim()] as const)
        .filter(([, v]) => v);
      const task = [
        `Flesh out the ${template?.name ?? 'codex entry'} "${entry.name}" for this story.`,
        action.idea.trim() ? `Author's idea: ${action.idea.trim()}` : '',
        current.length
          ? `Keep and build on what is already written: ${JSON.stringify(Object.fromEntries(current))}`
          : '',
        `Respond with ONLY a JSON object with these keys: ${fields.map((f) => `"${f.key}" (${f.label})`).join(', ')}.`,
        'Each value must be a string. Use short paragraphs; for list fields put one item per line.',
        story.rating !== 'mature' ? '' : 'If the entry is a character, include an "age" that is 18 or older.',
      ]
        .filter(Boolean)
        .join('\n');
      return make(ctx, task, 900, 0.85);
    }
  }
}

// ------------------------------------------------------------------ output parsing
function stripFences(text: string): string {
  return text.replace(/```(?:json|JSON)?\s*([\s\S]*?)```/g, '$1').trim();
}

/** Finds the first balanced JSON value starting with `open` and parses it. */
function extractJson(text: string, open: '[' | '{'): unknown {
  const s = stripFences(text);
  const close = open === '[' ? ']' : '}';
  for (let start = s.indexOf(open); start >= 0; start = s.indexOf(open, start + 1)) {
    let depth = 0;
    let inStr = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (c === '\\') i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === open) depth++;
      else if (c === close && --depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  return undefined;
}

export interface SuggestedChoice {
  label: string;
  idea: string;
}

/** Parses suggested choices: JSON first, then a numbered/bulleted list as a fallback. */
export function parseChoices(text: string, max = 6): SuggestedChoice[] {
  const clean = (s: string) =>
    s
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2')
      .slice(0, 200);
  const json = extractJson(text, '[');
  let out: SuggestedChoice[] = [];
  if (Array.isArray(json)) {
    out = json
      .map((item) =>
        typeof item === 'string'
          ? { label: clean(item), idea: '' }
          : {
              label: clean(
                String(
                  (item as Record<string, unknown>)?.label ?? (item as Record<string, unknown>)?.choice ?? '',
                ),
              ),
              idea: clean(
                String(
                  (item as Record<string, unknown>)?.idea ??
                    (item as Record<string, unknown>)?.description ??
                    '',
                ),
              ),
            },
      )
      .filter((c) => c.label);
  }
  if (out.length === 0) {
    out = stripFences(text)
      .split('\n')
      .map((line) => /^\s*(?:\d+[.)]|[-*•])\s+(.+)$/.exec(line)?.[1])
      .filter((l): l is string => Boolean(l))
      .map((l) => {
        const [label, ...rest] = l.split(/\s*:\s+|\s+[-–—]\s+/);
        return { label: clean((label ?? '').replace(/\*\*/g, '')), idea: clean(rest.join(' - ')) };
      })
      .filter((c) => c.label);
  }
  const seen = new Set<string>();
  return out.filter((c) => !seen.has(c.label.toLowerCase()) && seen.add(c.label.toLowerCase())).slice(0, max);
}

/** Splits "TITLE: x\n\nbody" replies. Title falls back to `fallback`. */
export function parseTitled(text: string, fallback: string): { title: string; body: string } {
  const t = text.trim();
  const m = /^\s*(?:#+\s*)?\**\s*title\s*\**\s*:\s*\**(.+?)\**\s*(?:\n|$)/i.exec(t);
  if (!m) return { title: fallback, body: t };
  const title =
    m[1]!
      .trim()
      .replace(/^["']|["']$/g, '')
      .slice(0, 120) || fallback;
  return { title, body: t.slice(m[0].length).trim() };
}

/** Parses flesh-out output into field values, keeping only known keys with string values. */
export function parseFields(text: string, keys: string[]): Record<string, string> {
  const json = extractJson(text, '{');
  const out: Record<string, string> = {};
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    for (const k of keys) {
      const v = (json as Record<string, unknown>)[k];
      if (typeof v === 'string' && v.trim()) out[k] = v.trim();
      else if (Array.isArray(v)) out[k] = v.map(String).join('\n');
      else if (typeof v === 'number') out[k] = String(v);
    }
  }
  return out;
}
