import { describe, expect, it } from 'vitest';
import { layoutBranch, layoutStory, ROW_SPACING } from '../../src/core/layout';
import { addPassage, movePassages, updatePassage } from '../../src/core/ops';
import { largeStory } from '../helpers/large';
import { sampleStory } from '../helpers/story';

describe('auto-layout (W4)', () => {
  it('places passages in columns by distance from the start', () => {
    const { story, ids } = sampleStory();
    const m = layoutStory(story);
    expect(m[ids.start]).toEqual({ x: 0, y: 0 });
    expect(m[ids.left]!.x).toBe(320);
    expect(m[ids.right]!.x).toBe(320);
    expect(m[ids.bridge]!.x).toBe(640);
    expect(Math.abs(m[ids.left]!.y - m[ids.right]!.y)).toBe(ROW_SPACING);
  });

  it('never overlaps two passages in the same column', () => {
    const story = largeStory(300, 5);
    const m = layoutStory(story);
    const seen = new Set<string>();
    for (const p of Object.values(m)) {
      const k = `${p.x}:${p.y}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    expect(Object.keys(m)).toHaveLength(300);
  });

  it('puts unreachable passages to the right and handles loops', () => {
    let { story } = sampleStory();
    let island;
    [story, island] = addPassage(story, { title: 'Island' });
    const m = layoutStory(story);
    expect(m[island.id]!.x).toBeGreaterThan(640);
  });

  it('tidies a branch relative to its root without moving the root', () => {
    let { story, ids } = sampleStory();
    story = updatePassage(story, ids.right, { position: { x: 1000, y: 500 } });
    const m = layoutBranch(story, ids.right);
    expect(m[ids.right]).toBeUndefined();
    expect(m[ids.bridge]!.x).toBe(1320);
    // "Turn back" loops to the start, which becomes part of this branch's next column too.
    expect(Object.keys(m).length).toBeGreaterThanOrEqual(1);
    expect(layoutBranch(story, 'ghost')).toEqual({});
  });

  it('applies as one movePassages call', () => {
    const { story } = sampleStory();
    const moved = movePassages(story, layoutStory(story));
    expect(Object.values(moved.passages).every((p) => Number.isInteger(p.position.x))).toBe(true);
  });

  it('lays out 2,000 passages quickly', () => {
    const story = largeStory();
    const t0 = performance.now();
    layoutStory(story);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
