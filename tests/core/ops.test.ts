import { describe, expect, it } from 'vitest';
import { createEntry, createTemplate } from '../../src/core/codex';
import { analyze } from '../../src/core/graph';
import { storySchema } from '../../src/core/model';
import {
  addChildPassage,
  addChoice,
  addPassage,
  createStory,
  createTargetForChoice,
  deleteChoice,
  deleteEntry,
  deletePassage,
  deleteTemplate,
  duplicateStory,
  moveChoice,
  movePassages,
  renameVariable,
  setStart,
  setVariables,
  uniqueTitle,
  updateChoice,
  updateMeta,
  updatePassage,
  updateSetup,
  upsertEntry,
  upsertTemplate,
} from '../../src/core/ops';
import { sampleStory } from '../helpers/story';

describe('createStory', () => {
  it('creates a valid story with one start passage', () => {
    const s = createStory({ title: '  My Tale ' });
    expect(storySchema.safeParse(s).success).toBe(true);
    expect(s.title).toBe('My Tale');
    expect(Object.keys(s.passages)).toEqual([s.startPassageId]);
  });
  it('falls back to a default title', () => {
    expect(createStory({ title: '   ' }).title).toBe('Untitled story');
  });
});

describe('immutability', () => {
  it('never mutates the input story', () => {
    const { story, ids } = sampleStory();
    const frozen = structuredClone(story);
    updatePassage(story, ids.start, { body: 'changed' });
    deletePassage(story, ids.right);
    addChildPassage(story, ids.left, 'x');
    updateMeta(story, { title: 'New' });
    expect(story).toEqual(frozen);
  });
  it('sample story passes schema validation', () => {
    expect(storySchema.safeParse(sampleStory().story).success).toBe(true);
  });
});

describe('passages', () => {
  it('gives new passages unique titles', () => {
    let s = createStory({ title: 't' });
    [s] = addPassage(s, { title: 'Cave' });
    const [, p2] = addPassage(s, { title: 'cave' });
    expect(p2.title).toBe('cave 2');
    expect(uniqueTitle(s, 'Forest')).toBe('Forest');
  });

  it('sets the first added passage as start when there is none', () => {
    let s = createStory({ title: 't' });
    s = deletePassage(s, s.startPassageId!);
    expect(s.startPassageId).toBeNull();
    const [s2, p] = addPassage(s);
    expect(s2.startPassageId).toBe(p.id);
  });

  it('deleting a passage unlinks choices that pointed to it', () => {
    const { story, ids } = sampleStory();
    const s = deletePassage(story, ids.right);
    expect(s.passages[ids.right]).toBeUndefined();
    const goRight = s.passages[ids.start]!.choices.find((c) => c.label === 'Go right')!;
    expect(goRight.target).toBeNull();
  });

  it('deleting the start passage picks another start', () => {
    const { story, ids } = sampleStory();
    const s = deletePassage(story, ids.start);
    expect(s.startPassageId).not.toBe(ids.start);
    expect(s.passages[s.startPassageId!]).toBeDefined();
  });

  it('throws for unknown passages', () => {
    const { story } = sampleStory();
    expect(() => updatePassage(story, 'nope', { body: '' })).toThrow(/does not exist/);
    expect(() => deletePassage(story, 'nope')).toThrow();
    expect(() => setStart(story, 'nope')).toThrow();
  });

  it('setStart changes the start passage', () => {
    const { story, ids } = sampleStory();
    expect(setStart(story, ids.left).startPassageId).toBe(ids.left);
  });

  it('movePassages rounds coordinates, ignores bad input and returns the same object when nothing moved', () => {
    const { story, ids } = sampleStory();
    const moved = movePassages(story, { [ids.left]: { x: 10.4, y: 20.6 }, nope: { x: 1, y: 1 } });
    expect(moved.passages[ids.left]!.position).toEqual({ x: 10, y: 21 });
    expect(movePassages(story, { [ids.left]: { x: NaN, y: 0 } })).toBe(story);
    const same = story.passages[ids.left]!.position;
    expect(movePassages(story, { [ids.left]: same })).toBe(story);
  });

  it('addChildPassage positions the child right of its parent and stacks siblings', () => {
    const { story, ids } = sampleStory();
    const parent = story.passages[ids.start]!;
    const { story: s, passage } = addChildPassage(story, ids.start, 'Go up');
    expect(passage.position.x).toBe(parent.position.x + 320);
    expect(passage.position.y).toBe(parent.position.y + parent.choices.length * 170);
    expect(s.passages[ids.start]!.choices.at(-1)!.target).toBe(passage.id);
  });

  it('adding a choice clears the ending flag', () => {
    const { story, ids } = sampleStory();
    const [s] = addChoice(story, ids.left, { label: 'Wake up', target: ids.start });
    expect(s.passages[ids.left]!.ending).toBe(false);
  });
});

