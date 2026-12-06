import { describe, expect, it, vi } from 'vitest';
import { createEntry } from '../../src/core/codex';
import {
  applyDrafts,
  clampGrow,
  effectiveStatus,
  estimateRequests,
  growBranch,
  type Complete,
  type DraftPassage,
} from '../../src/core/grow';
import { storySchema } from '../../src/core/model';
import { deletePassage, updateMeta, updatePassage, upsertEntry } from '../../src/core/ops';
import {
  buildPrompt,
  DEFAULT_TEMPLATES,
  fillTemplate,
  systemPrompt,
  TEMPLATE_KEYS,
  TEMPLATE_PLACEHOLDERS,
} from '../../src/core/prompt';
import { sampleStory } from '../helpers/story';

/** Fake model: suggests "A"/"B" style choices and writes titled passages, recording prompts. */
function fakeModel() {
  const prompts: string[] = [];
  let n = 0;
  const complete: Complete = async (prompt, step) => {
    prompts.push(prompt.messages[1]!.content);
    if (step.kind === 'suggest')
      return `[{"label":"Option ${++n}a","idea":"x"},{"label":"Option ${n}b","idea":"y"},{"label":"Option ${n}c","idea":"z"}]`;
    return `TITLE: About ${step.label}\n\nText for ${step.label}.`;
  };
  return { complete: vi.fn(complete), prompts };
}

describe('growBranch (W1)', () => {
  it('drafts a subtree breadth-first without touching the story', async () => {
    const { story, ids } = sampleStory();
    const before = structuredClone(story);
    const m = fakeModel();
    const res = await growBranch(story, ids.left, { depth: 2, breadth: 2, maxPassages: 6 }, m.complete);
    expect(story).toEqual(before);
    expect(res.drafts).toHaveLength(6);
    expect(res.drafts.map((d) => d.depth)).toEqual([1, 1, 2, 2, 2, 2]);
    expect(res.drafts[2]!.parentKey).toBe(res.drafts[0]!.key);
    expect(res.drafts[0]).toMatchObject({
      title: 'About Option 1a',
      body: 'Text for Option 1a.',
      status: 'pending',
    });
    expect(res.requests).toBe(9); // 3 suggestions + 6 writes
    expect(res.stoppedReason).toBeNull();
    expect(res.promptTokens).toBeGreaterThan(0);
  });

  it('gives deeper drafts the drafted passages above them as context', async () => {
    const { story, ids } = sampleStory();
    const m = fakeModel();
    await growBranch(story, ids.left, { depth: 2, breadth: 1, maxPassages: 2 }, m.complete);
    // Last prompt (writing level 2) must contain the level-1 draft text.
    expect(m.prompts.at(-1)).toContain('Text for Option 1a.');
  });

  it('respects the passage cap, depth limit and breadth', async () => {
    const { story, ids } = sampleStory();
    const res = await growBranch(
      story,
      ids.left,
      { depth: 1, breadth: 3, maxPassages: 2 },
      fakeModel().complete,
    );
    expect(res.drafts).toHaveLength(2);
    expect(res.drafts.every((d) => d.depth === 1)).toBe(true);
  });

  it('stops cleanly on cancel or errors and keeps what was drafted', async () => {
    const { story, ids } = sampleStory();
    const ctrl = new AbortController();
    let calls = 0;
    const res = await growBranch(
      story,
      ids.left,
      { depth: 3, breadth: 2, maxPassages: 10 },
      async (_p, step) => {
        if (++calls === 3) ctrl.abort();
        return step.kind === 'suggest' ? '["One","Two"]' : 'Some text';
      },
      undefined,
      { signal: ctrl.signal },
    );
    expect(res.stoppedReason).toBe('Stopped.');
    expect(res.drafts.length).toBe(2);
    const failing = await growBranch(story, ids.left, {}, async () => {
      throw new Error('rate limit');
    });
    expect(failing).toMatchObject({ drafts: [], stoppedReason: 'rate limit' });
  });

  it('skips unusable model output', async () => {
    const { story, ids } = sampleStory();
    const res = await growBranch(story, ids.left, { depth: 1, breadth: 2 }, async (_p, step) =>
      step.kind === 'suggest' ? '["Fine", "Empty"]' : step.label === 'Empty' ? 'TITLE: Nothing' : 'Body',
    );
    expect(res.drafts.map((d) => d.choiceLabel)).toEqual(['Fine']);
  });

  it('refuses a missing root', async () => {
    await expect(growBranch(sampleStory().story, 'ghost', {}, fakeModel().complete)).rejects.toThrow(
      /no longer exists/,
    );
  });

  it('clamps options and estimates requests', () => {
    expect(clampGrow({ depth: 9, breadth: 0, maxPassages: NaN })).toEqual({
      depth: 3,
      breadth: 1,
      maxPassages: 6,
    });
    expect(estimateRequests({ depth: 2, breadth: 2, maxPassages: 6 })).toBe(9);
    expect(estimateRequests({ depth: 1, breadth: 3, maxPassages: 2 })).toBe(3);
  });
});

