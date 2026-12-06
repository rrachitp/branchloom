import {
  BookOpen,
  Check,
  FileText,
  Flag,
  Gem,
  LayoutTemplate,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  User,
  X,
  type LucideIcon,
} from 'lucide-react';
import { createElement, useEffect, useMemo, useState } from 'react';
import { allTemplates, createEntry, createTemplate, fieldKeyFromLabel, findTemplate } from '../../core/codex';
import { FIELD_KINDS, type CodexEntry, type CodexTemplate, type TemplateField } from '../../core/model';
import { deleteEntry, deleteTemplate, upsertEntry, upsertTemplate } from '../../core/ops';
import { parseFields } from '../../core/prompt';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import {
  Button,
  Chip,
  EmptyState,
  IconButton,
  RequiredTextField,
  SelectField,
  Switch,
  TextArea,
  TextField,
} from '../components/kit';
import { PageHeader } from '../components/Shell';
import { useAiRunner } from '../state/ai';
import { useApp } from '../state/store';

const ICONS: Record<string, LucideIcon> = {
  user: User,
  'map-pin': MapPin,
  flag: Flag,
  gem: Gem,
  'book-open': BookOpen,
  'sticky-note': StickyNote,
};
/** Renders a template's icon. A function (not a component variable) keeps React from remounting it. */
function templateIcon(t: CodexTemplate | undefined, size: number, className?: string) {
  return createElement((t && ICONS[t.icon]) || FileText, { size, 'aria-hidden': true, className });
}
const KIND_LABEL: Record<(typeof FIELD_KINDS)[number], string> = {
  text: 'Short text',
  longtext: 'Paragraph',
  number: 'Number',
  list: 'List',
};