describe('choices', () => {
  it('update, reorder and delete', () => {
    const { story, ids } = sampleStory();
    const [c1, c2] = story.passages[ids.start]!.choices;
    let s = updateChoice(story, ids.start, c1!.id, { label: 'Walk left' });
    expect(s.passages[ids.start]!.choices[0]!.label).toBe('Walk left');
    s = moveChoice(s, ids.start, 0, 1);
    expect(s.passages[ids.start]!.choices.map((c) => c.id)).toEqual([c2!.id, c1!.id]);
    expect(moveChoice(s, ids.start, 0, 5)).toBe(s);
    s = deleteChoice(s, ids.start, c1!.id);
    expect(s.passages[ids.start]!.choices).toHaveLength(1);
  });

  it('rejects targets that do not exist', () => {
    const { story, ids } = sampleStory();
    expect(() => addChoice(story, ids.start, { target: 'ghost' })).toThrow();
    const cid = story.passages[ids.start]!.choices[0]!.id;
    expect(() => updateChoice(story, ids.start, cid, { target: 'ghost' })).toThrow();
    expect(() => updateChoice(story, ids.start, 'ghost', { label: 'x' })).toThrow();
  });

  it('createTargetForChoice makes a passage named after the choice and links it', () => {
    let { story } = sampleStory();
    const start = story.startPassageId!;
    let choice;
    [story, choice] = addChoice(story, start, { label: 'Climb the tree' });
    const { story: s, passage } = createTargetForChoice(story, start, choice.id);
    expect(passage.title).toBe('Climb the tree');
    expect(s.passages[start]!.choices.find((c) => c.id === choice.id)!.target).toBe(passage.id);
    expect(() => createTargetForChoice(story, start, 'ghost')).toThrow();
  });
});

describe('variables', () => {
  it('rejects duplicates and wrong initial types', () => {
    const s = createStory({ title: 't' });
    expect(() =>
      setVariables(s, [
        { name: 'a', type: 'number', initial: 1, description: '' },
        { name: 'a', type: 'number', initial: 2, description: '' },
      ]),
    ).toThrow(/twice/);
    expect(() => setVariables(s, [{ name: 'a', type: 'number', initial: 'x', description: '' }])).toThrow(
      /must be a number/,
    );
    expect(() => setVariables(s, [{ name: 'a', type: 'boolean', initial: 1, description: '' }])).toThrow();
    expect(
      setVariables(s, [{ name: 'a', type: 'string', initial: 'x', description: '' }]).variables,
    ).toHaveLength(1);
  });
});

describe('meta and setup', () => {
  it('updates fields and bumps updatedAt', async () => {
    const s = createStory({ title: 't' });
    await new Promise((r) => setTimeout(r, 2));
    const s2 = updateSetup(updateMeta(s, { rating: 'teen' }), { genre: 'Mystery' });
    expect(s2.rating).toBe('teen');
    expect(s2.setup.genre).toBe('Mystery');
    expect(s2.setup.pov).toBe('second');
    expect(s2.updatedAt > s.updatedAt).toBe(true);
  });
});

