import { BookPlus, Copy, FileDown, FileUp, Library, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import exampleStory from '../../../examples/the-lighthouse-keeper.branchloom.json?raw';
import { FILE_EXTENSION, parseStory, serializeStory, slugify, StoryFormatError } from '../../core/io/json';
import { importTwee } from '../../core/io/twee';
import type { Rating } from '../../core/model';
import { newId } from '../../core/ids';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { Button, Card, Chip, EmptyState, IconButton, TextField } from '../components/kit';
import { RatingPicker } from '../components/RatingPicker';
import { RATING_LABEL } from '../labels';
import { PageHeader } from '../components/Shell';
import { useApp } from '../state/store';

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function LibraryPage() {
  const library = useApp((s) => s.library);
  const openStory = useApp((s) => s.openStory);
  const newStory = useApp((s) => s.newStory);
  const importStory = useApp((s) => s.importStory);
  const duplicate = useApp((s) => s.duplicate);
  const deleteStory = useApp((s) => s.deleteStory);
  const platform = useApp((s) => s.platform);
  const toast = useApp((s) => s.toast);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [rating, setRating] = useState<Rating>('general');
  const [toDelete, setToDelete] = useState<{ id: string; title: string } | null>(null);

  const create = async () => {
    await newStory({ title: title.trim() || 'Untitled story', rating });
    setCreating(false);
    setTitle('');
    setRating('general');
  };

  const importFile = async () => {
    if (!platform) return;
    try {
      const file = await platform.openFile([
        { name: 'Stories', extensions: ['json', 'twee', 'tw'] },
        { name: 'All files', extensions: ['*'] },
      ]);
      if (!file) return;
      const isTwee = /\.(twee|tw)$/i.test(file.name) || file.contents.trimStart().startsWith('::');
      const story = isTwee ? importTwee(file.contents) : parseStory(file.contents);
      // Imported files get a fresh id so they never overwrite an existing story.
      await importStory({ ...story, id: newId('s_') });
      toast(`Imported "${story.title}".`, 'success');
    } catch (e) {
      const details =
        e instanceof StoryFormatError && e.details.length ? ` (${e.details.slice(0, 2).join('; ')})` : '';
      toast(`Import failed: ${e instanceof Error ? e.message : String(e)}${details}`, 'error');
    }
  };

  const openExample = async () => {
    const story = parseStory(exampleStory);
    await importStory({ ...story, id: newId('s_') });
  };

  const exportJson = async (id: string) => {
    if (!platform) return;
    try {
      const { story } = await platform.repo.load(id);
      const name = await platform.saveFile(
        `${slugify(story.title)}${FILE_EXTENSION}`,
        serializeStory(story),
        [{ name: 'Branchloom story', extensions: ['json'] }],
      );
      if (name) toast(`Saved ${name}.`, 'success');
    } catch (e) {
      toast(`Export failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader
        title="Your stories"
        subtitle="Branching stories live on this computer. Nothing is uploaded unless you use a cloud AI provider."
        actions={
          <>
            <Button icon={FileUp} variant="outlined" onClick={importFile}>
              Import
            </Button>
            <Button icon={BookPlus} variant="filled" onClick={() => setCreating(true)}>
              New story
            </Button>
          </>
        }
      />

      {library.length === 0 ? (
        <EmptyState
          icon={Library}
          title="No stories yet"
          hint="Start a new branching story, import one from Twine, or open the example to see how everything fits together."
        >
          <Button icon={BookPlus} variant="filled" onClick={() => setCreating(true)}>
            New story
          </Button>
          <Button icon={Sparkles} onClick={openExample}>
            Open example story
          </Button>
        </EmptyState>
      ) : (
        <div className="story-grid">
          {library.map((s) => (
            <Card key={s.id} className="story-card">
              <button type="button" className="story-card-main" onClick={() => void openStory(s.id)}>
                <h3>{s.title}</h3>
                <div className="row gap-s wrap">
                  <Chip tone={s.rating === 'mature' ? 'error' : s.rating === 'teen' ? 'warning' : 'neutral'}>
                    {RATING_LABEL[s.rating]}
                  </Chip>
                  <Chip>{s.passageCount} passages</Chip>
                  <Chip>{s.wordCount.toLocaleString()} words</Chip>
                </div>
                <p className="muted small">Edited {timeAgo(s.updatedAt)}</p>
              </button>
              <div className="story-card-actions">
                <IconButton icon={Copy} label="Duplicate" onClick={() => void duplicate(s.id)} />
                <IconButton icon={FileDown} label="Export as file" onClick={() => void exportJson(s.id)} />
                <IconButton
                  icon={Trash2}
                  label="Delete"
                  onClick={() => setToDelete({ id: s.id, title: s.title })}
                />
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={creating}
        title="New story"
        onClose={() => setCreating(false)}
        footer={
          <>
            <Button variant="text" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button variant="filled" onClick={() => void create()}>
              Create
            </Button>
          </>
        }
      >
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <TextField
            label="Title"
            value={title}
            maxLength={200}
            data-autofocus
            placeholder="The Lighthouse Keeper"
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="field">
            <span className="label">Audience rating</span>
            <RatingPicker value={rating} onChange={setRating} />
            <span className="field-hint">
              Tells the AI what content is appropriate. You can change it later.
            </span>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete story?"
        message={`"${toDelete?.title}" and its save slots will be deleted from this computer. Export it first if you want a copy.`}
        onConfirm={() => toDelete && void deleteStory(toDelete.id)}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}
