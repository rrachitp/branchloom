import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/graph';
import { parseStory, serializeStory } from '../../src/core/io/json';
import { storySchema } from '../../src/core/model';
import { randomPlaythroughs } from '../../src/core/runtime';
import { findStoryTemplate, STORY_TEMPLATES, storyFromTemplate } from '../../src/core/templates';
import { STORY_TEMPLATE_CARDS } from '../../src/core/templateCards';

describe('story templates (W6)', () => {
  it.each(STORY_TEMPLATES.map((t) => t.id))('%s builds a valid, error-free, fully playable story', (id) => {
    const s = storyFromTemplate(id, { title: 'My tale', rating: 'teen' });
    expect(storySchema.safeParse(s).success).toBe(true);
    expect(parseStory(serializeStory(s))).toEqual(s);
    expect(s).toMatchObject({ title: 'My tale', rating: 'teen' });
    const a = analyze(s);
    expect(a.issues.filter((i) => i.severity === 'error')).toEqual([]);
    if (id !== 'blank') {
      expect(a.issues.filter((i) => i.kind === 'dead-end' || i.kind === 'unreachable')).toEqual([]);
      const rep = randomPlaythroughs(s, 200, 200, 3);
      expect(rep.coverage).toBe(1);
      expect(rep.stuckAt.size).toBe(0);
      expect(rep.endingsReached.size).toBeGreaterThanOrEqual(2);
    }
  });

  it('includes custom entry types where they help, and fresh ids every time', () => {
    const a = storyFromTemplate('mystery', { title: 'A' });
    const b = storyFromTemplate('mystery', { title: 'B' });
    expect(a.codex.templates.map((t) => t.name)).toEqual(['Clue']);
    expect(Object.values(a.codex.entries).some((e) => e.templateId === 't_clue')).toBe(true);
    expect(a.id).not.toBe(b.id);
    expect(Object.keys(a.passages)).not.toEqual(Object.keys(b.passages));
  });

  it('falls back to blank for unknown ids', () => {
    expect(Object.keys(storyFromTemplate('nope', { title: 'X' }).passages)).toHaveLength(1);
    expect(findStoryTemplate('nope')).toBeUndefined();
  });

  it('the card list used by the New story dialog matches the templates', () => {
    expect(STORY_TEMPLATE_CARDS).toEqual(
      STORY_TEMPLATES.map(({ id, name, description, icon }) => ({ id, name, description, icon })),
    );
  });
});
