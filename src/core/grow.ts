/**
 * W1 "Grow branch": the AI drafts a subtree under a passage (choices, then
 * the passages behind them, level by level) into a REVIEW QUEUE. Nothing is
 * added to the real story until the author accepts drafts with applyDrafts().
 *
 * Generation works on a private working copy of the story, so deeper drafts
 * get proper context (the AI sees the drafted passages above them on the path).
 * Requests are strictly sequential and stop at `maxPassages`, so free tiers
 * with tight rate limits are respected, and the run can be cancelled at any time.
 */
import type { Story } from './model';
import { addChildPassage } from './ops';
import {
  buildPrompt,
  parseChoices,
  parseTitled,
  type BuiltPrompt,
  type PromptOptions,
  type PromptTemplates,
} from './prompt';

export interface GrowOptions {
  /** Levels below the root to draft (1-3). */
  depth: number;
  /** Choices drafted per passage (1-4). */
  breadth: number;
  /** Hard cap on drafted passages for the whole run (1-20). */
  maxPassages: number;
}

export const DEFAULT_GROW: GrowOptions = { depth: 2, breadth: 2, maxPassages: 6 };

export type DraftStatus = 'pending' | 'accepted' | 'rejected';

export interface DraftPassage {
  /** Draft id (also its id in the working copy). */
  key: string;
  /** Parent draft key, or null when the parent is the root passage. */
  parentKey: string | null;
  choiceLabel: string;
  title: string;
  body: string;
  depth: number;
  status: DraftStatus;
}

export interface GrowStep {
  kind: 'suggest' | 'write';
  label: string;
  /** Passages drafted so far. */
  drafted: number;
  max: number;
}

export type Complete = (prompt: BuiltPrompt, step: GrowStep) => Promise<string>;

export interface GrowResult {
  drafts: DraftPassage[];
  requests: number;
  /** Estimated prompt tokens sent (sum of context estimates). */
  promptTokens: number;
  /** Set when the run ended early because of an error or cancellation. */
  stoppedReason: string | null;
}

export function clampGrow(o: Partial<GrowOptions>): GrowOptions {
  const n = (v: number | undefined, d: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? (v as number) : d)));
  return {
    depth: n(o.depth, DEFAULT_GROW.depth, 1, 3),
    breadth: n(o.breadth, DEFAULT_GROW.breadth, 1, 4),
    maxPassages: n(o.maxPassages, DEFAULT_GROW.maxPassages, 1, 20),
  };
}

/** Upper bound of requests a run can make (one suggestion + one write per passage). */
export function estimateRequests(o: GrowOptions): number {
  let total = 0;
  let level = 1;
  let passages = 0;
  for (let d = 0; d < o.depth && passages < o.maxPassages; d++) {
    const kids = Math.min(level * o.breadth, o.maxPassages - passages);
    total += level + kids; // suggestions for each parent at this level + writes
    passages += kids;
    level = kids;
  }
  return total;
}

export async function growBranch(
  story: Story,
  rootId: string,
  options: Partial<GrowOptions>,
  complete: Complete,
  promptOptions?: PromptOptions,
  hooks: { onDraft?: (d: DraftPassage) => void; signal?: AbortSignal; templates?: PromptTemplates } = {},
): Promise<GrowResult> {
  const opts = clampGrow(options);
  if (!story.passages[rootId]) throw new Error('That passage no longer exists.');
  let working = story;
  const drafts: DraftPassage[] = [];
  let requests = 0;
  let promptTokens = 0;
  const queue: { id: string; key: string | null; depth: number }[] = [{ id: rootId, key: null, depth: 0 }];

  const ask = async (prompt: BuiltPrompt, step: GrowStep) => {
    if (hooks.signal?.aborted) throw new Error('Stopped.');
    requests++;
    promptTokens += prompt.report.tokens;
    return complete(prompt, step);
  };

  try {
    for (let head = 0; head < queue.length && drafts.length < opts.maxPassages; head++) {
      const node = queue[head]!;
      if (node.depth >= opts.depth) continue;
      const parent = working.passages[node.id]!;
      const suggestion = await ask(
        buildPrompt(
          working,
          { kind: 'suggest-choices', passageId: node.id, count: opts.breadth },
          promptOptions,
          hooks.templates,
        ),
        { kind: 'suggest', label: parent.title, drafted: drafts.length, max: opts.maxPassages },
      );
      const choices = parseChoices(suggestion, opts.breadth);
      for (const c of choices) {
        if (drafts.length >= opts.maxPassages) break;
        const reply = await ask(
          buildPrompt(
            working,
            { kind: 'write-for-choice', passageId: node.id, choiceLabel: c.label },
            promptOptions,
            hooks.templates,
          ),
          { kind: 'write', label: c.label, drafted: drafts.length, max: opts.maxPassages },
        );
        const { title, body } = parseTitled(reply, c.label.slice(0, 60));
        if (!body.trim()) continue;
        const r = addChildPassage(working, node.id, c.label, { title, body });
        working = r.story;
        const draft: DraftPassage = {
          key: r.passage.id,
          parentKey: node.key,
          choiceLabel: c.label,
          title: r.passage.title,
          body,
          depth: node.depth + 1,
          status: 'pending',
        };
        drafts.push(draft);
        hooks.onDraft?.(draft);
        queue.push({ id: r.passage.id, key: r.passage.id, depth: node.depth + 1 });
      }
    }
    return { drafts, requests, promptTokens, stoppedReason: null };
  } catch (e) {
    return { drafts, requests, promptTokens, stoppedReason: e instanceof Error ? e.message : String(e) };
  }
}

/** A draft is usable only if it and all its ancestors are accepted. */
export function effectiveStatus(drafts: DraftPassage[], key: string): DraftStatus {
  const byKey = new Map(drafts.map((d) => [d.key, d]));
  let status: DraftStatus = 'accepted';
  for (let d = byKey.get(key); d; d = d.parentKey ? byKey.get(d.parentKey) : undefined) {
    if (d.status === 'rejected') return 'rejected';
    if (d.status === 'pending') status = 'pending';
  }
  return status;
}

/**
 * Adds accepted drafts (whose ancestors are all accepted) to the story under
 * `rootId`, linking each with its choice. Returns the new story and how many
 * passages were created. Works on the CURRENT story, so edits made while
 * reviewing are kept.
 */
export function applyDrafts(
  story: Story,
  rootId: string,
  drafts: DraftPassage[],
): { story: Story; created: string[] } {
  if (!story.passages[rootId]) throw new Error('The passage this branch grows from no longer exists.');
  const realId = new Map<string | null, string>([[null, rootId]]);
  const created: string[] = [];
  let next = story;
  for (const d of drafts) {
    if (effectiveStatus(drafts, d.key) !== 'accepted') continue;
    const parent = realId.get(d.parentKey);
    if (!parent) continue;
    const r = addChildPassage(next, parent, d.choiceLabel, {
      title: d.title.trim() || d.choiceLabel.slice(0, 60),
      body: d.body,
    });
    next = r.story;
    realId.set(d.key, r.passage.id);
    created.push(r.passage.id);
  }
  return { story: next, created };
}
