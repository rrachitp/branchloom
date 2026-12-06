/**
 * Turns a story into React Flow nodes and edges.
 *
 * Results are cached per passage object: passages are immutable, so an
 * unchanged passage keeps the exact same node object between renders and
 * React Flow skips re-rendering it. With 2,000 passages a keystroke in one
 * passage rebuilds one node, not 2,000 (see tests/ui/map-model.test.ts).
 */
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { excerpt } from '../../../core/markup';
import type { Passage, Story } from '../../../core/model';

export interface PassageNodeData extends Record<string, unknown> {
  title: string;
  preview: string;
  isStart: boolean;
  isEnding: boolean;
  issues: number;
  choiceCount: number;
}
export type PassageNodeType = Node<PassageNodeData, 'passage'>;

interface CachedNode {
  node: PassageNodeType;
  selected: boolean;
  isStart: boolean;
  issues: number;
}

export class MapModel {
  private nodes = new WeakMap<Passage, CachedNode>();
  private edges = new WeakMap<Passage, { edges: Edge[]; targetsKey: string }>();

  buildNodes(
    story: Story,
    selected: string | null,
    issueCount: ReadonlyMap<string, number>,
  ): PassageNodeType[] {
    return Object.values(story.passages).map((p) => {
      const isStart = p.id === story.startPassageId;
      const isSelected = p.id === selected;
      const issues = issueCount.get(p.id) ?? 0;
      const hit = this.nodes.get(p);
      if (hit && hit.selected === isSelected && hit.isStart === isStart && hit.issues === issues)
        return hit.node;
      const node: PassageNodeType = {
        id: p.id,
        type: 'passage',
        position: p.position,
        selected: isSelected,
        data: {
          title: p.title,
          preview: excerpt(p.body, 90),
          isStart,
          isEnding: p.ending,
          issues,
          choiceCount: p.choices.length,
        },
      };
      this.nodes.set(p, { node, selected: isSelected, isStart, issues });
      return node;
    });
  }

  buildEdges(story: Story): Edge[] {
    const out: Edge[] = [];
    for (const p of Object.values(story.passages)) {
      // Edges depend on which targets still exist, so include that in the cache key.
      const targetsKey = p.choices.map((c) => (c.target && story.passages[c.target] ? '1' : '0')).join('');
      let hit = this.edges.get(p);
      if (!hit || hit.targetsKey !== targetsKey) {
        const edges: Edge[] = [];
        for (const c of p.choices) {
          if (!c.target || !story.passages[c.target]) continue;
          const hasLogic = Boolean(c.condition.trim() || c.effects.trim());
          edges.push({
            id: `${p.id}:${c.id}`,
            source: p.id,
            target: c.target,
            label: c.label.length > 28 ? c.label.slice(0, 27) + '…' : c.label,
            className: hasLogic ? 'edge-logic' : undefined,
            markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
          });
        }
        hit = { edges, targetsKey };
        this.edges.set(p, hit);
      }
      out.push(...hit.edges);
    }
    return out;
  }
}
