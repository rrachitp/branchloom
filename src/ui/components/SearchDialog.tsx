/** W5: search & replace across the open story (Ctrl+Shift+F). */
import { BookOpen, FileText, Replace } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { replaceInStory, searchStory, type SearchHit, type SearchOptions } from '../../core/search';
import { useApp } from '../state/store';
import { ConfirmDialog, Dialog } from './Dialog';
import { Button, Switch, TextField } from './kit';

const FIELD_LABEL: Record<SearchHit['field'], string> = {
  title: 'title',
  body: 'text',
  summary: 'recap',
  notes: 'notes',
  choice: 'choice',
  'codex-name': 'name',
  'codex-field': 'field',
};

export function SearchDialog() {
  const open = useApp((s) => s.searchOpen);
  const story = useApp((s) => s.story);
  const setOpen = useApp((s) => s.setSearchOpen);
  const edit = useApp((s) => s.edit);
  const select = useApp((s) => s.select);
  const navigate = useApp((s) => s.navigate);
  const focusCodex = useApp((s) => s.focusCodex);
  const toast = useApp((s) => s.toast);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [opts, setOpts] = useState<SearchOptions>({ caseSensitive: false, wholeWord: false });
  const [confirm, setConfirm] = useState(false);
  const deferredQuery = useDeferredValue(query);
  const hits = useMemo(
    () => (story && open ? searchStory(story, deferredQuery, opts) : []),
    [story, open, deferredQuery, opts],
  );
  const total = hits.reduce((n, h) => n + h.count, 0);
  if (!story) return null;

  const go = (h: SearchHit) => {
    setOpen(false);
    if (h.kind === 'passage') {
      select(h.id);
      navigate('map');
    } else {
      focusCodex(h.id);
      navigate('codex');
    }
  };

  return (
    <>
      <Dialog open={open} wide title="Search the story" onClose={() => setOpen(false)}>
        <div className="stack">
          <TextField
            label="Find"
            value={query}
            data-autofocus
            placeholder="Word or phrase"
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="row gap-m wrap">
            <Switch
              checked={Boolean(opts.caseSensitive)}
              onChange={(caseSensitive) => setOpts({ ...opts, caseSensitive })}
              label="Match case"
            />
            <Switch
              checked={Boolean(opts.wholeWord)}
              onChange={(wholeWord) => setOpts({ ...opts, wholeWord })}
              label="Whole words"
            />
          </div>
          <div className="row gap-s align-end">
            <TextField
              className="grow"
              label="Replace with"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
            />
            <Button icon={Replace} disabled={total === 0} onClick={() => setConfirm(true)}>
              Replace all ({total})
            </Button>
          </div>
          <p className="muted small" aria-live="polite">
            {query
              ? `${total} match${total === 1 ? '' : 'es'} in ${hits.length} place${hits.length === 1 ? '' : 's'}.`
              : 'Searches passage titles, text, recaps, notes, choices and the codex.'}
          </p>
          <ul className="search-results">
            {hits.map((h, i) => (
              <li key={`${h.kind}:${h.id}:${h.field}:${h.sub ?? ''}:${i}`}>
                <button type="button" onClick={() => go(h)}>
                  {h.kind === 'passage' ? (
                    <FileText size={15} aria-hidden />
                  ) : (
                    <BookOpen size={15} aria-hidden />
                  )}
                  <span className="grow">
                    <strong>{h.label}</strong>{' '}
                    <span className="muted small">
                      · {FIELD_LABEL[h.field]}
                      {h.count > 1 ? ` · ${h.count}×` : ''}
                    </span>
                    <span className="block small muted">{h.snippet}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirm}
        title="Replace all?"
        danger={false}
        confirmLabel={`Replace ${total}`}
        message={`Replace ${total} match${total === 1 ? '' : 'es'} of "${query}" with "${replacement}"? Conditions and effects are not changed. Ctrl+Z undoes it.`}
        onConfirm={() => {
          let n = 0;
          edit((s) => {
            const r = replaceInStory(s, query, replacement, opts);
            n = r.count;
            return r.story;
          });
          toast(`Replaced ${n} match${n === 1 ? '' : 'es'}.`, 'success');
        }}
        onClose={() => setConfirm(false)}
      />
    </>
  );
}
