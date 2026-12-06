import {
  AlertTriangle,
  CheckCircle2,
  GitBranchPlus,
  MousePointerClick,
  PenLine,
  Sparkles,
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { deletePassage } from '../../../core/ops';
import { ConfirmDialog } from '../../components/Dialog';
import { analyze, type Issue } from '../../../core/graph';
import { Chip, EmptyState, Segmented } from '../../components/kit';
import { useApp } from '../../state/store';
import { AiPanel } from './AiPanel';
import { GrowPanel } from './GrowPanel';
import { PassageEditor } from './PassageEditor';
import { StoryMap } from './StoryMap';

function IssuesBar({ issues }: { issues: Issue[] }) {
  const select = useApp((s) => s.select);
  const [open, setOpen] = useState(false);
  const errors = issues.filter((i) => i.severity === 'error').length;
  if (issues.length === 0) {
    return (
      <div className="issues-bar">
        <Chip tone="success" icon={CheckCircle2}>
          No problems found
        </Chip>
      </div>
    );
  }
  return (
    <div className="issues-bar">
      <Chip tone={errors ? 'error' : 'warning'} icon={AlertTriangle} onClick={() => setOpen((o) => !o)}>
        {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
        {errors ? ` (${errors} error${errors > 1 ? 's' : ''})` : ''}
      </Chip>
      {open && (
        <ul className="issues-list" aria-label="Story issues">
          {issues.slice(0, 200).map((i, n) => (
            <li key={n}>
              <button
                type="button"
                className={`issue issue-${i.severity}`}
                onClick={() => i.passageId && select(i.passageId)}
              >
                {i.message}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MapPage() {
  const story = useApp((s) => s.story)!;
  const selectedId = useApp((s) => s.selectedPassageId);
  const [tab, setTab] = useState<'write' | 'ai' | 'grow'>('write');
  // The map and issue analysis follow a deferred copy of the story, so typing in
  // the editor never waits for them on very large stories.
  const deferredStory = useDeferredValue(story);
  const analysis = useMemo(() => analyze(deferredStory), [deferredStory]);
  const issueCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of analysis.issues) if (i.passageId) m.set(i.passageId, (m.get(i.passageId) ?? 0) + 1);
    return m;
  }, [analysis]);
  const passage = selectedId ? story.passages[selectedId] : undefined;
  const edit = useApp((s) => s.edit);
  const select = useApp((s) => s.select);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  // Delete / Backspace removes the selected passage (after a confirmation), unless typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.closest('input, textarea, select, [role="dialog"]'))) return;
      const id = useApp.getState().selectedPassageId;
      if (!id) return;
      e.preventDefault();
      setConfirmDelete(id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="map-page">
      <div className="map-main">
        <StoryMap story={deferredStory} issueCount={issueCount} />
        <IssuesBar issues={analysis.issues} />
      </div>
      <aside className="side-panel" aria-label="Passage">
        {passage ? (
          <>
            <div className="side-tabs">
              <Segmented
                label="Panel"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'write', label: 'Write', icon: PenLine },
                  { value: 'ai', label: 'AI', icon: Sparkles },
                  { value: 'grow', label: 'Grow branch', icon: GitBranchPlus },
                ]}
              />
            </div>
            <div className="side-scroll">
              {/* Both stay mounted so switching tabs never cancels a running AI request.
                  Keyed by passage so selecting another passage resets drafts and cancels runs. */}
              <div hidden={tab !== 'write'}>
                <PassageEditor key={passage.id} passage={passage} />
              </div>
              <div hidden={tab !== 'ai'}>
                <AiPanel key={passage.id} passage={passage} />
              </div>
              <div hidden={tab !== 'grow'}>
                <GrowPanel key={passage.id} passage={passage} />
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            icon={MousePointerClick}
            title="Select a passage"
            hint="Click a passage on the map to write it, or double-click empty space to create one."
          />
        )}
      </aside>
      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete passage?"
        message={`"${(confirmDelete && story.passages[confirmDelete]?.title) || 'Untitled'}" will be deleted. Choices that lead here become unlinked. Ctrl+Z undoes it.`}
        onConfirm={() => {
          const id = confirmDelete;
          if (id && useApp.getState().story?.passages[id]) {
            edit((s) => deletePassage(s, id));
            select(null);
          }
        }}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  );
}
