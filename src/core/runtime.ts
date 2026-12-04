/**
 * Play engine shared by in-app Play mode and the exported HTML player.
 * RunState is plain JSON, so a save slot is just a serialized RunState.
 */
import { applyEffects, checkCondition, ExprError } from './expr';
import type { Choice, Passage, Story, VarValue } from './model';

/** Upper bound on remembered steps, so very long play sessions cannot grow memory without limit. */
export const MAX_HISTORY = 300;

export interface Step {
  passageId: string;
  vars: Record<string, VarValue>;
}

export interface RunState {
  storyId: string;
  passageId: string;
  vars: Record<string, VarValue>;
  /** Earlier steps, oldest first, for the Back button. Bounded by MAX_HISTORY. */
  history: Step[];
  /** Total choices made, including ones dropped from `history`. */
  turn: number;
  /** Problems met while playing (bad conditions/effects). Never thrown at the reader. */
  warnings: string[];
}

export interface AvailableChoice {
  choice: Choice;
  /** Whether the target exists; unlinked choices are shown disabled. */
  enabled: boolean;
}

export function initialVars(story: Story): Record<string, VarValue> {
  const vars: Record<string, VarValue> = {};
  for (const v of story.variables) vars[v.name] = v.initial;
  return vars;
}

export function startRun(story: Story): RunState {
  if (!story.startPassageId || !story.passages[story.startPassageId]) {
    throw new Error('This story has no start passage yet.');
  }
  return {
    storyId: story.id,
    passageId: story.startPassageId,
    vars: initialVars(story),
    history: [],
    turn: 0,
    warnings: [],
  };
}

/** Starts at any passage with initial variables ("Play from here" while writing). */
export function startRunAt(story: Story, passageId: string): RunState {
  if (!story.passages[passageId]) return startRun(story);
  return { ...startRun({ ...story, startPassageId: passageId }), storyId: story.id };
}

export function currentPassage(story: Story, state: RunState): Passage | undefined {
  return story.passages[state.passageId];
}

function addWarning(warnings: string[], msg: string): string[] {
  if (warnings.includes(msg)) return warnings;
  return [...warnings, msg].slice(-20);
}

/** Choices whose condition is true. A broken condition hides the choice and records a warning. */
export function availableChoices(
  story: Story,
  state: RunState,
): { choices: AvailableChoice[]; warnings: string[] } {
  const passage = currentPassage(story, state);
  let warnings = state.warnings;
  const choices: AvailableChoice[] = [];
  for (const choice of passage?.choices ?? []) {
    let visible: boolean;
    try {
      visible = checkCondition(choice.condition, state.vars);
    } catch (e) {
      if (!(e instanceof ExprError)) throw e;
      visible = false;
      warnings = addWarning(warnings, `Condition on "${choice.label}": ${e.message}`);
    }
    if (visible)
      choices.push({ choice, enabled: choice.target !== null && Boolean(story.passages[choice.target]) });
  }
  return { choices, warnings };
}

export function choose(story: Story, state: RunState, choiceId: string): RunState {
  const { choices, warnings } = availableChoices(story, state);
  const found = choices.find((c) => c.choice.id === choiceId);
  if (!found) throw new Error('That choice is not available right now.');
  if (!found.enabled) throw new Error('That choice does not lead anywhere yet.');
  let vars = state.vars;
  let nextWarnings = warnings;
  try {
    vars = applyEffects(found.choice.effects, state.vars);
  } catch (e) {
    if (!(e instanceof ExprError)) throw e;
    nextWarnings = addWarning(nextWarnings, `Effects on "${found.choice.label}": ${e.message}`);
  }
  const history = [...state.history, { passageId: state.passageId, vars: state.vars }];
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);
  return {
    ...state,
    passageId: found.choice.target!,
    vars,
    history,
    turn: state.turn + 1,
    warnings: nextWarnings,
  };
}

export function canGoBack(state: RunState): boolean {
  return state.history.length > 0;
}

