/**
 * Story-structure analysis: dead ends, unreachable passages, broken links,
 * expression errors and statistics. Powers the "Issues" bar on the map.
 */
import { validateCondition, validateEffects } from './expr';
import { countWords, type Story } from './model';

export type IssueKind =
  | 'no-start'
  | 'dead-end'
  | 'unreachable'
  | 'unlinked-choice'
  | 'missing-target'
  | 'empty-passage'
  | 'bad-condition'
  | 'bad-effects';

export interface Issue {
  kind: IssueKind;
  passageId: string | null;
  choiceId?: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface Analysis {
  issues: Issue[];
  reachable: Set<string>;
  endings: string[];
  stats: { passages: number; choices: number; words: number; endings: number; variables: number };
}

/** Passages reachable from the start by following any linked choice (conditions ignored). */
export function reachableFrom(story: Story, startId: string | null = story.startPassageId): Set<string> {
  const seen = new Set<string>();
  if (!startId || !story.passages[startId]) return seen;
  const stack = [startId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const c of story.passages[id]?.choices ?? []) {
      if (c.target && story.passages[c.target] && !seen.has(c.target)) stack.push(c.target);
    }
  }
  return seen;
}

export function analyze(story: Story): Analysis {
  const issues: Issue[] = [];
  const passages = Object.values(story.passages);
  const declared = new Set(story.variables.map((v) => v.name));
  const reachable = reachableFrom(story);

  if (!story.startPassageId || !story.passages[story.startPassageId]) {
    issues.push({
      kind: 'no-start',
      passageId: null,
      severity: 'error',
      message: 'The story has no start passage.',
    });
  }

  const endings: string[] = [];
  let choiceCount = 0;
  let words = 0;
  for (const p of passages) {
    words += countWords(p.body);
    choiceCount += p.choices.length;
    const label = p.title || 'Untitled passage';
    if (p.ending) endings.push(p.id);
    if (!p.ending && p.choices.length === 0) {
      issues.push({
        kind: 'dead-end',
        passageId: p.id,
        severity: 'warning',
        message: `"${label}" has no choices. Add one, or mark it as an ending.`,
      });
    }
    if (story.startPassageId && !reachable.has(p.id)) {
      issues.push({
        kind: 'unreachable',
        passageId: p.id,
        severity: 'warning',
        message: `"${label}" cannot be reached from the start.`,
      });
    }
    if (!p.body.trim()) {
      issues.push({
        kind: 'empty-passage',
        passageId: p.id,
        severity: 'warning',
        message: `"${label}" is empty.`,
      });
    }
    for (const c of p.choices) {
      const cl = c.label || 'Unnamed choice';
      if (c.target === null) {
        issues.push({
          kind: 'unlinked-choice',
          passageId: p.id,
          choiceId: c.id,
          severity: 'warning',
          message: `Choice "${cl}" in "${label}" does not lead anywhere yet.`,
        });
      } else if (!story.passages[c.target]) {
        issues.push({
          kind: 'missing-target',
          passageId: p.id,
          choiceId: c.id,
          severity: 'error',
          message: `Choice "${cl}" in "${label}" points to a passage that no longer exists.`,
        });
      }
      for (const prob of validateCondition(c.condition, declared)) {
        issues.push({
          kind: 'bad-condition',
          passageId: p.id,
          choiceId: c.id,
          severity: 'error',
          message: `Condition on "${cl}": ${prob.message}`,
        });
      }
      for (const prob of validateEffects(c.effects, declared)) {
        issues.push({
          kind: 'bad-effects',
          passageId: p.id,
          choiceId: c.id,
          severity: 'error',
          message: `Effects on "${cl}": ${prob.message}`,
        });
      }
    }
  }

  return {
    issues,
    reachable,
    endings,
    stats: {
      passages: passages.length,
      choices: choiceCount,
      words,
      endings: endings.length,
      variables: story.variables.length,
    },
  };
}

/**
 * Shortest chain of passage ids from the start to `targetId` (inclusive), or
 * null if unreachable. Used to build "what happened so far" AI context.
 */
export function pathTo(story: Story, targetId: string): string[] | null {
  const start = story.startPassageId;
  if (!start || !story.passages[start] || !story.passages[targetId]) return null;
  const prev = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    if (id === targetId) break;
    for (const c of story.passages[id]?.choices ?? []) {
      if (c.target && story.passages[c.target] && !prev.has(c.target)) {
        prev.set(c.target, id);
        queue.push(c.target);
      }
    }
  }
  if (!prev.has(targetId)) return null;
  const path: string[] = [];
  for (let cur: string | null = targetId; cur !== null; cur = prev.get(cur) ?? null) path.push(cur);
  return path.reverse();
}

/** Passages that link to `id` (for "came from" navigation). */
export function parentsOf(story: Story, id: string): string[] {
  return Object.values(story.passages)
    .filter((p) => p.choices.some((c) => c.target === id))
    .map((p) => p.id);
}
