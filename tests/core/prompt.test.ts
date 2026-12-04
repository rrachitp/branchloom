import { describe, expect, it } from 'vitest';
import { createEntry } from '../../src/core/codex';
import { addChildPassage, updateMeta, updatePassage, updateSetup, upsertEntry } from '../../src/core/ops';
import {
  buildContext,
  buildPrompt,
  DEFAULT_PROMPT_OPTIONS,
  estimateTokens,
  parseChoices,
  parseFields,
  parseTitled,
  systemPrompt,
} from '../../src/core/prompt';
import { sampleStory } from '../helpers/story';

function storyWithCodex() {
  let { story, ids } = sampleStory();
  const troll = {
    ...createEntry('character', 'Grumble'),
    keywords: ['troll'],
    fields: { personality: 'Greedy' },
  };
  const unrelated = { ...createEntry('location', 'Moon Palace'), fields: { description: 'Far away' } };
  const rules = {
    ...createEntry('lore', 'Magic'),
    alwaysInclude: true,
    fields: { content: 'Magic costs memories' },
  };
  story = upsertEntry(upsertEntry(upsertEntry(story, troll), unrelated), rules);
  story = updatePassage(story, ids.right, { body: 'A troll guards the toll bridge.', summary: '' });
  return { story, ids };
}

describe('systemPrompt', () => {
  it('includes setup and rating rules', () => {
    let { story } = sampleStory();
    story = updateSetup(story, {
      genre: 'Fantasy',
      premise: 'A lost heir',
      pov: 'first',
      tense: 'past',
      aiInstructions: 'No puns',
    });
    const sp = systemPrompt(story);
    expect(sp).toContain('first person, past tense');
    expect(sp).toContain('Genre: Fantasy');
    expect(sp).toContain('No puns');
    expect(sp).toContain('suitable for all ages');
    expect(systemPrompt(updateMeta(story, { rating: 'mature' }))).toMatch(/only adult characters/);
    expect(systemPrompt(updateMeta(story, { rating: 'teen' }))).toMatch(/teenagers/);
  });
});

describe('buildContext', () => {
  it('uses only the current path and triggered codex entries', () => {
    const { story, ids } = storyWithCodex();
    const { context, report } = buildContext(story, ids.bridge, DEFAULT_PROMPT_OPTIONS);
    expect(context).toContain('A troll guards');
    expect(context).toContain('[Character: Grumble]');
    expect(context).toContain('Magic costs memories');
    expect(context).not.toContain('Moon Palace');
    expect(context).not.toContain('quiet meadow'); // the other branch
    expect(report.codexIncluded).toEqual(['Magic', 'Grumble']);
    expect(report.pathLength).toBe(3);
  });

  it('summarizes older passages and prefers author summaries', () => {
    let { story, ids } = storyWithCodex();
    story = updatePassage(story, ids.start, { summary: 'The hero reached a fork.' });
    const { context, report } = buildContext(story, ids.bridge, { ...DEFAULT_PROMPT_OPTIONS, recentFull: 1 });
    expect(context).toContain('# Earlier on this path\n- Beginning: The hero reached a fork.');
    expect(report.summarized).toBe(1);
  });

  it('stays within the token budget, dropping the least important parts first', () => {
    let { story, ids } = storyWithCodex();
    story = updatePassage(story, ids.bridge, { body: 'troll '.repeat(3000) });
    const opts = { ...DEFAULT_PROMPT_OPTIONS, budgetTokens: 300 };
    const { context, report } = buildContext(story, ids.bridge, opts);
    expect(estimateTokens(context)).toBeLessThanOrEqual(310);
    expect(report.codexDropped.length).toBeGreaterThan(0);
    expect(context).toContain('troll');
  });

  it('extra text (the chosen action) triggers codex entries', () => {
    const { story, ids } = storyWithCodex();
    const { report } = buildContext(story, ids.left, DEFAULT_PROMPT_OPTIONS, 'Fly to the Moon Palace');
    expect(report.codexIncluded).toContain('Moon Palace');
  });

  it('handles unreachable passages and no passage', () => {
    let { story } = storyWithCodex();
    const orphan = addChildPassage(story, story.startPassageId!, 'x');
    story = { ...orphan.story, startPassageId: null };
    expect(buildContext(story, orphan.passage.id, DEFAULT_PROMPT_OPTIONS).report.pathLength).toBe(1);
    expect(buildContext(story, null, DEFAULT_PROMPT_OPTIONS).report.pathLength).toBe(0);
  });
});

