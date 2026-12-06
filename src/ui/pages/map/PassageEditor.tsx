import { ArrowDown, ArrowUp, Flag, LayoutGrid, Link2, Play, Plus, Star, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { validateCondition, validateEffects } from '../../../core/expr';
import { parentsOf } from '../../../core/graph';
import { layoutBranch } from '../../../core/layout';
import { countWords, type Choice, type Passage, type Story } from '../../../core/model';
import {
  addChoice,
  createTargetForChoice,
  deleteChoice,
  deletePassage,
  moveChoice,
  movePassages,
  setStart,
  updateChoice,
  updatePassage,
} from '../../../core/ops';
import { ConfirmDialog } from '../../components/Dialog';
import { Button, Chip, IconButton, SelectField, Switch, TextArea, TextField } from '../../components/kit';
import { useApp } from '../../state/store';

function ChoiceEditor({
  story,
  passage,
  choice,
  index,
  advanced,
}: {
  story: Story;
  passage: Passage;
  choice: Choice;
  index: number;
  advanced: boolean;
}) {
  const edit = useApp((s) => s.edit);
  const select = useApp((s) => s.select);
  const declared = useMemo(() => new Set(story.variables.map((v) => v.name)), [story.variables]);
  const condErr = validateCondition(choice.condition, declared)[0]?.message;
  const effErr = validateEffects(choice.effects, declared)[0]?.message;
  const others = useMemo(
    () => Object.values(story.passages).sort((a, b) => a.title.localeCompare(b.title)),
    [story.passages],
  );
  const key = `${passage.id}:${choice.id}`;
  return (
    <div className="choice-editor">
      <div className="row gap-s">
        <TextField
          className="grow"
          aria-label={`Choice ${index + 1} text`}
          placeholder="What the reader can do"
          value={choice.label}
          maxLength={500}
          onChange={(e) =>
            edit((s) => updateChoice(s, passage.id, choice.id, { label: e.target.value }), {
              coalesceKey: `${key}:label`,
            })
          }
        />
        <IconButton
          icon={ArrowUp}
          label="Move up"
          disabled={index === 0}
          onClick={() => edit((s) => moveChoice(s, passage.id, index, index - 1))}
        />
        <IconButton
          icon={ArrowDown}
          label="Move down"
          disabled={index === passage.choices.length - 1}
          onClick={() => edit((s) => moveChoice(s, passage.id, index, index + 1))}
        />
        <IconButton
          icon={Trash2}
          label="Delete choice"
          onClick={() => edit((s) => deleteChoice(s, passage.id, choice.id))}
        />
      </div>
      <div className="row gap-s">
        <SelectField
          className="grow"
          aria-label="Leads to"
          value={choice.target ?? ''}
          onChange={(e) =>
            edit((s) => updateChoice(s, passage.id, choice.id, { target: e.target.value || null }))
          }
        >
          <option value="">Not linked yet</option>
          {others.map((p) => (
            <option key={p.id} value={p.id}>
              → {p.title || 'Untitled'}
            </option>
          ))}
        </SelectField>
        {choice.target ? (
          <Button small variant="text" icon={Link2} onClick={() => select(choice.target)}>
            Go
          </Button>
        ) : (
          <Button
            small
            icon={Plus}
            onClick={() => {
              let id = '';
              edit((s) => {
                const r = createTargetForChoice(s, passage.id, choice.id);
                id = r.passage.id;
                return r.story;
              });
              if (id) select(id);
            }}
          >
            New passage
          </Button>
        )}
      </div>
      {(advanced || choice.condition || choice.effects) && (
        <div className="row gap-s">
          <TextField
            className="grow mono"
            aria-label="Condition"
            placeholder="Condition: gold >= 10"
            value={choice.condition}
            error={condErr}
            maxLength={1000}
            onChange={(e) =>
              edit((s) => updateChoice(s, passage.id, choice.id, { condition: e.target.value }), {
                coalesceKey: `${key}:cond`,
              })
            }
          />
          <TextField
            className="grow mono"
            aria-label="Effects"
            placeholder="Effects: gold -= 5"
            value={choice.effects}
            error={effErr}
            maxLength={1000}
            onChange={(e) =>
              edit((s) => updateChoice(s, passage.id, choice.id, { effects: e.target.value }), {
                coalesceKey: `${key}:eff`,
              })
            }
          />
        </div>
      )}
    </div>
  );
}

export function PassageEditor({ passage }: { passage: Passage }) {
  const story = useApp((s) => s.story)!;
  const edit = useApp((s) => s.edit);
  const select = useApp((s) => s.select);
  const navigate = useApp((s) => s.navigate);
  const setPlayFrom = useApp((s) => s.setPlayFrom);
  const advanced = useApp((s) => s.settings.advancedMode);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isStart = story.startPassageId === passage.id;
  const parents = useMemo(() => parentsOf(story, passage.id), [story, passage.id]);
  const words = countWords(passage.body);
  const id = passage.id;

  return (
    <div className="passage-editor stack">
      <div className="row gap-s wrap">
        {isStart ? (
          <Chip tone="primary" icon={Star}>
            Start
          </Chip>
        ) : (
          <Button small variant="text" icon={Star} onClick={() => edit((s) => setStart(s, id))}>
            Make start
          </Button>
        )}
        {parents.map((pid) => (
          <Chip key={pid} onClick={() => select(pid)} title="Go to a passage that leads here">
            ← {story.passages[pid]?.title || 'Untitled'}
          </Chip>
        ))}
        <span className="grow" />
        {passage.choices.some((c) => c.target) && (
          <Button
            small
            variant="text"
            icon={LayoutGrid}
            title="Arrange the passages below this one (Ctrl+Z undoes it)"
            onClick={() => edit((s) => movePassages(s, layoutBranch(s, id)))}
          >
            Tidy branch
          </Button>
        )}
        <Button
          small
          variant="text"
          icon={Play}
          onClick={() => {
            setPlayFrom(id);
            navigate('play');
          }}
        >
          Play from here
        </Button>
      </div>

      <TextField
        label="Title"
        value={passage.title}
        maxLength={200}
        onChange={(e) =>
          edit((s) => updatePassage(s, id, { title: e.target.value }), { coalesceKey: `${id}:title` })
        }
      />
      <TextArea
        label="Text"
        className="passage-body"
        rows={12}
        value={passage.body}
        maxLength={200_000}
        hint={`${words} words · **bold**, *italic*, {{variable}}, blank line = new paragraph`}
        onChange={(e) =>
          edit((s) => updatePassage(s, id, { body: e.target.value }), { coalesceKey: `${id}:body` })
        }
      />

      <div className="section-title row">
        <h4 className="grow">Choices</h4>
        <Button small icon={Plus} onClick={() => edit((s) => addChoice(s, id, { label: '' })[0])}>
          Add choice
        </Button>
      </div>
      {passage.choices.length === 0 ? (
        <p className="muted small">
          {passage.ending
            ? 'This is an ending.'
            : 'No choices yet. Add one, or mark this passage as an ending.'}
        </p>
      ) : (
        passage.choices.map((c, i) => (
          <ChoiceEditor key={c.id} story={story} passage={passage} choice={c} index={i} advanced={advanced} />
        ))
      )}

      <Switch
        checked={passage.ending}
        onChange={(ending) => edit((s) => updatePassage(s, id, { ending }))}
        label={
          <span className="row gap-s">
            <Flag size={15} aria-hidden /> This is an ending
          </span>
        }
        hint="Endings are not reported as dead ends."
      />

      <TextArea
        label="Recap for the AI"
        rows={2}
        maxLength={2000}
        value={passage.summary}
        hint="One or two sentences. Used instead of the full text when this passage is far back in the story."
        onChange={(e) =>
          edit((s) => updatePassage(s, id, { summary: e.target.value }), { coalesceKey: `${id}:summary` })
        }
      />
      {advanced && (
        <>
          <TextField
            label="Tags"
            hint="Comma separated"
            value={passage.tags.join(', ')}
            onChange={(e) =>
              edit(
                (s) =>
                  updatePassage(s, id, {
                    tags: e.target.value
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean)
                      .slice(0, 50),
                  }),
                {
                  coalesceKey: `${id}:tags`,
                },
              )
            }
          />
          <TextArea
            label="Private notes"
            rows={2}
            maxLength={20_000}
            value={passage.notes}
            onChange={(e) =>
              edit((s) => updatePassage(s, id, { notes: e.target.value }), { coalesceKey: `${id}:notes` })
            }
          />
        </>
      )}

      <Button variant="danger" small icon={Trash2} onClick={() => setConfirmDelete(true)}>
        Delete passage
      </Button>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete passage?"
        message={`"${passage.title || 'Untitled'}" will be deleted. Choices that lead here will become unlinked. You can undo this with Ctrl+Z.`}
        onConfirm={() => {
          edit((s) => deletePassage(s, id));
          select(null);
        }}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
