import { describe, expect, it } from 'vitest';
import {
  allTemplates,
  BUILT_IN_TEMPLATES,
  createEntry,
  entryToPromptText,
  fieldKeyFromLabel,
  findTemplate,
  triggeredEntries,
  triggersOf,
} from '../../src/core/codex';
import { escapeHtml, excerpt, renderMarkup, toPlainText } from '../../src/core/markup';
import { createStory } from '../../src/core/ops';

describe('markup', () => {
  it('renders paragraphs, line breaks, bold and italic', () => {
    expect(renderMarkup('Hello **bold** and *it*\nnext\n\nSecond')).toBe(
      '<p>Hello <strong>bold</strong> and <em>it</em><br>next</p>\n<p>Second</p>',
    );
  });

  it('interpolates variables and leaves unknown ones visible', () => {
    expect(renderMarkup('You have {{ gold }} gold and {{mana}}.', { gold: 5 })).toBe(
      '<p>You have 5 gold and {{mana}}.</p>',
    );
  });

  it('escapes HTML in text and in variable values (no XSS)', () => {
    const out = renderMarkup('<img src=x onerror=alert(1)> {{v}}', { v: '<script>x</script>' });
    expect(out).not.toMatch(/<img|<script/);
    expect(out).toContain('&lt;img');
    expect(out).toContain('&lt;script&gt;');
  });

  it('does not treat lone asterisks as formatting', () => {
    expect(renderMarkup('2 * 3 * 4')).toBe('<p>2 * 3 * 4</p>');
  });

  it('handles CRLF and empty input', () => {
    expect(renderMarkup('a\r\n\r\nb')).toBe('<p>a</p>\n<p>b</p>');
    expect(renderMarkup('')).toBe('');
  });

  it('plain text and excerpts', () => {
    expect(toPlainText('**Hi** *there* {{n}}', { n: 'Ann' })).toBe('Hi there Ann');
    expect(excerpt('short')).toBe('short');
    const long = 'word '.repeat(100);
    const ex = excerpt(long, 50);
    expect(ex.length).toBeLessThanOrEqual(51);
    expect(ex.endsWith('…')).toBe(true);
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });
});

describe('codex templates', () => {
  it('has the built-in templates and merges custom ones', () => {
    expect(BUILT_IN_TEMPLATES.map((t) => t.id)).toEqual([
      'character',
      'location',
      'faction',
      'item',
      'lore',
      'note',
    ]);
    const s = createStory({ title: 't' });
    const custom = { id: 't_x', name: 'Spell', icon: 'x', builtIn: false, fields: [] };
    const s2 = { ...s, codex: { ...s.codex, templates: [custom] } };
    expect(allTemplates(s2)).toHaveLength(7);
    expect(findTemplate(s2, 't_x')).toBe(custom);
    expect(findTemplate(s2, 'ghost')).toBeUndefined();
  });

  it('builds safe, unique field keys from labels', () => {
    expect(fieldKeyFromLabel('Hit Points')).toBe('hit_points');
    expect(fieldKeyFromLabel('  !!! ')).toBe('field');
    expect(fieldKeyFromLabel('3 wishes')).toBe('f_3_wishes');
    expect(fieldKeyFromLabel('Hit Points', ['hit_points', 'hit_points_2'])).toBe('hit_points_3');
  });
});

describe('codex triggers', () => {
  const mira = { ...createEntry('character', 'Mira'), keywords: ['the captain'] };
  const sea = createEntry('location', 'Sea');
  const always = { ...createEntry('lore', 'Magic'), alwaysInclude: true };
  const tiny = createEntry('note', 'X');

  it('collects name and keywords, ignoring 1-character triggers', () => {
    expect(triggersOf(mira)).toEqual(['mira', 'the captain']);
    expect(triggersOf(tiny)).toEqual([]);
  });

  it('matches whole words, case-insensitively, in order of first mention', () => {
    const hits = triggeredEntries([mira, sea, always, tiny], 'The SEA was calm until The Captain spoke.');
    expect(hits.map((e) => e.name)).toEqual(['Magic', 'Sea', 'Mira']);
    expect(triggeredEntries([sea], 'Seasons change').map((e) => e.name)).toEqual([]);
  });

  it('works with non-English names and regex characters', () => {
    const e1 = createEntry('character', 'Zoë');
    const e2 = createEntry('item', 'C++ Tome');
    expect(triggeredEntries([e1, e2], 'zoë found the c++ tome').map((e) => e.name)).toEqual([
      'Zoë',
      'C++ Tome',
    ]);
  });

  it('renders entries for prompts, skipping empty fields', () => {
    const t = BUILT_IN_TEMPLATES[0];
    const e = { ...mira, fields: { age: '30', appearance: 'Tall\nscarred', voice: '  ' } };
    expect(entryToPromptText(e, t)).toBe('[Character: Mira]\nAge: 30\nAppearance: Tall; scarred');
    expect(entryToPromptText({ ...e, fields: { misc: 'x' } }, undefined)).toBe('[Entry: Mira]\nmisc: x');
  });
});
