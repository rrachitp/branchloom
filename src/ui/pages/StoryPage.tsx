import {
  BookText,
  FileCode2,
  FileDown,
  Flag,
  Globe,
  ListTree,
  Plus,
  Trash2,
  Type,
  Variable,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import playerJs from '../../generated/player.js?raw';
import { analyze } from '../../core/graph';
import { exportHtml } from '../../core/io/html';
import { FILE_EXTENSION, serializeStory, slugify } from '../../core/io/json';
import { exportTwee } from '../../core/io/twee';
import { POVS, TENSES, VARIABLE_TYPES, variableSchema, type VariableDef } from '../../core/model';
import { renameVariable, setVariables, updateMeta, updateSetup } from '../../core/ops';
import {
  Button,
  Card,
  IconButton,
  RequiredTextField,
  Segmented,
  SelectField,
  StatTile,
  TextArea,
  TextField,
} from '../components/kit';
import { RatingPicker } from '../components/RatingPicker';
import { PageHeader } from '../components/Shell';
import { useApp } from '../state/store';
import { APP_VERSION } from '../version';

function VariableRow({
  v,
  onChange,
  onRemove,
  nameError,
}: {
  v: VariableDef;
  onChange: (v: VariableDef) => void;
  onRemove: () => void;
  nameError?: string;
}) {
  return (
    <div className="var-row">
      <TextField
        aria-label="Variable name"
        value={v.name}
        error={nameError}
        maxLength={40}
        onChange={(e) => onChange({ ...v, name: e.target.value.replace(/\s/g, '_') })}
      />
      <SelectField
        aria-label="Type"
        value={v.type}
        onChange={(e) => {
          const type = e.target.value as VariableDef['type'];
          onChange({ ...v, type, initial: type === 'number' ? 0 : type === 'boolean' ? false : '' });
        }}
      >
        {VARIABLE_TYPES.map((t) => (
          <option key={t} value={t}>
            {t === 'number' ? 'Number' : t === 'boolean' ? 'Yes / no' : 'Text'}
          </option>
        ))}
      </SelectField>
      {v.type === 'boolean' ? (
        <SelectField
          aria-label="Starts as"
          value={String(v.initial)}
          onChange={(e) => onChange({ ...v, initial: e.target.value === 'true' })}
        >
          <option value="false">false</option>
          <option value="true">true</option>
        </SelectField>
      ) : (
        <TextField
          aria-label="Starts as"
          type={v.type === 'number' ? 'number' : 'text'}
          value={String(v.initial)}
          onChange={(e) =>
            onChange({ ...v, initial: v.type === 'number' ? Number(e.target.value) || 0 : e.target.value })
          }
        />
      )}
      <TextField
        aria-label="Description"
        placeholder="What it tracks"
        value={v.description}
        maxLength={500}
        onChange={(e) => onChange({ ...v, description: e.target.value })}
      />
      <IconButton icon={Trash2} label={`Remove ${v.name}`} onClick={onRemove} />
    </div>
  );
}

export function StoryPage() {
  const story = useApp((s) => s.story)!;
  const edit = useApp((s) => s.edit);
  const platform = useApp((s) => s.platform);
  const toast = useApp((s) => s.toast);
  const accent = useApp((s) => s.settings.theme.accent);
  const stats = useMemo(() => analyze(story).stats, [story]);
  // Variables are edited as a draft and committed only when valid, so a
  // half-typed name never breaks conditions elsewhere.
  const [draft, setDraft] = useState<VariableDef[] | null>(null);
  const vars = draft ?? story.variables;

  const nameErrors = vars.map((v, i) => {
    const r = variableSchema.shape.name.safeParse(v.name);
    if (!r.success) return r.error.issues[0]?.message ?? 'Invalid name';
    if (vars.findIndex((x) => x.name === v.name) !== i) return 'Name already used';
    return undefined;
  });

  const commitVars = (next: VariableDef[]) => {
    setDraft(next);
    const valid = next.every(
      (v, i) => variableSchema.safeParse(v).success && next.findIndex((x) => x.name === v.name) === i,
    );
    if (valid) {
      edit(
        (s) => {
          // A name change at the same position is a rename: update every use of it too.
          let out = s;
          if (s.variables.length === next.length) {
            next.forEach((v, i) => {
              const before = s.variables[i]?.name;
              if (before && before !== v.name && !out.variables.some((x) => x.name === v.name)) {
                out = renameVariable(out, before, v.name);
              }
            });
          }
          return setVariables(out, next);
        },
        { coalesceKey: 'vars' },
      );
      setDraft(null);
    }
  };

  const doExport = async (kind: 'json' | 'twee' | 'html') => {
    if (!platform) return;
    try {
      const base = slugify(story.title);
      const [name, contents, filter] =
        kind === 'json'
          ? [
              `${base}${FILE_EXTENSION}`,
              serializeStory(story),
              { name: 'Branchloom story', extensions: ['json'] },
            ]
          : kind === 'twee'
            ? [`${base}.twee`, exportTwee(story), { name: 'Twine (Twee 3)', extensions: ['twee', 'tw'] }]
            : [
                `${base}.html`,
                exportHtml(story, { playerJs, accent, appVersion: APP_VERSION }),
                { name: 'Web page', extensions: ['html'] },
              ];
      const saved = await platform.saveFile(name, contents, [filter]);
      if (saved) toast(`Exported ${saved}.`, 'success');
    } catch (e) {
      toast(`Export failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader
        title="Story"
        subtitle="Details, how the AI should write, the variables your choices use, and export."
      />
      <div className="tiles">
        <StatTile icon={ListTree} label="Passages" value={stats.passages} />
        <StatTile icon={Type} label="Words" value={stats.words.toLocaleString()} />
        <StatTile icon={BookText} label="Choices" value={stats.choices} />
        <StatTile icon={Flag} label="Endings" value={stats.endings} />
      </div>

      <div className="two-col">
        <Card title="Details">
          <div className="stack">
            <RequiredTextField
              label="Title"
              value={story.title}
              maxLength={200}
              onCommit={(title) => edit((s) => updateMeta(s, { title }), { coalesceKey: 'title' })}
            />
            <TextField
              label="Author"
              value={story.author}
              maxLength={120}
              onChange={(e) =>
                edit((s) => updateMeta(s, { author: e.target.value }), { coalesceKey: 'author' })
              }
            />
            <TextArea
              label="Description"
              rows={3}
              value={story.description}
              maxLength={5000}
              onChange={(e) =>
                edit((s) => updateMeta(s, { description: e.target.value }), { coalesceKey: 'desc' })
              }
            />
            <TextField
              label="Tags"
              hint="Comma separated"
              value={story.tags.join(', ')}
              onChange={(e) =>
                edit(
                  (s) =>
                    updateMeta(s, {
                      tags: e.target.value
                        .split(',')
                        .map((t) => t.trim())
                        .filter(Boolean)
                        .slice(0, 50),
                    }),
                  { coalesceKey: 'tags' },
                )
              }
            />
            <div className="field">
              <span className="label">Audience rating</span>
              <RatingPicker
                value={story.rating}
                onChange={(rating) => edit((s) => updateMeta(s, { rating }))}
              />
            </div>
          </div>
        </Card>

        <Card
          title="How the AI should write"
          subtitle="Sent with every AI request for this story. All optional."
        >
          <div className="stack">
            <TextField
              label="Genre"
              placeholder="Cosy mystery, space opera…"
              value={story.setup.genre}
              maxLength={120}
              onChange={(e) =>
                edit((s) => updateSetup(s, { genre: e.target.value }), { coalesceKey: 'genre' })
              }
            />
            <TextArea
              label="Premise"
              rows={3}
              value={story.setup.premise}
              maxLength={5000}
              onChange={(e) =>
                edit((s) => updateSetup(s, { premise: e.target.value }), { coalesceKey: 'premise' })
              }
            />
            <TextArea
              label="Style guide"
              rows={2}
              placeholder="Short paragraphs, dry humour…"
              value={story.setup.style}
              maxLength={5000}
              onChange={(e) =>
                edit((s) => updateSetup(s, { style: e.target.value }), { coalesceKey: 'style' })
              }
            />
            <div className="row gap-m wrap">
              <div className="field">
                <span className="label">Point of view</span>
                <Segmented
                  label="Point of view"
                  value={story.setup.pov}
                  options={POVS.map((p) => ({
                    value: p,
                    label: p === 'first' ? '1st' : p === 'second' ? '2nd (you)' : '3rd',
                  }))}
                  onChange={(pov) => edit((s) => updateSetup(s, { pov }))}
                />
              </div>
              <div className="field">
                <span className="label">Tense</span>
                <Segmented
                  label="Tense"
                  value={story.setup.tense}
                  options={TENSES.map((t) => ({ value: t, label: t === 'past' ? 'Past' : 'Present' }))}
                  onChange={(tense) => edit((s) => updateSetup(s, { tense }))}
                />
              </div>
            </div>
            <TextArea
              label="Extra instructions"
              rows={2}
              placeholder="Never kill the dog. Use British spelling."
              value={story.setup.aiInstructions}
              maxLength={5000}
              onChange={(e) =>
                edit((s) => updateSetup(s, { aiInstructions: e.target.value }), { coalesceKey: 'instr' })
              }
            />
          </div>
        </Card>
      </div>

      <Card
        title={
          <span className="row gap-s">
            <Variable size={18} aria-hidden /> Variables
          </span>
        }
        subtitle="Track things like gold, health or a met-the-dragon flag. Use them in choice conditions (gold >= 10), effects (gold -= 5) and text ({{gold}}). Renaming a variable updates every place it is used."
        actions={
          <Button
            small
            icon={Plus}
            onClick={() =>
              commitVars([
                ...vars,
                { name: `var${vars.length + 1}`, type: 'number', initial: 0, description: '' },
              ])
            }
          >
            Add variable
          </Button>
        }
      >
        {vars.length === 0 ? (
          <p className="muted">No variables yet. Stories work fine without them.</p>
        ) : (
          <div className="stack-s">
            <div className="var-row var-head muted small">
              <span>Name</span>
              <span>Type</span>
              <span>Starts as</span>
              <span>Description</span>
              <span />
            </div>
            {vars.map((v, i) => (
              <VariableRow
                key={i}
                v={v}
                nameError={nameErrors[i]}
                onChange={(nv) => commitVars(vars.map((x, j) => (j === i ? nv : x)))}
                onRemove={() => commitVars(vars.filter((_, j) => j !== i))}
              />
            ))}
          </div>
        )}
      </Card>

      <Card title="Export" subtitle="Share or back up your story.">
        <div className="row gap-s wrap">
          <Button icon={Globe} variant="filled" onClick={() => void doExport('html')}>
            Playable web page (.html)
          </Button>
          <Button icon={FileDown} onClick={() => void doExport('json')}>
            Branchloom file (.json)
          </Button>
          <Button icon={FileCode2} onClick={() => void doExport('twee')}>
            Twine / SugarCube (.twee)
          </Button>
        </div>
        <p className="muted small">
          The web page is a single file that works offline and on GitHub Pages. The Twine export keeps
          choices, conditions and effects for the SugarCube format.
        </p>
      </Card>
    </div>
  );
}
