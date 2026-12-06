/**
 * W6 story templates: starting points for a new story. Each one sets up the
 * AI setup, variables, codex (including a custom entry type where useful) and
 * a skeleton map whose passages say what to write there. All original content.
 */
import { createEntry } from './codex';
import { layoutStory } from './layout';
import type { CodexTemplate, Rating, Story, StorySetup, VariableDef } from './model';
import {
  addChoice,
  addPassage,
  createStory,
  movePassages,
  setStart,
  setVariables,
  updatePassage,
  updateSetup,
  upsertEntry,
  upsertTemplate,
} from './ops';

interface Skeleton {
  key: string;
  title: string;
  body: string;
  ending?: boolean;
  choices?: { label: string; to: string; condition?: string; effects?: string }[];
}

interface EntrySpec {
  templateId: string;
  name: string;
  keywords?: string[];
  alwaysInclude?: boolean;
  fields: Record<string, string>;
}

export interface StoryTemplate {
  id: string;
  name: string;
  description: string;
  /** lucide icon name, cosmetic */
  icon: string;
  setup?: Partial<StorySetup>;
  variables?: VariableDef[];
  codexTemplates?: CodexTemplate[];
  entries?: EntrySpec[];
  passages?: Skeleton[];
}

const v = (
  name: string,
  type: VariableDef['type'],
  initial: VariableDef['initial'],
  description: string,
): VariableDef => ({
  name,
  type,
  initial,
  description,
});

