import { createEntry } from '../../src/core/codex';
import { newId } from '../../src/core/ids';
import type { Choice, Passage, Story } from '../../src/core/model';
import { createPassage, createStory, setVariables, upsertEntry } from '../../src/core/ops';

/**
 * Builds a large branching story quickly (direct construction, not 2,000
 * immutable ops): a tree with 2-3 choices per passage, some loops back,
 * conditions/effects on every 5th choice, and a codex.
 */
export function largeStory(passageCount = 2000, codexCount = 200): Story {
  let story = createStory({ title: 'Large' });
  story = setVariables(story, [
    { name: 'gold', type: 'number', initial: 10, description: '' },
    { name: 'brave', type: 'boolean', initial: false, description: '' },
  ]);
  const ids: string[] = [story.startPassageId!];
  const passages: Record<string, Passage> = {};
  for (let i = 1; i < passageCount; i++) ids.push(newId('p_'));
  ids.forEach((id, i) => {
    const words = `Passage ${i} near the Harbor where Captain${i % codexCount} waits. `.repeat(8);
    passages[id] = createPassage({
      id,
      title: `P${i}`,
      body: words,
      position: { x: (i % 50) * 300, y: Math.floor(i / 50) * 180 },
    });
  });
  ids.forEach((id, i) => {
    const kids = [2 * i + 1, 2 * i + 2].filter((k) => k < passageCount);
    const choices: Choice[] = kids.map((k, j) => ({
      id: newId('ch_'),
      label: `Go ${j}`,
      target: ids[k]!,
      condition: (i + j) % 5 === 0 ? 'gold >= 1 || brave' : '',
      effects: (i + j) % 5 === 0 ? 'gold -= 1' : '',
    }));
    if (i > 10 && i % 7 === 0)
      choices.push({
        id: newId('ch_'),
        label: 'Back',
        target: ids[Math.floor(i / 3)]!,
        condition: '',
        effects: '',
      });
    passages[id] = { ...passages[id]!, choices, ending: choices.length === 0 };
  });
  story = { ...story, passages };
  for (let c = 0; c < codexCount; c++) {
    story = upsertEntry(story, {
      ...createEntry('character', `Captain${c}`),
      fields: { personality: 'Brave and loud. '.repeat(5) },
    });
  }
  return story;
}