function TemplateEditor({ template, onClose }: { template: CodexTemplate; onClose: () => void }) {
  const edit = useApp((s) => s.edit);
  const [draft, setDraft] = useState<CodexTemplate>(template);
  const setField = (i: number, f: TemplateField) =>
    setDraft({ ...draft, fields: draft.fields.map((x, j) => (j === i ? f : x)) });
  const valid = draft.name.trim() && draft.fields.length > 0 && draft.fields.every((f) => f.label.trim());
  return (
    <Dialog
      open
      wide
      title={template.fields.length && template.name ? `Edit type: ${template.name}` : 'New entry type'}
      onClose={onClose}
      footer={
        <>
          <Button variant="text" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="filled"
            disabled={!valid}
            onClick={() => {
              edit((s) => upsertTemplate(s, { ...draft, name: draft.name.trim() }));
              onClose();
            }}
          >
            Save type
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="Type name"
          placeholder="Spell, Starship, Clue…"
          value={draft.name}
          maxLength={60}
          data-autofocus
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
        <h4>Fields</h4>
        {draft.fields.map((f, i) => (
          <div key={f.key} className="row gap-s">
            <TextField
              className="grow"
              aria-label="Field label"
              value={f.label}
              maxLength={60}
              onChange={(e) => setField(i, { ...f, label: e.target.value })}
            />
            <SelectField
              aria-label="Field kind"
              value={f.kind}
              onChange={(e) => setField(i, { ...f, kind: e.target.value as TemplateField['kind'] })}
            >
              {FIELD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </SelectField>
            <IconButton
              icon={Trash2}
              label="Remove field"
              disabled={draft.fields.length <= 1}
              onClick={() => setDraft({ ...draft, fields: draft.fields.filter((_, j) => j !== i) })}
            />
          </div>
        ))}
        <Button
          small
          icon={Plus}
          disabled={draft.fields.length >= 40}
          onClick={() => {
            const label = `Field ${draft.fields.length + 1}`;
            setDraft({
              ...draft,
              fields: [
                ...draft.fields,
                {
                  key: fieldKeyFromLabel(
                    label,
                    draft.fields.map((f) => f.key),
                  ),
                  label,
                  kind: 'longtext',
                  placeholder: '',
                },
              ],
            });
          }}
        >
          Add field
        </Button>
        <p className="muted small">Field labels can change later; existing entries keep their data.</p>
      </div>
    </Dialog>
  );
}

function EntryEditor({ entry }: { entry: CodexEntry }) {
  const story = useApp((s) => s.story)!;
  const edit = useApp((s) => s.edit);
  const toast = useApp((s) => s.toast);
  const aiReady = useApp((s) => s.settings.ai.providers.some((p) => p.enabled && p.model.trim()));
  const template = findTemplate(story, entry.templateId);
  const fields = template?.fields ?? [
    { key: 'content', label: 'Content', kind: 'longtext' as const, placeholder: '' },
  ];
  const { run, start, cancel, clear } = useAiRunner();
  const [idea, setIdea] = useState('');
  const [confirm, setConfirm] = useState(false);
  const proposed =
    !run.running && run.text
      ? parseFields(
          run.text,
          fields.map((f) => f.key),
        )
      : {};
  const hasProposal = Object.keys(proposed).length > 0;
  const update = (patch: Partial<CodexEntry>, key?: string) =>
    edit((s) => upsertEntry(s, { ...entry, ...patch }), key ? { coalesceKey: `${entry.id}:${key}` } : {});
  const applyProposal = (onlyEmpty: boolean) => {
    const merged = { ...entry.fields };
    for (const [k, v] of Object.entries(proposed)) if (!onlyEmpty || !merged[k]?.trim()) merged[k] = v;
    edit((s) => upsertEntry(s, { ...entry, fields: merged }));
    toast('Codex entry updated. Ctrl+Z undoes it.', 'success');
    clear();
  };

  return (
    <div className="stack entry-editor">
      <div className="row gap-s">
        {templateIcon(template, 22, 'accent')}
        <RequiredTextField
          className="grow entry-name"
          aria-label="Name"
          value={entry.name}
          maxLength={120}
          onCommit={(name) => update({ name }, 'name')}
        />
        <IconButton icon={Trash2} label="Delete entry" onClick={() => setConfirm(true)} />
      </div>
      <TextField
        label="Also triggered by"
        hint="Comma-separated nicknames or words. When any of these (or the name) appears near the passage being written, the AI sees this entry."
        value={entry.keywords.join(', ')}
        onChange={(e) =>
          update(
            {
              keywords: e.target.value
                .split(',')
                .map((k) => k.trim())
                .filter(Boolean)
                .slice(0, 30),
            },
            'kw',
          )
        }
      />
      <Switch
        checked={entry.alwaysInclude}
        onChange={(alwaysInclude) => update({ alwaysInclude })}
        label="Always send to the AI"
        hint="For core rules or the main character."
      />

      {fields.map((f) =>
        f.kind === 'longtext' || f.kind === 'list' ? (
          <TextArea
            key={f.key}
            label={f.label}
            rows={f.kind === 'list' ? 3 : 4}
            placeholder={f.placeholder}
            value={entry.fields[f.key] ?? ''}
            maxLength={20_000}
            onChange={(e) => update({ fields: { ...entry.fields, [f.key]: e.target.value } }, f.key)}
          />
        ) : (
          <TextField
            key={f.key}
            label={f.label}
            type={f.kind === 'number' ? 'number' : 'text'}
            placeholder={f.placeholder}
            value={entry.fields[f.key] ?? ''}
            maxLength={20_000}
            onChange={(e) => update({ fields: { ...entry.fields, [f.key]: e.target.value } }, f.key)}
          />
        ),
      )}

      <div className="ai-output">
        <h4 className="row gap-s">
          <Sparkles size={16} aria-hidden /> Flesh out with AI
        </h4>
        {!aiReady ? (
          <p className="muted small">Set up an AI provider in Settings to use this.</p>
        ) : (
          <>
            <div className="row gap-s">
              <TextField
                className="grow"
                aria-label="Idea"
                placeholder="Optional idea: e.g. secretly a spy, afraid of water"
                value={idea}
                maxLength={500}
                onChange={(e) => setIdea(e.target.value)}
              />
              {run.running ? (
                <Button icon={Square} variant="outlined" onClick={cancel}>
                  Stop
                </Button>
              ) : (
                <Button
                  icon={Sparkles}
                  onClick={() => void start(story, { kind: 'flesh-out', entryId: entry.id, idea })}
                >
                  Generate
                </Button>
              )}
            </div>
            {run.error && <p className="field-error">{run.error}</p>}
            {run.running && <div className="ai-text">{run.text || 'Thinking…'}</div>}
            {!run.running && run.text && !hasProposal && (
              <p className="muted small">
                The model's answer could not be read as fields. Try again or use another model.
              </p>
            )}
            {hasProposal && (
              <div className="stack-s">
                {fields
                  .filter((f) => proposed[f.key])
                  .map((f) => (
                    <div key={f.key} className="proposal">
                      <span className="label">{f.label}</span>
                      <p>{proposed[f.key]}</p>
                    </div>
                  ))}
                <div className="row gap-s wrap">
                  <Button icon={Check} variant="filled" onClick={() => applyProposal(true)}>
                    Fill empty fields
                  </Button>
                  <Button icon={Check} onClick={() => applyProposal(false)}>
                    Replace all
                  </Button>
                  <Button icon={X} variant="text" onClick={clear}>
                    Discard
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Delete codex entry?"
        message={`"${entry.name}" will be removed from the codex. You can undo this with Ctrl+Z.`}
        onConfirm={() => edit((s) => deleteEntry(s, entry.id))}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}

export function CodexPage() {
  const story = useApp((s) => s.story)!;
  const edit = useApp((s) => s.edit);
  const [query, setQuery] = useState('');
  const focusCodexId = useApp((s) => s.focusCodexId);
  const focusCodex = useApp((s) => s.focusCodex);
  const [selected, setSelected] = useState<string | null>(focusCodexId);
  // A search result can ask for an entry; take it once, then clear the request.
  if (focusCodexId && focusCodexId !== selected) setSelected(focusCodexId);
  useEffect(() => {
    if (focusCodexId) focusCodex(null);
  }, [focusCodexId, focusCodex]);
  const [editingTemplate, setEditingTemplate] = useState<CodexTemplate | null>(null);
  const [deletingTemplate, setDeletingTemplate] = useState<CodexTemplate | null>(null);
  const templates = allTemplates(story);
  const entries = useMemo(
    () => Object.values(story.codex.entries).sort((a, b) => a.name.localeCompare(b.name)),
    [story.codex.entries],
  );
  const q = query.trim().toLowerCase();
  const visible = q
    ? entries.filter((e) =>
        [e.name, ...e.keywords, ...Object.values(e.fields)].some((t) => t.toLowerCase().includes(q)),
      )
    : entries;
  const current = selected ? story.codex.entries[selected] : undefined;

  const add = (templateId: string) => {
    const t = templates.find((x) => x.id === templateId);
    const entry = createEntry(templateId, `New ${t?.name.toLowerCase() ?? 'entry'}`);
    edit((s) => upsertEntry(s, entry));
    setSelected(entry.id);
  };

  return (
    <div className="page codex-page">
      <PageHeader
        title="Codex"
        subtitle="Characters, places and rules. Use the built-in types, make your own, or just write free notes. The AI reads entries that are mentioned near the passage it is writing."
        actions={
          <Button
            icon={LayoutTemplate}
            variant="outlined"
            onClick={() => setEditingTemplate(createTemplate(''))}
          >
            New entry type
          </Button>
        }
      />
      <div className="codex-layout">
        <div className="codex-list card">
          <TextField
            aria-label="Search codex"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="row gap-s wrap">
            {templates.map((t) => (
              <Chip key={t.id} icon={Plus} onClick={() => add(t.id)} title={`Add ${t.name}`}>
                {templateIcon(t, 13)} {t.name}
              </Chip>
            ))}
          </div>
          {story.codex.templates.length > 0 && (
            <div className="row gap-s wrap">
              <span className="muted small">Your types:</span>
              {story.codex.templates.map((t) => (
                <span key={t.id} className="row gap-xs">
                  <Chip onClick={() => setEditingTemplate(t)}>{t.name}</Chip>
                  <IconButton
                    icon={Trash2}
                    label={`Delete type ${t.name}`}
                    onClick={() => setDeletingTemplate(t)}
                  />
                </span>
              ))}
            </div>
          )}
          {visible.length === 0 ? (
            <p className="muted small">
              {q ? 'Nothing matches.' : 'No entries yet. Pick a type above to add one.'}
            </p>
          ) : (
            <ul className="entry-list">
              {visible.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    className={e.id === selected ? 'active' : ''}
                    onClick={() => setSelected(e.id)}
                  >
                    {templateIcon(findTemplate(story, e.templateId), 16)}
                    <span className="grow">{e.name}</span>
                    {e.alwaysInclude && <Chip tone="primary">always</Chip>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="codex-editor card">
          {current ? (
            <EntryEditor key={current.id} entry={current} />
          ) : (
            <EmptyState
              icon={Search}
              title="Select or add an entry"
              hint="Tip: give characters nicknames under 'Also triggered by' so the AI recognises them."
            />
          )}
        </div>
      </div>
      {editingTemplate && (
        <TemplateEditor template={editingTemplate} onClose={() => setEditingTemplate(null)} />
      )}
      <ConfirmDialog
        open={deletingTemplate !== null}
        title="Delete entry type?"
        message={`Entries of type "${deletingTemplate?.name}" will become free notes. Their text is kept.`}
        onConfirm={() => deletingTemplate && edit((s) => deleteTemplate(s, deletingTemplate.id))}
        onClose={() => setDeletingTemplate(null)}
      />
    </div>
  );
}
