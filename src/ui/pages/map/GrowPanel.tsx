/**
 * W1 Grow branch UI: choose depth/breadth/cap, watch drafts arrive, then
 * review each one (edit, accept, reject) before adding them to the story.
 * Nothing touches the story until "Add to story"; that is one undo step.
 */
import { Check, CheckCheck, GitBranchPlus, Sparkles, Square, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  applyDrafts,
  clampGrow,
  effectiveStatus,
  estimateRequests,
  growBranch,
  type DraftPassage,
  type GrowOptions,
  type GrowStep,
} from '../../../core/grow';
import type { Passage } from '../../../core/model';
import { Button, Chip, EmptyState, SelectField, TextArea, TextField } from '../../components/kit';
import { completePrompt, friendlyAiError, promptOptionsFrom } from '../../state/ai';
import { useApp } from '../../state/store';

export function GrowPanel({ passage }: { passage: Passage }) {
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const edit = useApp((s) => s.edit);
  const select = useApp((s) => s.select);
  const navigate = useApp((s) => s.navigate);
  const toast = useApp((s) => s.toast);
  const [drafts, setDrafts] = useState<DraftPassage[]>([]);
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState<GrowStep | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const opts = settings.ai.grow;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      ctrl.current?.abort();
    };
  }, []);

  const ready = settings.ai.providers.some((p) => p.enabled && p.model.trim());
  if (!ready) {
    return (
      <EmptyState
        icon={GitBranchPlus}
        title="Grow branch needs an AI provider"
        hint="Grow branch drafts several passages in a row, so a local model (no limits) works best."
      >
        <Button variant="filled" onClick={() => navigate('settings')}>
          Open AI settings
        </Button>
      </EmptyState>
    );
  }

  const setOpts = (patch: Partial<GrowOptions>) =>
    updateSettings((s) => ({ ...s, ai: { ...s.ai, grow: clampGrow({ ...s.ai.grow, ...patch }) } }));

  const start = async () => {
    ctrl.current?.abort();
    const controller = new AbortController();
    ctrl.current = controller;
    const { story, settings: current } = useApp.getState();
    if (!story) return;
    setDrafts([]);
    setSummary(null);
    setRunning(true);
    const res = await growBranch(
      story,
      passage.id,
      current.ai.grow,
      (prompt, s) => {
        if (mounted.current) setStep(s);
        return completePrompt(prompt, s.kind === 'write' ? 'prose' : 'quick', controller.signal).catch(
          (e: unknown) => {
            throw new Error(friendlyAiError(e));
          },
        );
      },
      promptOptionsFrom(current),
      {
        signal: controller.signal,
        templates: current.ai.templates,
        onDraft: (d) => mounted.current && setDrafts((prev) => [...prev, d]),
      },
    );
    if (!mounted.current) return;
    setRunning(false);
    setStep(null);
    setDrafts(res.drafts);
    setSummary(
      `${res.drafts.length} draft${res.drafts.length === 1 ? '' : 's'} from ${res.requests} request${res.requests === 1 ? '' : 's'} (~${res.promptTokens.toLocaleString()} prompt tokens).` +
        (res.stoppedReason ? ` Stopped early: ${res.stoppedReason}` : ''),
    );
    if (ctrl.current === controller) ctrl.current = null;
  };

  const setStatus = (key: string, status: DraftPassage['status']) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, status } : d)));
  const patchDraft = (key: string, patch: Partial<DraftPassage>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const acceptedCount = drafts.filter((d) => effectiveStatus(drafts, d.key) === 'accepted').length;

  const addToStory = () => {
    let created: string[] = [];
    edit((s) => {
      const r = applyDrafts(s, passage.id, drafts);
      created = r.created;
      return r.story;
    });
    if (created.length) {
      toast(`Added ${created.length} passage${created.length > 1 ? 's' : ''}. Ctrl+Z undoes it.`, 'success');
      setDrafts([]);
      setSummary(null);
      select(created[0]!);
    }
  };

  return (
    <div className="stack grow-panel">
      <p className="muted small">
        Drafts a whole branch below <strong>{passage.title || 'this passage'}</strong>: the AI suggests
        choices, then writes the passage behind each one, level by level. You review every draft before
        anything is added.
      </p>
      <div className="row gap-s wrap">
        <SelectField
          label="Levels"
          value={String(opts.depth)}
          disabled={running}
          onChange={(e) => setOpts({ depth: Number(e.target.value) })}
        >
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Choices each"
          value={String(opts.breadth)}
          disabled={running}
          onChange={(e) => setOpts({ breadth: Number(e.target.value) })}
        >
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Max passages"
          type="number"
          min={1}
          max={20}
          disabled={running}
          value={opts.maxPassages}
          onChange={(e) => setOpts({ maxPassages: Number(e.target.value) })}
        />
      </div>
      <p className="muted small">
        Up to {estimateRequests(opts)} AI requests, one at a time. Free cloud tiers count each one against
        their limits.
      </p>
      <div className="row gap-s">
        {running ? (
          <Button icon={Square} variant="outlined" onClick={() => ctrl.current?.abort()}>
            Stop
          </Button>
        ) : (
          <Button icon={Sparkles} variant="filled" onClick={() => void start()}>
            {drafts.length ? 'Grow again' : 'Grow branch'}
          </Button>
        )}
        {running && step && (
          <span className="muted small" aria-live="polite">
            {step.kind === 'suggest' ? `Finding choices for "${step.label}"…` : `Writing "${step.label}"…`} (
            {step.drafted}/{step.max})
          </span>
        )}
      </div>
      {summary && <p className="muted small">{summary}</p>}

      {drafts.length > 0 && (
        <div className="stack-s" aria-label="Review queue">
          <div className="row gap-s wrap">
            <h4 className="grow">Review ({drafts.length})</h4>
            <Button
              small
              icon={CheckCheck}
              disabled={running}
              onClick={() => setDrafts((ds) => ds.map((d) => ({ ...d, status: 'accepted' })))}
            >
              Accept all
            </Button>
            <Button small icon={Trash2} variant="text" disabled={running} onClick={() => setDrafts([])}>
              Discard all
            </Button>
          </div>
          {drafts.map((d) => {
            const eff = effectiveStatus(drafts, d.key);
            const skipped = eff === 'rejected' && d.status !== 'rejected';
            return (
              <div key={d.key} className={`draft draft-${eff}`} style={{ marginLeft: (d.depth - 1) * 16 }}>
                <div className="row gap-s">
                  <span className="muted small grow">↳ {d.choiceLabel}</span>
                  {skipped ? (
                    <Chip tone="warning">skipped: parent rejected</Chip>
                  ) : (
                    <>
                      <Button
                        small
                        icon={Check}
                        variant={d.status === 'accepted' ? 'filled' : 'tonal'}
                        disabled={running}
                        aria-pressed={d.status === 'accepted'}
                        onClick={() => setStatus(d.key, d.status === 'accepted' ? 'pending' : 'accepted')}
                      >
                        Accept
                      </Button>
                      <Button
                        small
                        icon={X}
                        variant={d.status === 'rejected' ? 'danger' : 'text'}
                        disabled={running}
                        aria-pressed={d.status === 'rejected'}
                        onClick={() => setStatus(d.key, d.status === 'rejected' ? 'pending' : 'rejected')}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                </div>
                <TextField
                  aria-label="Draft title"
                  value={d.title}
                  maxLength={200}
                  disabled={running}
                  onChange={(e) => patchDraft(d.key, { title: e.target.value })}
                />
                <TextArea
                  aria-label="Draft text"
                  rows={4}
                  value={d.body}
                  maxLength={200_000}
                  disabled={running}
                  onChange={(e) => patchDraft(d.key, { body: e.target.value })}
                />
              </div>
            );
          })}
          <Button
            icon={GitBranchPlus}
            variant="filled"
            disabled={running || acceptedCount === 0}
            onClick={addToStory}
          >
            Add {acceptedCount} accepted passage{acceptedCount === 1 ? '' : 's'} to story
          </Button>
        </div>
      )}
    </div>
  );
}
