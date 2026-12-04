import type { Story, VariableDef } from '../../src/core/model';
import { addChildPassage, addChoice, createStory, setVariables, updatePassage } from '../../src/core/ops';

/**
 * A small branching story used across tests:
 *
 *   Beginning ──"Go left"──▶ Left (ending)
 *       │
 *       └──"Go right" (gold -= 5)──▶ Right ──"Pay toll" [gold >= 5]──▶ Bridge (ending)
 *                                       └──"Turn back"──▶ Beginning (loop)
 */
export function sampleStory(): { story: Story; ids: Record<'start' | 'left' | 'right' | 'bridge', string> } {
  let story = createStory({ title: 'Test Tale', author: 'Tester' });
  const start = story.startPassageId!;
  const vars: VariableDef[] = [
    { name: 'gold', type: 'number', initial: 10, description: '' },
    { name: 'hasKey', type: 'boolean', initial: false, description: '' },
  ];
  story = setVariables(story, vars);
  story = updatePassage(story, start, { body: 'You stand at a fork. You carry {{gold}} gold.' });
  const left = addChildPassage(story, start, 'Go left', { body: 'A quiet meadow. **Peace**.', ending: true });
  story = left.story;
  const right = addChildPassage(story, start, 'Go right', { body: 'A toll bridge.' });
  story = right.story;
  story = {
    ...story,
    passages: {
      ...story.passages,
      [start]: {
        ...story.passages[start]!,
        choices: story.passages[start]!.choices.map((c) =>
          c.id === right.choice.id ? { ...c, effects: 'gold -= 5' } : c,
        ),
      },
    },
  };
  const bridge = addChildPassage(story, right.passage.id, 'Pay toll', { body: 'You cross.', ending: true });
  story = bridge.story;
  const rp = story.passages[right.passage.id]!;
  story = updatePassage(story, rp.id, {
    choices: rp.choices.map((c) => (c.id === bridge.choice.id ? { ...c, condition: 'gold >= 5' } : c)),
  });
  [story] = addChoice(story, right.passage.id, { label: 'Turn back', target: start });
  return { story, ids: { start, left: left.passage.id, right: right.passage.id, bridge: bridge.passage.id } };
}