describe('codex', () => {
  it('adds and deletes entries', () => {
    const e = createEntry('character', 'Mira');
    let s = upsertEntry(createStory({ title: 't' }), e);
    expect(s.codex.entries[e.id]!.name).toBe('Mira');
    s = deleteEntry(s, e.id);
    expect(s.codex.entries[e.id]).toBeUndefined();
  });

  it('rejects editing built-ins and duplicate field keys', () => {
    const s = createStory({ title: 't' });
    const t = createTemplate('Spell');
    expect(() => upsertTemplate(s, { ...t, builtIn: true })).toThrow(/Built-in/);
    expect(() => upsertTemplate(s, { ...t, fields: [t.fields[0]!, t.fields[0]!] })).toThrow(/twice/);
  });

  it('deleting a template keeps entry data as a free note', () => {
    const t = {
      ...createTemplate('Spell'),
      fields: [
        { key: 'cost', label: 'Cost', kind: 'text' as const, placeholder: '' },
        { key: 'effect', label: 'Effect', kind: 'longtext' as const, placeholder: '' },
      ],
    };
    let s = upsertTemplate(createStory({ title: 't' }), t);
    s = upsertTemplate(s, { ...t, name: 'Spells' });
    expect(s.codex.templates).toHaveLength(1);
    const e = { ...createEntry(t.id, 'Fireball'), fields: { cost: '3 mana', effect: 'Burns' } };
    const other = createEntry('character', 'Bo');
    s = upsertEntry(upsertEntry(s, e), other);
    s = deleteTemplate(s, t.id);
    expect(s.codex.templates).toHaveLength(0);
    expect(s.codex.entries[e.id]).toMatchObject({
      templateId: 'note',
      fields: { content: 'Cost: 3 mana\nEffect: Burns' },
    });
    expect(s.codex.entries[other.id]).toEqual(other);
    expect(deleteTemplate(s, 'ghost')).toBe(s);
  });
});

describe('duplicateStory', () => {
  it('creates an independent copy with a new id', () => {
    const { story, ids } = sampleStory();
    const copy = duplicateStory(story);
    expect(copy.id).not.toBe(story.id);
    expect(copy.title).toBe('Test Tale (copy)');
    copy.passages[ids.start]!.body = 'mutated';
    expect(story.passages[ids.start]!.body).not.toBe('mutated');
  });
});

describe('renameVariable (H2)', () => {
  it('renames declaration, conditions, effects and text placeholders', () => {
    const { story, ids } = sampleStory();
    const s = renameVariable(story, 'gold', 'coins');
    expect(s.variables.map((v) => v.name)).toEqual(['coins', 'hasKey']);
    expect(s.passages[ids.start]!.body).toBe('You stand at a fork. You carry {{coins}} gold.');
    expect(s.passages[ids.start]!.choices[1]!.effects).toBe('coins -= 5');
    expect(s.passages[ids.right]!.choices[0]!.condition).toBe('coins >= 5');
  });

  it('keeps formatting, strings and longer names intact', () => {
    let { story, ids } = sampleStory();
    const cid = story.passages[ids.right]!.choices[0]!.id;
    story = updateChoice(story, ids.right, cid, { condition: '(gold>=5)  &&  goldfish == "gold" ' });
    story = updatePassage(story, ids.left, { body: '{{ gold }} {{goldfish}} gold' });
    const s = renameVariable(story, 'gold', 'coins');
    expect(s.passages[ids.right]!.choices[0]!.condition).toBe('(coins>=5)  &&  goldfish == "gold" ');
    expect(s.passages[ids.left]!.body).toBe('{{ coins }} {{goldfish}} gold');
  });

  it('handles half-typed (invalid) expressions without touching strings', () => {
    const { story, ids } = sampleStory();
    const cid = story.passages[ids.right]!.choices[0]!.id;
    const s = renameVariable(
      updateChoice(story, ids.right, cid, { condition: 'gold >= "gold' }),
      'gold',
      'coins',
    );
    expect(s.passages[ids.right]!.choices[0]!.condition).toBe('coins >= "gold');
  });

  it('rejects bad or duplicate names and is a no-op for the same name', () => {
    const { story } = sampleStory();
    expect(() => renameVariable(story, 'gold', 'hasKey')).toThrow(/already exists/);
    expect(() => renameVariable(story, 'gold', '9lives')).toThrow(/not a valid/);
    expect(() => renameVariable(story, 'mana', 'm')).toThrow(/does not exist/);
    expect(renameVariable(story, 'gold', 'gold')).toBe(story);
  });

  it('a renamed story still plays the same', () => {
    const { story } = sampleStory();
    const renamed = renameVariable(story, 'gold', 'coins');
    expect(analyze(renamed).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});
