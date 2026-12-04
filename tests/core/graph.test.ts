import { describe, expect, it } from 'vitest';
import { analyze, parentsOf, pathTo, reachableFrom } from '../../src/core/graph';
import {
  addChoice,
  addPassage,
  createStory,
  deletePassage,
  updateChoice,
  updatePassage,
} from '../../src/core/ops';
import { sampleStory } from '../helpers/story';

describe('analyze', () => {
  it('reports no errors for the sample story', () => {
    const { story } = sampleStory();
    const a = analyze(story);
    expect(a.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(a.stats).toMatchObject({ passages: 4, choices: 4, endings: 2, variables: 2 });
    expect(a.stats.words).toBeGreaterThan(10);
    expect(a.endings).toHaveLength(2);
  });

  it('finds dead ends, unreachable and empty passages', () => {
    let { story } = sampleStory();
    let lonely;
    [story, lonely] = addPassage(story, { title: 'Lonely' });
    const kinds = analyze(story)
      .issues.filter((i) => i.passageId === lonely.id)
      .map((i) => i.kind)
      .sort();
    expect(kinds).toEqual(['dead-end', 'empty-passage', 'unreachable']);
  });

  it('finds unlinked choices and missing targets', () => {
    const { story, ids } = sampleStory();
    const [s1] = addChoice(story, ids.left, { label: 'Dream' });
    expect(analyze(s1).issues.some((i) => i.kind === 'unlinked-choice')).toBe(true);
    // Simulate a corrupted file where a target vanished without unlinking.
    const broken = { ...story, passages: { ...story.passages } };
    delete broken.passages[ids.bridge];
    expect(analyze(broken).issues.some((i) => i.kind === 'missing-target' && i.severity === 'error')).toBe(
      true,
    );
  });

  it('validates conditions and effects against declared variables', () => {
    const { story, ids } = sampleStory();
    const cid = story.passages[ids.right]!.choices[0]!.id;
    const s = updateChoice(story, ids.right, cid, { condition: 'mana > 1', effects: 'gold +=' });
    const kinds = analyze(s).issues.map((i) => i.kind);
    expect(kinds).toContain('bad-condition');
    expect(kinds).toContain('bad-effects');
  });

  it('reports a missing start', () => {
    const s = createStory({ title: 't' });
    const empty = deletePassage(s, s.startPassageId!);
    expect(analyze(empty).issues.map((i) => i.kind)).toEqual(['no-start']);
  });

  it('handles cycles without looping forever', () => {
    const { story } = sampleStory();
    expect(reachableFrom(story).size).toBe(4);
  });
});

describe('pathTo', () => {
  it('returns the shortest path from the start', () => {
    const { story, ids } = sampleStory();
    expect(pathTo(story, ids.bridge)).toEqual([ids.start, ids.right, ids.bridge]);
    expect(pathTo(story, ids.start)).toEqual([ids.start]);
  });

  it('returns null for unreachable or unknown passages', () => {
    let { story } = sampleStory();
    let p;
    [story, p] = addPassage(story, { title: 'Island' });
    expect(pathTo(story, p.id)).toBeNull();
    expect(pathTo(story, 'ghost')).toBeNull();
    expect(pathTo({ ...story, startPassageId: null }, p.id)).toBeNull();
  });

  it('scales to long chains', () => {
    let s = createStory({ title: 'long' });
    let prev = s.startPassageId!;
    for (let i = 0; i < 2000; i++) {
      let p;
      [s, p] = addPassage(s, { title: `P${i}` });
      [s] = addChoice(s, prev, { target: p.id });
      prev = p.id;
    }
    s = updatePassage(s, prev, { ending: true });
    expect(pathTo(s, prev)).toHaveLength(2001);
    expect(analyze(s).issues.filter((i) => i.kind === 'unreachable')).toEqual([]);
  });
});

describe('parentsOf', () => {
  it('lists passages linking to a passage', () => {
    const { story, ids } = sampleStory();
    expect(parentsOf(story, ids.start)).toEqual([ids.right]);
    expect(parentsOf(story, ids.bridge)).toEqual([ids.right]);
  });
});