export function goBack(state: RunState): RunState {
  const prev = state.history[state.history.length - 1];
  if (!prev) return state;
  return {
    ...state,
    passageId: prev.passageId,
    vars: prev.vars,
    history: state.history.slice(0, -1),
    turn: state.turn - 1,
  };
}

export function isEnding(story: Story, state: RunState): boolean {
  const p = currentPassage(story, state);
  return !p || p.ending || availableChoices(story, state).choices.every((c) => !c.enabled);
}

// ------------------------------------------------------------------ saves
export interface SaveSlot {
  id: string;
  name: string;
  createdAt: string;
  storyId: string;
  passageTitle: string;
  state: RunState;
}

/**
 * Makes a loaded save safe to use against the current version of the story:
 * the author may have deleted passages or variables since it was saved.
 */
export function reconcileState(story: Story, state: RunState): { state: RunState; repaired: string[] } {
  const repaired: string[] = [];
  const fresh = initialVars(story);
  const vars: Record<string, VarValue> = {};
  for (const [name, init] of Object.entries(fresh)) {
    const saved = state.vars?.[name];
    if (saved !== undefined && typeof saved === typeof init) vars[name] = saved;
    else {
      vars[name] = init;
      if (saved !== undefined) repaired.push(`Variable "${name}" changed type and was reset.`);
    }
  }
  let passageId = state.passageId;
  if (!story.passages[passageId]) {
    if (!story.startPassageId) throw new Error('This story has no start passage yet.');
    passageId = story.startPassageId;
    repaired.push('The saved passage no longer exists, so the story restarts from the beginning.');
  }
  const history = (Array.isArray(state.history) ? state.history : [])
    .filter((s) => s && story.passages[s.passageId])
    .slice(-MAX_HISTORY)
    .map((s) => ({ passageId: s.passageId, vars: { ...fresh, ...s.vars } }));
  return {
    state: {
      storyId: story.id,
      passageId,
      vars,
      history,
      turn: Number.isFinite(state.turn) ? state.turn : 0,
      warnings: [],
    },
    repaired,
  };
}

// ------------------------------------------------------------------ coverage tester
/** Small seeded PRNG (mulberry32) so automated playthroughs are reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface CoverageReport {
  runs: number;
  visited: Set<string>;
  endingsReached: Map<string, number>;
  /** Runs that stopped on a passage that is not marked as an ending. */
  stuckAt: Map<string, number>;
  /** Runs that hit the step limit (likely an endless loop). */
  loops: number;
  coverage: number;
  warnings: string[];
}

export function randomPlaythroughs(story: Story, runs = 200, maxSteps = 500, seed = 1): CoverageReport {
  const rand = seededRandom(seed);
  const visited = new Set<string>();
  const endingsReached = new Map<string, number>();
  const stuckAt = new Map<string, number>();
  const warnings = new Set<string>();
  let loops = 0;
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  for (let r = 0; r < runs; r++) {
    let state = startRun(story);
    let steps = 0;
    for (;;) {
      visited.add(state.passageId);
      const passage = story.passages[state.passageId]!;
      const { choices, warnings: w } = availableChoices(story, state);
      w.forEach((x) => warnings.add(x));
      const open = choices.filter((c) => c.enabled);
      if (passage.ending || open.length === 0) {
        bump(passage.ending ? endingsReached : stuckAt, passage.id);
        break;
      }
      if (++steps > maxSteps) {
        loops++;
        break;
      }
      const pick = open[Math.floor(rand() * open.length)]!;
      state = choose(story, state, pick.choice.id);
      state.warnings.forEach((x) => warnings.add(x));
      // History is not needed for the tester; drop it to keep memory flat.
      state = { ...state, history: [] };
    }
  }
  const total = Object.keys(story.passages).length;
  return {
    runs,
    visited,
    endingsReached,
    stuckAt,
    loops,
    coverage: total ? visited.size / total : 0,
    warnings: [...warnings],
  };
}
