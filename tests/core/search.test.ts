import { describe, expect, it } from 'vitest';
import { createEntry } from '../../src/core/codex';
import { storySchema } from '../../src/core/model';
import { updatePassage, upsertEntry } from '../../src/core/ops';
import { MAX_HITS, replaceInStory, searchRegex, searchStory } from '../../src/core/search';
import { largeStory } from '../helpers/large';
import { sampleStory } from '../helpers/story';

function story() {
  let { story: s, ids } = sampleStory();
  s = updatePassage(s, ids.left, { body: 'The toll keeper waits. Toll! tollbooth', notes: 'toll note' });
  s = upsertEntry(s, { ...createEntry('character', 'Toll Keeper'), fields: { voice: 'Says "toll" a lot' } });
  return { s, ids };
}

describe('search (W5)', () => {
  it('finds matches in passages, choices and the codex with counts and snippets', () => {
    const { s, ids } = story();
    const hits = searchStory(s, 'toll');
    const body = hits.find((h) => h.id === ids.left && h.field === 'body')!;
    expect(body.count).toBe(3);
    expect(body.snippet).toContain('toll keeper');
    expect(hits.some((h) => h.field === 'choice' && h.label === 'Go right')).toBe(true); // "Pay toll"
    expect(hits.some((h) => h.field === 'notes')).toBe(true);
    expect(hits.some((h) => h.kind === 'codex' && h.field === 'codex-name')).toBe(true);
    expect(hits.some((h) => h.kind === 'codex' && h.sub === 'voice')).toBe(true);
  });

  it('supports match case and whole words', () => {
    const { s, ids } = story();
    const ci = searchStory(s, 'Toll', { caseSensitive: true }).find(
      (h) => h.id === ids.left && h.field === 'body',
    )!;
    expect(ci.count).toBe(1);
    const ww = searchStory(s, 'toll', { wholeWord: true }).find(
      (h) => h.id === ids.left && h.field === 'body',
    )!;
    expect(ww.count).toBe(2); // not "tollbooth"
  });

  it('treats the query literally', () => {
    const { s, ids } = story();
    const t = updatePassage(s, ids.start, { body: 'Costs $5 (maybe) [x].*' });
    expect(searchStory(t, '(maybe)')).toHaveLength(1);
    expect(searchStory(t, '.*')).toHaveLength(1);
    expect(searchStory(t, '')).toEqual([]);
    expect(searchRegex('')).toBeNull();
  });

  it('caps the number of hits', () => {
    expect(searchStory(largeStory(1000, 5), 'Harbor').length).toBeLessThanOrEqual(MAX_HITS);
  });
});

describe('replace (W5)', () => {
  it('replaces everywhere, literally, and returns a valid story', () => {
    const { s, ids } = story();
    const { story: r, count } = replaceInStory(s, 'toll', '$&-fee', { wholeWord: true });
    expect(count).toBe(8); // 2 in body, notes, "A toll bridge.", "Pay toll" title + choice, codex name + voice
    expect(r.passages[ids.left]!.body).toBe('The $&-fee keeper waits. $&-fee! tollbooth');
    expect(storySchema.safeParse(r).success).toBe(true);
    expect(r.passages[ids.start]).toBe(s.passages[ids.start]); // untouched passages keep identity
  });

  it('never empties a codex name and is a no-op without matches', () => {
    const { s } = story();
    const { story: r } = replaceInStory(s, 'Toll Keeper', '', {});
    expect(Object.values(r.codex.entries)[0]!.name).toBe('Toll Keeper');
    expect(replaceInStory(s, 'zzz', 'y')).toEqual({ story: s, count: 0 });
    expect(replaceInStory(s, '', 'y').count).toBe(0);
  });
});