export const STORY_TEMPLATES: readonly StoryTemplate[] = [
  {
    id: 'blank',
    name: 'Blank',
    description: 'One empty passage. Build everything yourself.',
    icon: 'file',
  },
  {
    id: 'mystery',
    name: 'Mystery',
    description:
      'Find clues, question suspects, then make an accusation. Tracks how many clues the reader has found.',
    icon: 'search',
    setup: {
      genre: 'Mystery',
      premise: 'Someone has been wronged and the reader must work out who did it before the trail goes cold.',
      style: 'Short, observant paragraphs. Plant fair clues. Every suspect has a believable motive.',
    },
    variables: [v('clues', 'number', 0, 'Clues found so far')],
    codexTemplates: [
      {
        id: 't_clue',
        name: 'Clue',
        icon: 'search',
        builtIn: false,
        fields: [
          { key: 'found', label: 'Where it is found', kind: 'text', placeholder: '' },
          { key: 'points_to', label: 'Points to', kind: 'text', placeholder: '' },
          { key: 'truth', label: 'What it really means', kind: 'longtext', placeholder: '' },
        ],
      },
    ],
    entries: [
      {
        templateId: 'character',
        name: 'The detective',
        keywords: ['detective'],
        fields: { role: 'The reader', personality: 'Patient, notices small things' },
      },
      {
        templateId: 'character',
        name: 'Suspect one',
        fields: { role: 'Suspect', goals: 'Fill in a motive' },
      },
      {
        templateId: 'character',
        name: 'Suspect two',
        fields: { role: 'Suspect', goals: 'Fill in a motive' },
      },
      {
        templateId: 'location',
        name: 'The scene',
        keywords: ['scene'],
        fields: { description: 'Where it happened' },
      },
      { templateId: 't_clue', name: 'First clue', fields: { found: 'The scene', points_to: 'Suspect one' } },
    ],
    passages: [
      {
        key: 'start',
        title: 'The discovery',
        body: 'Write the opening: what happened, who found it, and why the reader is the one who must solve it.',
        choices: [
          { label: 'Examine the scene', to: 'scene' },
          { label: 'Question the suspects', to: 'question' },
        ],
      },
      {
        key: 'scene',
        title: 'Examining the scene',
        body: 'Describe the scene in detail and hide the first clue in plain sight.',
        choices: [
          { label: 'Take the clue and question the suspects', to: 'question', effects: 'clues += 1' },
        ],
      },
      {
        key: 'question',
        title: 'Questioning',
        body: 'Each suspect tells their side. Let one detail contradict the evidence.',
        choices: [{ label: 'Make an accusation', to: 'accuse', effects: 'clues += 1' }],
      },
      {
        key: 'accuse',
        title: 'The accusation',
        body: 'Gather everyone. The reader names the culprit.',
        choices: [
          { label: 'Accuse suspect one', to: 'solved', condition: 'clues >= 2' },
          { label: 'Accuse suspect two', to: 'wrong' },
        ],
      },
      {
        key: 'solved',
        title: 'Case closed',
        body: 'The truth comes out. Explain how the clues fit together.',
        ending: true,
      },
      {
        key: 'wrong',
        title: 'The wrong person',
        body: 'The real culprit slips away. Show what the reader missed.',
        ending: true,
      },
    ],
  },
  {
    id: 'quest',
    name: 'Fantasy quest',
    description:
      'Leave home, gain allies or gear, and face a final challenge. Tracks courage and a key item.',
    icon: 'sword',
    setup: {
      genre: 'Fantasy adventure',
      premise: 'A quiet life is interrupted by a call to adventure that only the reader can answer.',
      style: 'Vivid landscapes, warm humour, clear stakes at every choice.',
    },
    variables: [
      v('courage', 'number', 1, 'Grows with brave choices'),
      v('hasRelic', 'boolean', false, 'Carries the mentor’s relic'),
    ],
    entries: [
      {
        templateId: 'character',
        name: 'The hero',
        keywords: ['hero'],
        alwaysInclude: true,
        fields: { role: 'The reader', personality: 'Fill in' },
      },
      {
        templateId: 'character',
        name: 'The mentor',
        keywords: ['mentor'],
        fields: { role: 'Gives advice and a gift' },
      },
      {
        templateId: 'location',
        name: 'Home village',
        keywords: ['village'],
        fields: { description: 'Where the story begins' },
      },
      {
        templateId: 'lore',
        name: 'How magic works',
        alwaysInclude: true,
        fields: { content: 'Write one or two rules the story will never break.' },
      },
    ],
    passages: [
      {
        key: 'start',
        title: 'An ordinary morning',
        body: 'Show the reader’s everyday life, then the moment it is interrupted.',
        choices: [
          { label: 'Visit the mentor first', to: 'mentor' },
          { label: 'Set out at once', to: 'road', effects: 'courage += 1' },
        ],
      },
      {
        key: 'mentor',
        title: 'The mentor’s gift',
        body: 'The mentor explains the danger and offers a relic.',
        choices: [{ label: 'Take the relic and go', to: 'road', effects: 'hasRelic = true' }],
      },
      {
        key: 'road',
        title: 'The fork in the road',
        body: 'Two paths lead to the goal. Hint at what waits on each.',
        choices: [
          { label: 'Through the forest', to: 'forest' },
          { label: 'Over the mountain', to: 'mountain', effects: 'courage += 1' },
        ],
      },
      {
        key: 'forest',
        title: 'The forest',
        body: 'A test of wits. Someone or something needs help.',
        choices: [{ label: 'Press on to the final challenge', to: 'final' }],
      },
      {
        key: 'mountain',
        title: 'The mountain pass',
        body: 'A test of nerve on the heights.',
        choices: [{ label: 'Press on to the final challenge', to: 'final' }],
      },
      {
        key: 'final',
        title: 'The final challenge',
        body: 'Everything the reader gathered matters now.',
        choices: [
          { label: 'Use the relic', to: 'victory', condition: 'hasRelic' },
          { label: 'Stand firm', to: 'victory', condition: 'courage >= 3' },
          { label: 'Retreat to fight another day', to: 'retreat' },
        ],
      },
      {
        key: 'victory',
        title: 'Victory',
        body: 'Show how the world changes because of the reader.',
        ending: true,
      },
      {
        key: 'retreat',
        title: 'Another day',
        body: 'Not every quest ends in one go. Leave a door open.',
        ending: true,
      },
    ],
  },
  {
    id: 'romance',
    name: 'Romance',
    description: 'Meet someone, build a connection, survive a misunderstanding. Tracks closeness.',
    icon: 'heart',
    setup: {
      genre: 'Romantic comedy',
      premise: 'Two people keep crossing paths and slowly realise it might not be an accident.',
      style: 'Warm, witty dialogue. Small gestures matter more than big speeches.',
    },
    variables: [v('closeness', 'number', 0, 'How close the two have become')],
    entries: [
      {
        templateId: 'character',
        name: 'You',
        alwaysInclude: true,
        fields: { role: 'The reader', personality: 'Fill in' },
      },
      {
        templateId: 'character',
        name: 'The other lead',
        keywords: ['they'],
        fields: { personality: 'Fill in', voice: 'Fill in' },
      },
      {
        templateId: 'location',
        name: 'The café',
        keywords: ['café', 'cafe'],
        fields: { description: 'Where they keep meeting', atmosphere: 'Cosy, busy mornings' },
      },
    ],
    passages: [
      {
        key: 'start',
        title: 'The first meeting',
        body: 'Write a memorable, slightly awkward first meeting.',
        choices: [
          { label: 'Make a joke', to: 'coffee', effects: 'closeness += 1' },
          { label: 'Keep it polite', to: 'coffee' },
        ],
      },
      {
        key: 'coffee',
        title: 'Coffee, again',
        body: 'They meet again. Show what they have in common.',
        choices: [
          { label: 'Suggest a walk', to: 'misunderstanding', effects: 'closeness += 1' },
          { label: 'Say goodbye', to: 'misunderstanding' },
        ],
      },
      {
        key: 'misunderstanding',
        title: 'The misunderstanding',
        body: 'Something is misread. Feelings are hurt.',
        choices: [
          { label: 'Talk it through honestly', to: 'together', condition: 'closeness >= 2' },
          { label: 'Let it go', to: 'friends' },
        ],
      },
      {
        key: 'together',
        title: 'Together',
        body: 'An honest conversation changes everything.',
        ending: true,
      },
      {
        key: 'friends',
        title: 'Good friends',
        body: 'Not every story ends in romance. Make this one feel right anyway.',
        ending: true,
      },
    ],
  },
  {
    id: 'dungeon',
    name: 'Dungeon crawl',
    description:
      'Explore rooms, collect gold, manage health and find the key. Uses several variables and a Monster entry type.',
    icon: 'castle',
    setup: {
      genre: 'Dungeon adventure',
      premise: 'Below an old keep lies a dungeon full of traps, monsters and treasure.',
      style: 'Punchy, game-like descriptions. Always tell the reader what they can see and hear.',
    },
    variables: [
      v('hp', 'number', 10, 'Health'),
      v('gold', 'number', 0, 'Gold carried'),
      v('hasKey', 'boolean', false, 'Holds the iron key'),
    ],
    codexTemplates: [
      {
        id: 't_monster',
        name: 'Monster',
        icon: 'skull',
        builtIn: false,
        fields: [
          { key: 'danger', label: 'Danger', kind: 'text', placeholder: 'Low / medium / high' },
          { key: 'behaviour', label: 'Behaviour', kind: 'longtext', placeholder: '' },
          { key: 'weakness', label: 'Weakness', kind: 'text', placeholder: '' },
        ],
      },
    ],
    entries: [
      {
        templateId: 'location',
        name: 'The keep',
        keywords: ['dungeon', 'keep'],
        fields: { description: 'Damp stone halls lit by old torches' },
      },
      {
        templateId: 't_monster',
        name: 'Cave goblin',
        keywords: ['goblin'],
        fields: { danger: 'Low', weakness: 'Shiny things' },
      },
      {
        templateId: 'lore',
        name: 'Dungeon rules',
        alwaysInclude: true,
        fields: { content: 'Mention health ({{hp}}) and gold ({{gold}}) when they change.' },
      },
    ],
    passages: [
      {
        key: 'start',
        title: 'The entrance',
        body: 'Stairs lead down into the dark. You have {{hp}} health.',
        choices: [
          { label: 'Take the left corridor', to: 'left' },
          { label: 'Take the right corridor', to: 'right' },
        ],
      },
      {
        key: 'left',
        title: 'The treasure room',
        body: 'Coins glitter, and something watches from the shadows.',
        choices: [
          { label: 'Grab the gold', to: 'door', effects: 'gold += 5; hp -= 3' },
          { label: 'Leave it and move on', to: 'door' },
        ],
      },
      {
        key: 'right',
        title: 'The goblin’s den',
        body: 'A goblin guards a rusty key.',
        choices: [
          { label: 'Trade a coin for the key', to: 'door', effects: 'hasKey = true' },
          { label: 'Fight the goblin', to: 'door', effects: 'hp -= 4; hasKey = true' },
        ],
      },
      {
        key: 'door',
        title: 'The iron door',
        body: 'A heavy door blocks the way. You have {{gold}} gold.',
        choices: [
          { label: 'Unlock it', to: 'treasure', condition: 'hasKey' },
          { label: 'Climb back out', to: 'escape' },
        ],
      },
      {
        key: 'treasure',
        title: 'The vault',
        body: 'Describe the final treasure and a last surprise.',
        ending: true,
      },
      {
        key: 'escape',
        title: 'Back to daylight',
        body: 'You leave with your life and {{gold}} gold.',
        ending: true,
      },
    ],
  },
];