describe('buildPrompt', () => {
  const { story, ids } = storyWithCodex();

  it.each([
    [{ kind: 'continue', passageId: ids.right }, /Continue the passage/],
    [{ kind: 'suggest-choices', passageId: ids.right, count: 3 }, /Suggest 3 distinct/],
    [
      { kind: 'write-for-choice', passageId: ids.right, choiceLabel: 'Fight the troll' },
      /reader chose: "Fight the troll"/,
    ],
    [{ kind: 'rewrite', passageId: ids.right, instruction: 'make it scary' }, /make it scary/],
    [{ kind: 'summarize', passageId: ids.right }, /one or two sentences/],
    [{ kind: 'bridge', fromId: ids.start, toId: ids.bridge }, /connects "Beginning"/],
  ] as const)('%o', (action, pattern) => {
    const p = buildPrompt(story, action);
    expect(p.messages.at(-1)!.content).toMatch(pattern);
    expect(p.messages[0]!.role).toBe('system');
    expect(p.maxTokens).toBeGreaterThan(50);
  });

  it('asks to write a passage from scratch when the body is empty', () => {
    const s = updatePassage(story, ids.left, { body: '' });
    expect(buildPrompt(s, { kind: 'continue', passageId: ids.left }).messages[1]!.content).toMatch(
      /Write the passage/,
    );
  });

  it('mentions existing choices so suggestions do not repeat them', () => {
    const p = buildPrompt(story, { kind: 'suggest-choices', passageId: ids.start, count: 2 });
    expect(p.messages[1]!.content).toContain('"Go left"');
  });

  it('flesh-out asks for template keys and builds on existing values', () => {
    const entry = Object.values(story.codex.entries).find((e) => e.name === 'Grumble')!;
    const p = buildPrompt(story, { kind: 'flesh-out', entryId: entry.id, idea: 'secretly kind' });
    const text = p.messages[1]!.content;
    expect(text).toContain('"appearance" (Appearance)');
    expect(text).toContain('secretly kind');
    expect(text).toContain('Greedy');
    const mature = buildPrompt(updateMeta(story, { rating: 'mature' }), {
      kind: 'flesh-out',
      entryId: entry.id,
      idea: '',
    });
    expect(mature.messages[1]!.content).toMatch(/18 or older/);
  });

  it('throws for missing passages or entries', () => {
    expect(() => buildPrompt(story, { kind: 'continue', passageId: 'ghost' })).toThrow(/no longer exists/);
    expect(() => buildPrompt(story, { kind: 'flesh-out', entryId: 'ghost', idea: '' })).toThrow(
      /no longer exists/,
    );
  });
});

describe('output parsers', () => {
  it('parses JSON choices, even wrapped in prose or code fences', () => {
    const text =
      'Sure!\n```json\n[{"label":"Run","idea":"You flee."},{"label":"Hide","idea":"Under the bed"}]\n```';
    expect(parseChoices(text)).toEqual([
      { label: 'Run', idea: 'You flee.' },
      { label: 'Hide', idea: 'Under the bed' },
    ]);
    expect(parseChoices('["Run", "run", "Jump"]').map((c) => c.label)).toEqual(['Run', 'Jump']);
    expect(parseChoices('[{"choice":"Swim","description":"wet"}]')).toEqual([{ label: 'Swim', idea: 'wet' }]);
  });

  it('falls back to numbered or bulleted lists', () => {
    expect(parseChoices('1. **Run** - you flee\n2) Hide: under the bed\n- Sing')).toEqual([
      { label: 'Run', idea: 'you flee' },
      { label: 'Hide', idea: 'under the bed' },
      { label: 'Sing', idea: '' },
    ]);
    expect(parseChoices('nothing useful')).toEqual([]);
    expect(parseChoices('[broken json')).toEqual([]);
  });

  it('copes with brackets inside JSON strings', () => {
    expect(parseChoices('[{"label":"Say \\"[hi]\\"","idea":"x"}]')[0]!.label).toBe('Say "[hi]"');
  });

  it('parses titled passages', () => {
    expect(parseTitled('TITLE: The Cave\n\nIt was dark.', 'x')).toEqual({
      title: 'The Cave',
      body: 'It was dark.',
    });
    expect(parseTitled('**Title:** "Dawn"\nLight.', 'x')).toEqual({ title: 'Dawn', body: 'Light.' });
    expect(parseTitled('## Title: Dusk\nDark.', 'x').title).toBe('Dusk');
    expect(parseTitled('Just text.', 'Fallback')).toEqual({ title: 'Fallback', body: 'Just text.' });
  });

  it('parses flesh-out fields, keeping only known keys', () => {
    const out = parseFields(
      '{"age": 40, "appearance": "Tall", "relationships": ["A", "B"], "evil": "x", "voice": ""}',
      ['age', 'appearance', 'relationships', 'voice'],
    );
    expect(out).toEqual({ age: '40', appearance: 'Tall', relationships: 'A\nB' });
    expect(parseFields('no json', ['a'])).toEqual({});
    expect(parseFields('[1,2]', ['a'])).toEqual({});
  });
});
