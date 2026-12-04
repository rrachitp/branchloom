import { describe, expect, it } from 'vitest';
import { addChoice, createStory, setVariables, updateChoice, updatePassage } from '../../src/core/ops';
import {
  availableChoices,
  canGoBack,
  choose,
  goBack,
  isEnding,
  MAX_HISTORY,
  randomPlaythroughs,
  reconcileState,
  seededRandom,
  startRun,
  startRunAt,
} from '../../src/core/runtime';
import { sampleStory } from '../helpers/story';

describe('play', () => {
  it('starts at the start passage with initial variables', () => {
    const { story, ids } = sampleStory();
    const st = startRun(story);
    expect(st.passageId).toBe(ids.start);
    expect(st.vars).toEqual({ gold: 10, hasKey: false });
  });

  it('can start from any passage, falling back to the start', () => {
    const { story, ids } = sampleStory();
    expect(startRunAt(story, ids.right).passageId).toBe(ids.right);
    expect(startRunAt(story, 'ghost').passageId).toBe(ids.start);
  });

  it('refuses to start without a start passage', () => {
    const { story } = sampleStory();
    expect(() => startRun({ ...story, startPassageId: null })).toThrow(/no start/);
  });

  it('applies effects and evaluates conditions', () => {
    const { story, ids } = sampleStory();
    let st = startRun(story);
    const goRight = story.passages[ids.start]!.choices.find((c) => c.label === 'Go right')!;
    st = choose(story, st, goRight.id);
    expect(st.vars.gold).toBe(5);
    expect(availableChoices(story, st).choices.map((c) => c.choice.label)).toEqual(['Pay toll', 'Turn back']);
    // Loop back and go right again: gold drops to 0, toll is no longer offered.
    st = choose(story, st, story.passages[ids.right]!.choices[1]!.id);
    st = choose(story, st, goRight.id);
    expect(st.vars.gold).toBe(0);
    expect(availableChoices(story, st).choices.map((c) => c.choice.label)).toEqual(['Turn back']);
    expect(st.turn).toBe(3);
  });

  it('back restores the previous passage and variables', () => {
    const { story, ids } = sampleStory();
    let st = startRun(story);
    expect(canGoBack(st)).toBe(false);
    expect(goBack(st)).toBe(st);
    const goRight = story.passages[ids.start]!.choices[1]!;
    st = choose(story, st, goRight.id);
    st = goBack(st);
    expect(st.passageId).toBe(ids.start);
    expect(st.vars.gold).toBe(10);
    expect(st.turn).toBe(0);
  });

  it('rejects unavailable or unlinked choices', () => {
    const { story, ids } = sampleStory();
    const st = startRun(story);
    expect(() => choose(story, st, 'ghost')).toThrow(/not available/);
    const [s2, c] = addChoice(story, ids.start, { label: 'Nowhere' });
    expect(availableChoices(s2, st).choices.find((x) => x.choice.id === c.id)!.enabled).toBe(false);
    expect(() => choose(s2, st, c.id)).toThrow(/does not lead anywhere/);
  });

  it('detects endings', () => {
    const { story, ids } = sampleStory();
    let st = startRun(story);
    expect(isEnding(story, st)).toBe(false);
    st = choose(story, st, story.passages[ids.start]!.choices[0]!.id);
    expect(isEnding(story, st)).toBe(true);
  });

  it('broken conditions hide the choice and record a warning instead of crashing', () => {
    const { story, ids } = sampleStory();
    const cid = story.passages[ids.start]!.choices[0]!.id;
    const s = updateChoice(story, ids.start, cid, { condition: 'mana > 1' });
    const res = availableChoices(s, startRun(s));
    expect(res.choices).toHaveLength(1);
    expect(res.warnings[0]).toMatch(/mana/);
  });

  it('broken effects keep variables unchanged and record a warning', () => {
    const { story, ids } = sampleStory();
    const cid = story.passages[ids.start]!.choices[0]!.id;
    const s = updateChoice(story, ids.start, cid, { effects: 'gold = "lots"' });
    const st = choose(s, startRun(s), cid);
    expect(st.vars.gold).toBe(10);
    expect(st.warnings[0]).toMatch(/cannot hold/);
  });

  it('bounds history so long sessions use constant memory', () => {
    let s = createStory({ title: 'loop' });
    const start = s.startPassageId!;
    [s] = addChoice(s, start, { label: 'Again', target: start });
    let st = startRun(s);
    const cid = s.passages[start]!.choices[0]!.id;
    for (let i = 0; i < MAX_HISTORY + 50; i++) st = choose(s, st, cid);
    expect(st.history).toHaveLength(MAX_HISTORY);
    expect(st.turn).toBe(MAX_HISTORY + 50);
  });
});

describe('reconcileState (loading old saves)', () => {
  it('keeps valid data and fills new variables', () => {
    const { story, ids } = sampleStory();
    const saved = { ...startRun(story), passageId: ids.right, vars: { gold: 3, old: 1 } };
    const withNewVar = setVariables(story, [
      ...story.variables,
      { name: 'mana', type: 'number', initial: 7, description: '' },
    ]);
    const { state, repaired } = reconcileState(withNewVar, saved as never);
    expect(state.passageId).toBe(ids.right);
    expect(state.vars).toEqual({ gold: 3, hasKey: false, mana: 7 });
    expect(repaired).toEqual([]);
  });

  it('resets variables whose type changed and restarts when the passage is gone', () => {
    const { story } = sampleStory();
    const saved = {
      ...startRun(story),
      passageId: 'deleted',
      vars: { gold: 'many' },
      history: [{ passageId: 'deleted', vars: {} }],
    };
    const { state, repaired } = reconcileState(story, saved as never);
    expect(state.passageId).toBe(story.startPassageId);
    expect(state.vars.gold).toBe(10);
    expect(state.history).toEqual([]);
    expect(repaired).toHaveLength(2);
  });

  it('survives garbage input', () => {
    const { story } = sampleStory();
    const { state } = reconcileState(story, {
      passageId: 'x',
      vars: null,
      history: 'nope',
      turn: NaN,
    } as never);
    expect(state.turn).toBe(0);
    expect(() => reconcileState({ ...story, startPassageId: null }, { passageId: 'x' } as never)).toThrow();
  });
});

describe('randomPlaythroughs', () => {
  it('is deterministic for a seed', () => {
    const r = seededRandom(42);
    const a = [r(), r(), r()];
    const r2 = seededRandom(42);
    expect([r2(), r2(), r2()]).toEqual(a);
    expect(a.every((x) => x >= 0 && x < 1)).toBe(true);
  });

  it('measures coverage, endings and stuck runs', () => {
    const { story, ids } = sampleStory();
    const rep = randomPlaythroughs(story, 100, 200, 7);
    expect(rep.coverage).toBe(1);
    expect(rep.endingsReached.get(ids.left)).toBeGreaterThan(0);
    expect(rep.endingsReached.get(ids.bridge)).toBeGreaterThan(0);
    expect(rep.loops).toBe(0);

    const stuck = updatePassage(story, ids.left, { ending: false });
    expect(randomPlaythroughs(stuck, 50, 200, 7).stuckAt.get(ids.left)).toBeGreaterThan(0);
  });

  it('detects endless loops via the step limit', () => {
    let s = createStory({ title: 'loop' });
    [s] = addChoice(s, s.startPassageId!, { target: s.startPassageId! });
    const rep = randomPlaythroughs(s, 5, 50);
    expect(rep.loops).toBe(5);
  });
});