export function findStoryTemplate(id: string): StoryTemplate | undefined {
  return STORY_TEMPLATES.find((t) => t.id === id);
}

/** Builds a fresh story from a template. Ids are new each time. */
export function storyFromTemplate(
  templateId: string,
  opts: { title: string; rating?: Rating; author?: string },
): Story {
  const t = findStoryTemplate(templateId) ?? STORY_TEMPLATES[0]!;
  let story = createStory(opts);
  if (t.setup) story = updateSetup(story, t.setup);
  if (t.variables) story = setVariables(story, t.variables);
  for (const ct of t.codexTemplates ?? []) story = upsertTemplate(story, ct);
  for (const e of t.entries ?? []) {
    story = upsertEntry(story, {
      ...createEntry(e.templateId, e.name),
      keywords: e.keywords ?? [],
      alwaysInclude: e.alwaysInclude ?? false,
      fields: e.fields,
    });
  }
  if (!t.passages?.length) return story;

  // Replace the default empty passage with the skeleton.
  const placeholder = story.startPassageId!;
  const ids = new Map<string, string>();
  for (const s of t.passages) {
    let p;
    [story, p] = addPassage(story, { title: s.title, body: s.body });
    ids.set(s.key, p.id);
  }
  for (const s of t.passages) {
    const id = ids.get(s.key)!;
    for (const c of s.choices ?? []) {
      [story] = addChoice(story, id, {
        label: c.label,
        target: ids.get(c.to)!,
        condition: c.condition ?? '',
        effects: c.effects ?? '',
      });
    }
    if (s.ending) story = updatePassage(story, id, { ending: true });
  }
  story = setStart(story, ids.get(t.passages[0]!.key)!);
  const { [placeholder]: _removed, ...rest } = story.passages;
  story = { ...story, passages: rest };
  return movePassages(story, layoutStory(story));
}
