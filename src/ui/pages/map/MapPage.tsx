import { AlertTriangle, CheckCircle2, MousePointerClick, PenLine, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { analyze, type Issue } from '../../../core/graph';
import { Chip, EmptyState, Segmented } from '../../components/kit';
import { useApp } from '../../state/store';
import { AiPanel } from './AiPanel';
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
  const [tab, setTab] = useState<'write' | 'ai'>('write');
  const analysis = useMemo(() => analyze(story), [story]);
  const issueCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of analysis.issues) if (i.passageId) m.set(i.passageId, (m.get(i.passageId) ?? 0) + 1);
    return m;
  }, [analysis]);
  const passage = selectedId ? story.passages[selectedId] : undefined;

  return (
    <div className="map-page">
      <div className="map-main">
        <StoryMap issueCount={issueCount} />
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
                  { value: 'ai', label: 'AI co-writer', icon: Sparkles },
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
    </div>
  );
}
