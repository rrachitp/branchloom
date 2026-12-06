/**
 * H4: a 2,000-passage story must stay fast. Limits are generous (CI machines
 * are slow and shared); actual numbers from a local run are in docs/PERFORMANCE.md.
 * Set BRANCHLOOM_PERF_LOG=1 to print timings.
 */
import { describe, expect, it } from 'vitest';
import { analyze, pathTo } from '../../src/core/graph';
import { parseStory, serializeStory } from '../../src/core/io/json';
import { updatePassage } from '../../src/core/ops';
import { buildPrompt } from '../../src/core/prompt';
import { randomPlaythroughs } from '../../src/core/runtime';
import { largeStory } from '../helpers/large';

function time<T>(label: string, fn: () => T, runs = 5): { ms: number; result: T } {
  fn(); // warm-up (JIT, caches)
  let result!: T;
  const start = performance.now();
  for (let i = 0; i < runs; i++) result = fn();
  const ms = (performance.now() - start) / runs;
  if (process.env.BRANCHLOOM_PERF_LOG) console.warn(`[perf] ${label}: ${ms.toFixed(2)} ms`);
  return { ms, result };
}

describe('2,000-passage story (H4)', () => {
  const story = largeStory();
  const ids = Object.keys(story.passages);
  const deep = ids[ids.length - 1]!;

  it('has the expected shape', () => {
    expect(ids).toHaveLength(2000);
    expect(Object.keys(story.codex.entries)).toHaveLength(200);
  });

  it('analyzes the whole story quickly', () => {
    const { ms, result } = time('analyze', () => analyze(story));
    expect(result.stats.passages).toBe(2000);
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(ms).toBeLessThan(150);
  });

  it('applies an edit (one keystroke) quickly', () => {
    const { ms } = time('updatePassage', () => updatePassage(story, deep, { body: 'typed' }), 50);
    expect(ms).toBeLessThan(10);
  });

  it('finds paths and builds AI prompts quickly', () => {
    expect(time('pathTo', () => pathTo(story, deep)).ms).toBeLessThan(30);
    const p = time('buildPrompt', () => buildPrompt(story, { kind: 'continue', passageId: deep }));
    expect(p.result.report.pathLength).toBeGreaterThan(5);
    expect(p.ms).toBeLessThan(100);
  });

  it('saves and loads quickly', () => {
    const json = serializeStory(story, false);
    expect(time('serialize', () => serializeStory(story, false)).ms).toBeLessThan(100);
    expect(time('parseStory', () => parseStory(json), 3).ms).toBeLessThan(400);
  });

  it('runs the play-tester on it', () => {
    const { ms, result } = time('randomPlaythroughs x100', () => randomPlaythroughs(story, 100, 500, 1), 2);
    expect(result.endingsReached.size).toBeGreaterThan(10);
    expect(ms).toBeLessThan(1500);
  });
});
