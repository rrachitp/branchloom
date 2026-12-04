/**
 * The story map: passages as nodes, choices as edges (React Flow).
 *
 * Node positions are kept in local React Flow state while dragging and only
 * committed to the story on drag stop, so one drag = one undo step and one
 * save, not hundreds.
 */
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodeDrag,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { AlertTriangle, Flag, Play, Plus, Scan } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo } from 'react';
import { excerpt } from '../../../core/markup';
import type { Story } from '../../../core/model';
import { addChoice, addPassage, movePassages } from '../../../core/ops';
import { Button } from '../../components/kit';
import { useApp } from '../../state/store';

interface PassageNodeData extends Record<string, unknown> {
  title: string;
  preview: string;
  isStart: boolean;
  isEnding: boolean;
  issues: number;
  choiceCount: number;
}
type PassageNodeType = Node<PassageNodeData, 'passage'>;

const PassageNode = memo(function PassageNode({ data, selected }: NodeProps<PassageNodeType>) {
  return (
    <div className={`passage-node${selected ? ' selected' : ''}${data.isEnding ? ' ending' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="passage-node-head">
        {data.isStart && <Play size={13} aria-label="Start" />}
        {data.isEnding && <Flag size={13} aria-label="Ending" />}
        <strong>{data.title || 'Untitled'}</strong>
        {data.issues > 0 && (
          <span className="node-issue" title={`${data.issues} issue(s)`}>
            <AlertTriangle size={13} aria-hidden />
            {data.issues}
          </span>
        )}
      </div>
      <p>{data.preview || <em className="muted">Empty passage</em>}</p>
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

const nodeTypes = { passage: PassageNode };

function buildNodes(
  story: Story,
  selected: string | null,
  issueCount: Map<string, number>,
): PassageNodeType[] {
  return Object.values(story.passages).map((p) => ({
    id: p.id,
    type: 'passage',
    position: p.position,
    selected: p.id === selected,
    data: {
      title: p.title,
      preview: excerpt(p.body, 90),
      isStart: p.id === story.startPassageId,
      isEnding: p.ending,
      issues: issueCount.get(p.id) ?? 0,
      choiceCount: p.choices.length,
    },
  }));
}

function buildEdges(story: Story): Edge[] {
  const edges: Edge[] = [];
  for (const p of Object.values(story.passages)) {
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
  }
  return edges;
}

function MapCanvas({ issueCount }: { issueCount: Map<string, number> }) {
  const story = useApp((s) => s.story)!;
  const selected = useApp((s) => s.selectedPassageId);
  const select = useApp((s) => s.select);
  const edit = useApp((s) => s.edit);
  const rf = useReactFlow();

  const derivedNodes = useMemo(() => buildNodes(story, selected, issueCount), [story, selected, issueCount]);
  const derivedEdges = useMemo(() => buildEdges(story), [story]);
  const [nodes, setNodes, onNodesChange] = useNodesState<PassageNodeType>(derivedNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(derivedEdges);
  useEffect(() => setNodes(derivedNodes), [derivedNodes, setNodes]);
  useEffect(() => setEdges(derivedEdges), [derivedEdges, setEdges]);

  const onNodeDragStop: OnNodeDrag<PassageNodeType> = useCallback(
    (_e, _node, dragged) => {
      const moves = Object.fromEntries(dragged.map((n) => [n.id, n.position]));
      edit((s) => movePassages(s, moves));
    },
    [edit],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target) return;
      edit((s) => addChoice(s, c.source, { label: 'Continue', target: c.target })[0]);
      select(c.source);
    },
    [edit, select],
  );

  const addAt = useCallback(
    (position: { x: number; y: number }) => {
      let createdId = '';
      edit((s) => {
        const [next, p] = addPassage(s, {
          position: { x: Math.round(position.x), y: Math.round(position.y) },
        });
        createdId = p.id;
        return next;
      });
      if (createdId) select(createdId);
    },
    [edit, select],
  );

  const addInView = () => {
    const el = document.querySelector('.story-map');
    const rect = el?.getBoundingClientRect();
    const center = rect
      ? rf.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      : { x: 0, y: 0 };
    addAt({ x: center.x - 110, y: center.y - 40 });
  };

  return (
    <div className="story-map">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onNodeClick={(_e, n) => select(n.id)}
        onPaneClick={() => select(null)}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('.react-flow__node')) return;
          addAt(rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
        }}
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1.1 }}
        minZoom={0.1}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        onlyRenderVisibleElements
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeStrokeWidth={3} className="minimap" />
      </ReactFlow>
      <div className="map-toolbar">
        <Button small icon={Plus} variant="filled" onClick={addInView}>
          Passage
        </Button>
        <Button
          small
          icon={Scan}
          variant="tonal"
          onClick={() => void rf.fitView({ padding: 0.25, duration: 300 })}
        >
          Fit
        </Button>
      </div>
      <p className="map-hint muted small">
        Double-click empty space to add a passage. Drag from a passage's right dot to another to link them.
      </p>
    </div>
  );
}

export function StoryMap({ issueCount }: { issueCount: Map<string, number> }) {
  return (
    <ReactFlowProvider>
      <MapCanvas issueCount={issueCount} />
    </ReactFlowProvider>
  );
}
