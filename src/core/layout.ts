/**
 * W4 auto-layout: a small layered layout for story graphs (no dependency).
 *
 * Passages are placed in columns by their distance from the root (breadth-
 * first, so loops cannot cause endless layers), ordered inside each column by
 * the average row of the passages that lead to them, and centred on the root.
 * The result is a set of moves for ops.movePassages, so one arrange is one
 * undo step.
 */
import type { Story } from './model';
import { CHILD_OFFSET_X } from './ops';

export const ROW_SPACING = 150;

type Pos = { x: number; y: number };

/** Columns of passage ids reachable from `rootId`, by BFS depth. */
function layers(story: Story, rootId: string): string[][] {
  const depth = new Map<string, number>([[rootId, 0]]);
  const cols: string[][] = [[rootId]];
  for (let d = 0; d < cols.length; d++) {
    for (const id of cols[d]!) {
      for (const c of story.passages[id]?.choices ?? []) {
        if (!c.target || !story.passages[c.target] || depth.has(c.target)) continue;
        depth.set(c.target, d + 1);
        (cols[d + 1] ??= []).push(c.target);
      }
    }
  }
  // Barycenter pass: order each column by where its parents sit in the previous one.
  for (let d = 1; d < cols.length; d++) {
    const prevIndex = new Map(cols[d - 1]!.map((id, i) => [id, i]));
    const score = new Map<string, number>();
    for (const id of cols[d]!) {
      const parents = cols[d - 1]!.filter((pid) => story.passages[pid]!.choices.some((c) => c.target === id));
      score.set(
        id,
        parents.length ? parents.reduce((n, pid) => n + prevIndex.get(pid)!, 0) / parents.length : 0,
      );
    }
    cols[d] = [...cols[d]!].sort((a, b) => score.get(a)! - score.get(b)!); // stable sort keeps BFS order on ties
  }
  return cols;
}

function place(cols: string[][], origin: Pos): Record<string, Pos> {
  const out: Record<string, Pos> = {};
  cols.forEach((col, d) => {
    col.forEach((id, i) => {
      out[id] = {
        x: origin.x + d * CHILD_OFFSET_X,
        y: Math.round(origin.y + (i - (col.length - 1) / 2) * ROW_SPACING),
      };
    });
  });
  return out;
}

/** Positions for every passage under `rootId`; the root itself stays where it is. */
export function layoutBranch(story: Story, rootId: string): Record<string, Pos> {
  const root = story.passages[rootId];
  if (!root) return {};
  const moves = place(layers(story, rootId), root.position);
  delete moves[rootId];
  return moves;
}

/** Positions for the whole story from the start passage; unreachable passages go in a grid to the right. */
export function layoutStory(story: Story): Record<string, Pos> {
  const ids = Object.keys(story.passages);
  if (ids.length === 0) return {};
  const startId =
    story.startPassageId && story.passages[story.startPassageId] ? story.startPassageId : ids[0]!;
  const cols = layers(story, startId);
  const moves = place(cols, { x: 0, y: 0 });
  const tallest = Math.max(...cols.map((c) => c.length));
  const rest = ids.filter((id) => !moves[id]);
  const perColumn = Math.max(4, tallest);
  rest.forEach((id, i) => {
    moves[id] = {
      x: (cols.length + 1 + Math.floor(i / perColumn)) * CHILD_OFFSET_X,
      y: Math.round(((i % perColumn) - (Math.min(rest.length, perColumn) - 1) / 2) * ROW_SPACING),
    };
  });
  return moves;
}
