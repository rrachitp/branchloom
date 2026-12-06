/**
 * Names and descriptions of the story templates, kept apart from the template
 * contents so the New story dialog can show them without loading every
 * template (the contents load when you press Create).
 * A test checks this list matches STORY_TEMPLATES.
 */
export interface StoryTemplateCard {
  id: string;
  name: string;
  description: string;
  /** lucide icon name, cosmetic */
  icon: string;
}

export const STORY_TEMPLATE_CARDS: readonly StoryTemplateCard[] = [
  { id: 'blank', name: 'Blank', description: 'One empty passage. Build everything yourself.', icon: 'file' },
  {
    id: 'mystery',
    name: 'Mystery',
    description:
      'Find clues, question suspects, then make an accusation. Tracks how many clues the reader has found.',
    icon: 'search',
  },
  {
    id: 'quest',
    name: 'Fantasy quest',
    description:
      'Leave home, gain allies or gear, and face a final challenge. Tracks courage and a key item.',
    icon: 'sword',
  },
  {
    id: 'romance',
    name: 'Romance',
    description: 'Meet someone, build a connection, survive a misunderstanding. Tracks closeness.',
    icon: 'heart',
  },
  {
    id: 'dungeon',
    name: 'Dungeon crawl',
    description:
      'Explore rooms, collect gold, manage health and find the key. Uses several variables and a Monster entry type.',
    icon: 'castle',
  },
];