describe('review queue', () => {
  async function drafted() {
    const { story, ids } = sampleStory();
    const res = await growBranch(
      story,
      ids.left,
      { depth: 2, breadth: 2, maxPassages: 6 },
      fakeModel().complete,
    );
    return { story, ids, drafts: res.drafts };
  }
  const set = (ds: DraftPassage[], i: number, status: DraftPassage['status']) =>
    ds.map((d, j) => (j === i ? { ...d, status } : d));

  it('rejecting a draft also skips its children', async () => {
    const { drafts } = await drafted();
    const all = drafts.map((d) => ({ ...d, status: 'accepted' as const }));
    const rejected = set(all, 0, 'rejected');
    expect(effectiveStatus(rejected, rejected[2]!.key)).toBe('rejected');
    expect(effectiveStatus(rejected, rejected[4]!.key)).toBe('accepted');
    expect(effectiveStatus(set(all, 1, 'pending'), all[4]!.key)).toBe('pending');
  });

  it('applies only accepted drafts, linked under the right parents, with edits kept', async () => {
    const { story, ids, drafts } = await drafted();
    let review = drafts.map((d) => ({ ...d, status: 'accepted' as const })) as DraftPassage[];
    review = set(review, 1, 'rejected'); // drops draft 1 and its two children
    review = review.map((d, i) => (i === 0 ? { ...d, title: 'Edited title', body: 'Edited body' } : d));
    const { story: next, created } = applyDrafts(story, ids.left, review);
    expect(created).toHaveLength(3);
    expect(storySchema.safeParse(next).success).toBe(true);
    const left = next.passages[ids.left]!;
    expect(left.ending).toBe(false);
    expect(left.choices.map((c) => c.label)).toEqual(['Option 1a']);
    const child = next.passages[left.choices[0]!.target!]!;
    expect(child).toMatchObject({ title: 'Edited title', body: 'Edited body' });
    expect(child.choices).toHaveLength(2);
  });

  it('works on the current story (edits made during review survive) and checks the root', async () => {
    const { story, ids, drafts } = await drafted();
    const accepted = drafts.map((d) => ({ ...d, status: 'accepted' as const }));
    const edited = updatePassage(story, ids.start, { body: 'Changed meanwhile' });
    const { story: next } = applyDrafts(edited, ids.left, accepted);
    expect(next.passages[ids.start]!.body).toBe('Changed meanwhile');
    expect(() => applyDrafts(deletePassage(story, ids.left), ids.left, accepted)).toThrow(/no longer exists/);
    expect(applyDrafts(story, ids.left, drafts).created).toEqual([]); // all pending
  });
});

describe('prompt templates (W3)', () => {
  it('has a default and placeholder list for every key', () => {
    for (const k of TEMPLATE_KEYS) {
      expect(DEFAULT_TEMPLATES[k].length).toBeGreaterThan(10);
      expect(TEMPLATE_PLACEHOLDERS[k].length).toBeGreaterThan(0);
    }
  });

  it('fills placeholders once, drops empty placeholder lines, keeps unknown ones', () => {
    expect(fillTemplate('A {{x}} {{ y }} {{z}}', { x: '1', y: '{{x}}' })).toBe('A 1 {{x}} {{z}}');
    expect(fillTemplate('one\n{{empty}}\ntwo', { empty: '' })).toBe('one\ntwo');
    expect(fillTemplate('keep {{empty}} inline', { empty: '' })).toBe('keep  inline');
  });

  it('uses custom templates, with context placement under author control', () => {
    const { story, ids } = sampleStory();
    const p = buildPrompt(story, { kind: 'continue', passageId: ids.start }, undefined, {
      continue: 'Please extend "{{title}}" by {{words}} words.',
    });
    expect(p.messages[1]!.content).toMatch(/# Task\nPlease extend "Beginning" by 220 words\.$/);
    const q = buildPrompt(story, { kind: 'continue', passageId: ids.start }, undefined, {
      continue: 'TASK FIRST\n{{context}}',
    });
    expect(q.messages[1]!.content.startsWith('TASK FIRST\n# Most recent passages')).toBe(true);
    expect(q.messages[1]!.content).not.toContain('# Task');
    // Blank custom templates fall back to the default.
    const r = buildPrompt(story, { kind: 'continue', passageId: ids.start }, undefined, { continue: '   ' });
    expect(r.messages[1]!.content).toContain('Continue the passage "Beginning"');
  });

  it('never lets a custom template remove the rating rule or the adult-age rule', () => {
    let { story } = sampleStory();
    story = updateMeta(story, { rating: 'mature' });
    expect(systemPrompt(story, { system: 'Just write.' })).toMatch(/Just write\.\n.*only adult characters/);
    const e = createEntry('character', 'Mira');
    story = upsertEntry(story, e);
    const p = buildPrompt(story, { kind: 'flesh-out', entryId: e.id, idea: '' }, undefined, {
      'flesh-out': 'Describe {{entry_name}}.',
    });
    expect(p.messages[1]!.content).toMatch(/Describe Mira\.\n.*18 or older/);
    expect(systemPrompt(updateMeta(story, { rating: 'general' }), { system: 'x' })).toContain(
      'suitable for all ages',
    );
  });
});
