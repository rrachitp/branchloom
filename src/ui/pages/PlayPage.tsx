import {
  Bug,
  Dices,
  Flag,
  Gauge,
  Repeat,
  RotateCcw,
  Save,
  StepBack,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { newId } from '../../core/ids';
import { renderMarkup } from '../../core/markup';
import {
  availableChoices,
  canGoBack,
  choose,
  currentPassage,
  goBack,
  isEnding,
  randomPlaythroughs,
  reconcileState,
  startRun,
  startRunAt,
  type CoverageReport,
  type RunState,
  type SaveSlot,
} from '../../core/runtime';
import { Dialog } from '../components/Dialog';
import { Button, Card, Chip, EmptyState, IconButton, StatTile, Switch } from '../components/kit';
import { PageHeader } from '../components/Shell';
import { useApp } from '../state/store';

const MAX_SLOTS = 10;

export function PlayPage() {
  const story = useApp((s) => s.story)!;
  const platform = useApp((s) => s.platform);
  const playFrom = useApp((s) => s.playFrom);
  const setPlayFrom = useApp((s) => s.setPlayFrom);
  const toast = useApp((s) => s.toast);
  const select = useApp((s) => s.select);
  const navigate = useApp((s) => s.navigate);
  // The run restarts whenever the story or the "Play from here" passage changes.
  // Keying the session avoids resetting state from an effect.
  const runKey = `${story.id}|${playFrom ?? ''}`;
  const [session, setSession] = useState<{ key: string; state: RunState | null } | null>(null);
  const [debug, setDebug] = useState(false);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [slots, setSlots] = useState<SaveSlot[]>([]);
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);

  const state = useMemo(() => {
    if (session?.key === runKey) return session.state;
    try {
      return playFrom ? startRunAt(story, playFrom) : startRun(story);
    } catch {
      return null;
    }
    // A fresh run is only needed when the key changes, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, runKey]);
  const setState = (next: RunState) => setSession({ key: runKey, state: next });

  // Keep the running state valid if the author edits the story in another tab.
  const safeState = useMemo(() => (state ? reconcileState(story, state).state : null), [story, state]);

  useEffect(() => {
    if (!slotsOpen || !platform) return;
    let alive = true;
    platform.repo.loadSlots(story.id).then(
      (s) => alive && setSlots(s),
      () => alive && setSlots([]),
    );
    return () => {
      alive = false;
    };
  }, [slotsOpen, platform, story.id]);

  // Number keys pick choices, like the exported player.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target as HTMLElement).closest('input, textarea, select, [role="dialog"]')
      )
        return;
      const n = Number(e.key);
      if (n >= 1 && n <= 9)
        document.querySelectorAll<HTMLButtonElement>('.reader-choices button:not(:disabled)')[n - 1]?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!safeState) {
    return (
      <div className="page">
        <EmptyState icon={Flag} title="Nothing to play yet" hint="Set a start passage on the map first.">
          <Button onClick={() => navigate('map')}>Open map</Button>
        </EmptyState>
      </div>
    );
  }

  const passage = currentPassage(story, safeState);
  const { choices, warnings } = availableChoices(story, safeState);
  const ended = isEnding(story, safeState);
  const allWarnings = [...new Set([...safeState.warnings, ...warnings])];

  const restart = () => {
    setPlayFrom(null);
    setSession({ key: `${story.id}|`, state: startRun(story) });
  };

  const persistSlots = async (next: SaveSlot[]) => {
    if (!platform) return;
    try {
      await platform.repo.saveSlots(story.id, next);
      setSlots(next);
    } catch (e) {
      toast(`Could not save: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  const runCoverage = () => {
    try {
      setCoverage(randomPlaythroughs(story, 300, 500, Date.now() % 100000));
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };
  const unvisited = coverage ? Object.values(story.passages).filter((p) => !coverage.visited.has(p.id)) : [];

  return (
    <div className="page play-page">
      <PageHeader
        title="Play"
        subtitle="Read your story the way a reader will. Number keys pick choices."
        actions={
          <>
            <Button
              icon={StepBack}
              disabled={!canGoBack(safeState)}
              onClick={() => setState(goBack(safeState))}
            >
              Back
            </Button>
            <Button icon={RotateCcw} onClick={restart}>
              Restart
            </Button>
            <Button icon={Save} onClick={() => setSlotsOpen(true)}>
              Saves
            </Button>
          </>
        }
      />
      <div className="play-layout">
        <article className="reader" aria-live="polite">
          {playFrom && (
            <Chip tone="warning" onClick={restart} title="Restart from the real beginning">
              Playing from "{story.passages[playFrom]?.title}" with starting variables
            </Chip>
          )}
          <h2>{passage?.title}</h2>
          <div
            className="reader-text"
            dangerouslySetInnerHTML={{ __html: renderMarkup(passage?.body ?? '', safeState.vars) }}
          />
          {ended ? (
            <p className="reader-end">The End</p>
          ) : (
            <ol className="reader-choices">
              {choices.map((c, i) => (
                <li key={c.choice.id}>
                  <button
                    type="button"
                    disabled={!c.enabled}
                    title={c.enabled ? undefined : 'This choice is not linked to a passage yet'}
                    onClick={() => setState(choose(story, safeState, c.choice.id))}
                  >
                    <span className="choice-num">{i + 1}</span>
                    {c.choice.label || 'Continue'}
                  </button>
                </li>
              ))}
            </ol>
          )}
          <div className="row gap-s">
            <Button small variant="text" onClick={() => passage && (select(passage.id), navigate('map'))}>
              Edit this passage
            </Button>
          </div>
        </article>

        <div className="stack">
          <Card title="Inspector">
            <Switch
              checked={debug}
              onChange={setDebug}
              label={
                <span className="row gap-s">
                  <Bug size={15} aria-hidden /> Show variables
                </span>
              }
            />
            {debug && (
              <table className="var-table">
                <tbody>
                  {Object.entries(safeState.vars).map(([k, v]) => (
                    <tr key={k}>
                      <th>{k}</th>
                      <td>{JSON.stringify(v)}</td>
                    </tr>
                  ))}
                  {Object.keys(safeState.vars).length === 0 && (
                    <tr>
                      <td className="muted">No variables</td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
            <p className="muted small">Turn {safeState.turn}</p>
            {allWarnings.map((w) => (
              <p key={w} className="field-error row gap-s">
                <TriangleAlert size={14} aria-hidden /> {w}
              </p>
            ))}
          </Card>

          <Card
            title="Test every path"
            subtitle="Plays 300 random runs to find passages nobody can reach and runs that get stuck."
          >
            <Button icon={Dices} onClick={runCoverage}>
              Run playthroughs
            </Button>
            {coverage && (
              <>
                <div className="tiles tiles-small">
                  <StatTile
                    icon={Gauge}
                    label="Passages seen"
                    value={`${Math.round(coverage.coverage * 100)}%`}
                    tone={coverage.coverage === 1 ? 'success' : 'warning'}
                  />
                  <StatTile icon={Flag} label="Endings reached" value={coverage.endingsReached.size} />
                  <StatTile
                    icon={TriangleAlert}
                    label="Stuck runs"
                    value={[...coverage.stuckAt.values()].reduce((a, b) => a + b, 0)}
                    tone={coverage.stuckAt.size ? 'error' : undefined}
                  />
                  <StatTile
                    icon={Repeat}
                    label="Endless loops"
                    value={coverage.loops}
                    tone={coverage.loops ? 'warning' : undefined}
                  />
                </div>
                {unvisited.length > 0 && (
                  <div className="row gap-s wrap">
                    <span className="muted small">Never reached:</span>
                    {unvisited.slice(0, 30).map((p) => (
                      <Chip key={p.id} tone="warning" onClick={() => (select(p.id), navigate('map'))}>
                        {p.title || 'Untitled'}
                      </Chip>
                    ))}
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      </div>

      <Dialog open={slotsOpen} title="Save slots" onClose={() => setSlotsOpen(false)}>
        <div className="stack-s">
          <Button
            icon={Save}
            variant="filled"
            disabled={slots.length >= MAX_SLOTS}
            onClick={() =>
              void persistSlots([
                {
                  id: newId('slot_'),
                  name: `${passage?.title ?? 'Save'} · turn ${safeState.turn}`,
                  createdAt: new Date().toISOString(),
                  storyId: story.id,
                  passageTitle: passage?.title ?? '',
                  state: safeState,
                },
                ...slots,
              ])
            }
          >
            Save here
          </Button>
          {slots.length === 0 && <p className="muted small">No saves yet.</p>}
          {slots.map((slot) => (
            <div key={slot.id} className="slot-row">
              <span className="grow">
                <strong>{slot.name}</strong>
                <span className="muted small block">{new Date(slot.createdAt).toLocaleString()}</span>
              </span>
              <IconButton
                icon={Upload}
                label="Load"
                onClick={() => {
                  const { state: loaded, repaired } = reconcileState(story, slot.state);
                  setPlayFrom(null);
                  setSession({ key: `${story.id}|`, state: loaded });
                  setSlotsOpen(false);
                  if (repaired.length) toast(repaired.join(' '), 'info');
                }}
              />
              <IconButton
                icon={Trash2}
                label="Delete save"
                onClick={() => void persistSlots(slots.filter((s) => s.id !== slot.id))}
              />
            </div>
          ))}
        </div>
      </Dialog>
    </div>
  );
}
