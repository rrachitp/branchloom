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
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeProps,
  type OnNodeDrag,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { AlertTriangle, Flag, LayoutGrid, Play, Plus, Scan } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { Story } from '../../../core/model';
import { layoutStory } from '../../../core/layout';
import { addChoice, addPassage, movePassages } from '../../../core/ops';
import { Button } from '../../components/kit';
import { useApp } from '../../state/store';
import { MapModel, type PassageNodeType } from './mapModel';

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

function MapCanvas({ story, issueCount }: { story: Story; issueCount: ReadonlyMap<string, number> }) {
  const selected = useApp((s) => s.selectedPassageId);
  const select = useApp((s) => s.select);
  const edit = useApp((s) => s.edit);
  const rf = useReactFlow();

  const [model] = useState(() => new MapModel());
  const derivedNodes = useMemo(
    () => model.buildNodes(story, selected, issueCount),
    [model, story, selected, issueCount],
  );
  const derivedEdges = useMemo(() => model.buildEdges(story), [model, story]);
  const [nodes, setNodes, onNodesChange] = useNodesState<PassageNodeType>(derivedNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(derivedEdges);
  // W4 multi-select: React Flow owns box/Ctrl selections; keep them when the story changes.
  const [multi, setMulti] = useState<ReadonlySet<string>>(new Set());
  useEffect(
    () =>
      setNodes(
        multi.size > 1
          ? derivedNodes.map((n) => (multi.has(n.id) && !n.selected ? { ...n, selected: true } : n))
          : derivedNodes,
      ),
    [derivedNodes, multi, setNodes],
  );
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
        onNodeClick={(e, n) => {
          if (!(e.shiftKey || e.ctrlKey || e.metaKey)) select(n.id);
        }}
        onSelectionChange={({ nodes: sel }) => {
          const ids = sel.map((n) => n.id);
          setMulti((prev) =>
            prev.size === ids.length && ids.every((id) => prev.has(id)) ? prev : new Set(ids),
          );
        }}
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
        <Button
          small
          icon={LayoutGrid}
          variant="tonal"
          title="Arrange every passage in columns from the start (Ctrl+Z undoes it)"
          onClick={() => {
            edit((st) => movePassages(st, layoutStory(st)));
            setTimeout(() => void rf.fitView({ padding: 0.12, duration: 300 }), 50);
          }}
        >
          Arrange
        </Button>
      </div>
      <p className="map-hint muted small">
        Double-click empty space to add a passage. Drag from a passage's right dot to another to link them.
        Shift+drag selects several.
      </p>
    </div>
  );
}

export function StoryMap({ story, issueCount }: { story: Story; issueCount: ReadonlyMap<string, number> }) {
  return (
    <ReactFlowProvider>
      <MapCanvas story={story} issueCount={issueCount} />
    </ReactFlowProvider>
  );
}
