/**
 * AI co-writer panel. Nothing the AI writes touches the story until the
 * author presses an Accept button, and every accept is one undo step.
 */
import { Check, GitMerge, ListPlus, PenLine, RotateCcw, Sparkles, Square, Wand2, X } from 'lucide-react';
import { useState } from 'react';
import type { Passage } from '../../../core/model';
import { addChildPassage, addChoice, addPassage, updatePassage, CHILD_OFFSET_X } from '../../../core/ops';
import { parseChoices, parseTitled, type AiAction } from '../../../core/prompt';
import { Button, Chip, EmptyState, SelectField, TextField } from '../../components/kit';
import { useAiRunner } from '../../state/ai';
import { useApp } from '../../state/store';

type Kind = AiAction['kind'];

export function AiPanel({ passage }: { passage: Passage }) {
  const story = useApp((s) => s.story)!;
  const edit = useApp((s) => s.edit);
  const select = useApp((s) => s.select);
  const navigate = useApp((s) => s.navigate);
  const toast = useApp((s) => s.toast);
  const providers = useApp((s) => s.settings.ai.providers);
  const { run, start, cancel, clear } = useAiRunner();
  const [last, setLast] = useState<AiAction | null>(null);
  const [instruction, setInstruction] = useState('');
  const [choiceLabel, setChoiceLabel] = useState('');
  const [bridgeTo, setBridgeTo] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const ready = providers.some((p) => p.enabled && p.model.trim());
  if (!ready) {
    return (
      <EmptyState
        icon={Sparkles}
        title="Set up an AI provider"
        hint="Use a free local model (Ollama, LM Studio, KoboldCpp) or a free cloud tier. Writing without AI works too."
      >
        <Button variant="filled" onClick={() => navigate('settings')}>
          Open AI settings
        </Button>
      </EmptyState>
    );
  }

  const go = (action: AiAction) => {
    setLast(action);
    setPicked(new Set());
    void start(story, action);
  };

  const unlinked = passage.choices.filter((c) => !c.target && c.label.trim());
  const suggestions = last?.kind === 'suggest-choices' && !run.running ? parseChoices(run.text) : [];
  const done = !run.running && run.text.trim().length > 0 && !run.error;

  const accept = () => {
    if (!last || !done) return;
    const text = run.text.trim();
    const pid = passage.id;
    const kind: Kind = last.kind;
    if (kind === 'continue') {
      edit((s) => {
        const body = s.passages[pid]?.body ?? '';
        return updatePassage(s, pid, { body: body.trim() ? `${body.trimEnd()}\n\n${text}` : text });
      });
    } else if (kind === 'rewrite') {
      edit((s) => updatePassage(s, pid, { body: text }));
    } else if (kind === 'summarize') {
      edit((s) => updatePassage(s, pid, { summary: text.slice(0, 2000) }));
    } else if (kind === 'write-for-choice' && last.kind === 'write-for-choice') {
      const { title, body } = parseTitled(text, last.choiceLabel.slice(0, 60));
      const existing = passage.choices.find((c) => !c.target && c.label.trim() === last.choiceLabel.trim());
      let newId = '';
      edit((s) => {
        if (existing) {
          const idx = s.passages[pid]!.choices.findIndex((c) => c.id === existing.id);
          const from = s.passages[pid]!;
          const [s1, p] = addPassage(s, {
            title,
            body,
            position: { x: from.position.x + CHILD_OFFSET_X, y: from.position.y + Math.max(0, idx) * 170 },
          });
          newId = p.id;
          const choices = s1.passages[pid]!.choices.map((c) =>
            c.id === existing.id ? { ...c, target: p.id } : c,
          );
          return updatePassage(s1, pid, { choices });
        }
        const r = addChildPassage(s, pid, last.choiceLabel, { title, body });
        newId = r.passage.id;
        return r.story;
      });
      if (newId) select(newId);
    } else if (kind === 'bridge' && last.kind === 'bridge') {
      const { title, body } = parseTitled(text, 'Bridge');
      let newId = '';
      edit((s) => {
        const from = s.passages[last.fromId];
        const to = s.passages[last.toId];
        if (!from || !to) throw new Error('One of the passages no longer exists.');
        const [s1, p] = addPassage(s, {
          title,
          body,
          position: {
            x: Math.round((from.position.x + to.position.x) / 2),
            y: Math.round((from.position.y + to.position.y) / 2) + 120,
          },
        });
        newId = p.id;
        const [s2] = addChoice(s1, from.id, { label: 'Continue', target: p.id });
        return addChoice(s2, p.id, { label: 'Continue', target: to.id })[0];
      });
      if (newId) select(newId);
    }
    toast('Added to your story. Ctrl+Z undoes it.', 'success');
    clear();
  };

  const addPickedChoices = () => {
    const chosen = suggestions.filter((_, i) => picked.has(i));
    if (chosen.length === 0) return;
    edit((s) => chosen.reduce((acc, c) => addChoice(acc, passage.id, { label: c.label })[0], s));
    toast(
      `Added ${chosen.length} choice${chosen.length > 1 ? 's' : ''}. Use "Write next" to draft where they lead.`,
      'success',
    );
    clear();
  };

  const acceptLabel: Partial<Record<Kind, string>> = {
    continue: 'Append to passage',
    rewrite: 'Replace passage text',
    summarize: 'Use as recap',
    'write-for-choice': 'Create linked passage',
    bridge: 'Insert between passages',
  };

  return (
    <div className="ai-panel stack">
      <div className="ai-actions">
        <Button
          icon={PenLine}
          disabled={run.running}
          onClick={() => go({ kind: 'continue', passageId: passage.id })}
        >
          {passage.body.trim() ? 'Continue writing' : 'Write this passage'}
        </Button>
        <Button
          icon={ListPlus}
          disabled={run.running}
          onClick={() => go({ kind: 'suggest-choices', passageId: passage.id, count: 3 })}
        >
          Suggest choices
        </Button>
        <Button
          icon={RotateCcw}
          disabled={run.running || !passage.body.trim()}
          onClick={() => go({ kind: 'summarize', passageId: passage.id })}
        >
          Write recap
        </Button>
      </div>

      <div className="row gap-s">
        <TextField
          className="grow"
          aria-label="Rewrite instruction"
          placeholder="Rewrite: e.g. make it scarier"
          value={instruction}
          maxLength={300}
          onChange={(e) => setInstruction(e.target.value)}
        />
        <Button
          icon={Wand2}
          disabled={run.running || !passage.body.trim()}
          onClick={() => go({ kind: 'rewrite', passageId: passage.id, instruction })}
        >
          Rewrite
        </Button>
      </div>

      <div className="row gap-s">
        <TextField
          className="grow"
          aria-label="Reader's choice"
          placeholder="Write next: what the reader does"
          list={`unlinked-${passage.id}`}
          value={choiceLabel}
          maxLength={300}
          onChange={(e) => setChoiceLabel(e.target.value)}
        />
        <datalist id={`unlinked-${passage.id}`}>
          {unlinked.map((c) => (
            <option key={c.id} value={c.label} />
          ))}
        </datalist>
        <Button
          icon={Sparkles}
          disabled={run.running || !choiceLabel.trim()}
          onClick={() =>
            go({ kind: 'write-for-choice', passageId: passage.id, choiceLabel: choiceLabel.trim() })
          }
        >
          Write next
        </Button>
      </div>
      {unlinked.length > 0 && (
        <div className="row gap-s wrap">
          <span className="muted small">Unlinked choices:</span>
          {unlinked.map((c) => (
            <Chip key={c.id} onClick={() => setChoiceLabel(c.label)}>
              {c.label}
            </Chip>
          ))}
        </div>
      )}

      <div className="row gap-s">
        <SelectField
          className="grow"
          aria-label="Bridge to passage"
          value={bridgeTo}
          onChange={(e) => setBridgeTo(e.target.value)}
        >
          <option value="">Bridge to… (write a passage that connects)</option>
          {Object.values(story.passages)
            .filter((p) => p.id !== passage.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.title || 'Untitled'}
              </option>
            ))}
        </SelectField>
        <Button
          icon={GitMerge}
          disabled={run.running || !bridgeTo}
          onClick={() => go({ kind: 'bridge', fromId: passage.id, toId: bridgeTo })}
        >
          Bridge
        </Button>
      </div>

      {(run.running || run.text || run.error) && (
        <div className="ai-output">
          <div className="row gap-s wrap ai-meta">
            {run.report && (
              <span
                className="muted small"
                title={
                  run.report.codexDropped.length
                    ? `Left out to fit the budget: ${run.report.codexDropped.join(', ')}`
                    : undefined
                }
              >
                Context: {run.report.codexIncluded.length} codex · {run.report.pathLength} passages · ~
                {run.report.tokens.toLocaleString()} tokens
              </span>
            )}
            {run.result && <Chip tone="primary">{run.result.model}</Chip>}
            {run.result?.skipped.map((s) => (
              <Chip key={s.providerId} tone="warning" title={s.error}>
                skipped {s.name}
              </Chip>
            ))}
          </div>
          {run.error && <p className="field-error">{run.error}</p>}
          {last?.kind === 'suggest-choices' && suggestions.length > 0 ? (
            <div className="stack-s">
              {suggestions.map((c, i) => (
                <label key={i} className="suggestion">
                  <input
                    type="checkbox"
                    checked={picked.has(i)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(i);
                      else next.delete(i);
                      setPicked(next);
                    }}
                  />
                  <span>
                    <strong>{c.label}</strong>
                    {c.idea && <span className="muted block small">{c.idea}</span>}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            run.text && <div className="ai-text">{run.text}</div>
          )}
          {last?.kind === 'suggest-choices' && done && suggestions.length === 0 && (
            <p className="muted small">
              The model did not return usable choices. Try again or pick another model.
            </p>
          )}
          <div className="row gap-s wrap">
            {run.running ? (
              <Button icon={Square} variant="outlined" onClick={cancel}>
                Stop
              </Button>
            ) : (
              <>
                {last?.kind === 'suggest-choices' ? (
                  <Button
                    icon={Check}
                    variant="filled"
                    disabled={picked.size === 0}
                    onClick={addPickedChoices}
                  >
                    Add selected choices
                  </Button>
                ) : (
                  done &&
                  last && (
                    <Button icon={Check} variant="filled" onClick={accept}>
                      {acceptLabel[last.kind] ?? 'Accept'}
                    </Button>
                  )
                )}
                {last && (
                  <Button icon={RotateCcw} onClick={() => go(last)}>
                    Try again
                  </Button>
                )}
                <Button icon={X} variant="text" onClick={clear}>
                  Discard
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
