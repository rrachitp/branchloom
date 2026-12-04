// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportHtml, jsonForScript } from '../../src/core/io/html';
import {
  MAX_FILE_BYTES,
  migrate,
  parseStory,
  serializeStory,
  slugify,
  StoryFormatError,
} from '../../src/core/io/json';
import { exportTwee, importTwee } from '../../src/core/io/twee';
import { SCHEMA_VERSION } from '../../src/core/model';
import { updateChoice, updatePassage } from '../../src/core/ops';
import { sampleStory } from '../helpers/story';

describe('JSON story files', () => {
  it('round-trips a story exactly', () => {
    const { story } = sampleStory();
    expect(parseStory(serializeStory(story))).toEqual(story);
    expect(parseStory(serializeStory(story, false))).toEqual(story);
  });

  it('fills defaults for optional fields (older or hand-written files)', () => {
    const { story, ids } = sampleStory();
    const raw = JSON.parse(serializeStory(story)) as Record<string, unknown>;
    delete raw.setup;
    delete raw.codex;
    delete (raw.passages as Record<string, Record<string, unknown>>)[ids.left]!.summary;
    const parsed = parseStory(raw);
    expect(parsed.setup.pov).toBe('second');
    expect(parsed.codex.entries).toEqual({});
    expect(parsed.passages[ids.left]!.summary).toBe('');
  });

  it('clears a dangling start passage instead of failing', () => {
    const { story } = sampleStory();
    expect(parseStory({ ...story, startPassageId: 'ghost' }).startPassageId).toBeNull();
  });

  it.each([
    ['not json', /not valid JSON/],
    ['[]', /not a Branchloom story/],
    ['null', /not a Branchloom story/],
    ['{"schemaVersion": 1}', /damaged or incomplete/],
  ])('rejects %s', (input, msg) => {
    expect(() => parseStory(input)).toThrow(msg);
  });

  it('lists field-level problems for damaged files', () => {
    const { story } = sampleStory();
    try {
      parseStory({ ...story, title: '', rating: 'x-rated' });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StoryFormatError);
      expect((e as StoryFormatError).details.join('\n')).toMatch(/title/);
      expect((e as StoryFormatError).details.join('\n')).toMatch(/rating/);
    }
  });

  it('rejects mismatched passage keys', () => {
    const { story, ids } = sampleStory();
    const bad = { ...story, passages: { wrong: story.passages[ids.left] } };
    expect(() => parseStory(bad)).toThrow(/does not match/);
  });

  it('refuses files from a newer app version and unknown old versions', () => {
    const { story } = sampleStory();
    expect(() => parseStory({ ...story, schemaVersion: SCHEMA_VERSION + 1 })).toThrow(/newer version/);
    expect(() => migrate({ schemaVersion: 0 })).toThrow(/Unsupported/);
  });

  it('refuses absurdly large input before parsing', () => {
    expect(() => parseStory(' '.repeat(MAX_FILE_BYTES + 1))).toThrow(/too large/);
  });

  it('makes safe file names', () => {
    expect(slugify('My Story! Part 2')).toBe('my-story-part-2');
    expect(slugify('Ünïcödé')).toBe('unicode');
    expect(slugify('***')).toBe('story');
  });

  it('opens the bundled example story', () => {
    const raw = readFileSync('examples/the-lighthouse-keeper.branchloom.json', 'utf8');
    const story = parseStory(raw);
    expect(Object.keys(story.passages).length).toBeGreaterThanOrEqual(8);
  });
});

describe('Twee 3', () => {
  it('exports SugarCube links with conditions, effects and variables', () => {
    const { story } = sampleStory();
    const twee = exportTwee(story);
    expect(twee).toContain(':: StoryTitle\nTest Tale');
    expect(twee).toMatch(/"format": "SugarCube"/);
    expect(twee).toContain('<<set $gold to 10>>');
    expect(twee).toContain('[[Go right|Go right][$gold -= 5]]');
    expect(twee).toContain('<<if $gold >= 5>>[[Pay toll->Pay toll]]<</if>>');
    expect(twee).toContain('$gold gold');
    expect(twee).toMatch(/:: Go left \[ending\] \{"position"/);
  });

  it('round-trips structure through import', () => {
    const { story } = sampleStory();
    const back = importTwee(exportTwee(story));
    expect(back.title).toBe(story.title);
    expect(Object.keys(back.passages)).toHaveLength(4);
    const start = back.passages[back.startPassageId!]!;
    expect(start.title).toBe('Beginning');
    expect(start.choices.map((c) => c.label)).toEqual(['Go left', 'Go right']);
    expect(start.choices.every((c) => c.target && back.passages[c.target])).toBe(true);
    expect(Object.values(back.passages).filter((p) => p.ending)).toHaveLength(2);
  });

  it('round-trips variables, conditions, effects and markup', () => {
    const { story } = sampleStory();
    const back = importTwee(exportTwee(story));
    expect(back.variables.map((v) => [v.name, v.initial])).toEqual([
      ['gold', 10],
      ['hasKey', false],
    ]);
    const start = back.passages[back.startPassageId!]!;
    expect(start.body).toBe('You stand at a fork. You carry {{gold}} gold.');
    expect(start.choices[1]!.effects).toBe('gold -= 5');
    const right = back.passages[start.choices[1]!.target!]!;
    expect(right.choices[0]).toMatchObject({ label: 'Pay toll', condition: 'gold >= 5' });
    expect(right.body).toBe('A toll bridge.');
    const left = back.passages[start.choices[0]!.target!]!;
    expect(left.body).toBe('A quiet meadow. **Peace**.');
  });

  it('converts SugarCube word operators and drops unsupported logic safely', () => {
    const src = `:: StoryInit
<<set $hp to 3>><<set $name to 'Ann'>><<set $bad to [1]>>

:: A
<<if $hp gte 2 and $name is "Ann">>[[Fight|B][$hp to $hp - 1]]<</if>>
<<if visited("X")>>[[Weird|B]]<</if>>
[[Odd|B][doSomething()]]

:: B
End.`;
    const s = importTwee(src);
    expect(s.variables.map((v) => v.name)).toEqual(['hp', 'name']);
    const a = Object.values(s.passages).find((p) => p.title === 'A')!;
    expect(a.choices.map((c) => [c.label, c.condition, c.effects])).toEqual([
      ['Fight', 'hp >= 2 && name == "Ann"', 'hp = hp - 1'],
      ['Weird', '', ''],
      ['Odd', '', ''],
    ]);
  });

  it('de-duplicates passage names and escapes special characters', () => {
    let { story, ids } = sampleStory();
    story = updatePassage(story, ids.left, { title: 'Go right' });
    story = updatePassage(story, ids.bridge, { title: 'A [weird] {name} | x' });
    const twee = exportTwee(story);
    expect(twee).toContain(':: Go right (2)');
    expect(twee).toContain(':: A (weird) \\{name\\} / x');
    const back = importTwee(twee);
    const titles = Object.values(back.passages).map((p) => p.title);
    expect(titles).toContain('A (weird) {name} / x');
    // Every link still resolves after the rename.
    for (const p of Object.values(back.passages)) for (const c of p.choices) expect(c.target).not.toBeNull();
  });

  it('keeps links when an expression is invalid', () => {
    const { story, ids } = sampleStory();
    const cid = story.passages[ids.start]!.choices[0]!.id;
    const twee = exportTwee(updateChoice(story, ids.start, cid, { condition: 'gold >' }));
    expect(twee).toContain('[[Go left->Go left]]');
  });

  it('imports all Twine link styles and ignores scripts', () => {
    const src = `:: StoryTitle
Hand Made

:: StoryData
{"start": "Home"}

:: Script [script]
console.log(1)

:: Home
Welcome.
[[Garden]] [[Go out->Street]] [[Street<-Back way]] [[Shop|Shop]] [[Missing]]

:: Garden
Flowers.

:: Street [busy ending] {"position":"400,50"}
Cars.

:: Shop
Shelves.`;
    const s = importTwee(src);
    expect(s.title).toBe('Hand Made');
    const home = s.passages[s.startPassageId!]!;
    expect(home.title).toBe('Home');
    expect(home.body).toBe('Welcome.');
    expect(home.choices.map((c) => [c.label, c.target ? s.passages[c.target]!.title : null])).toEqual([
      ['Garden', 'Garden'],
      ['Go out', 'Street'],
      ['Back way', 'Street'],
      ['Shop', 'Shop'],
      ['Missing', null],
    ]);
    const street = Object.values(s.passages).find((p) => p.title === 'Street')!;
    expect(street).toMatchObject({ ending: true, tags: ['busy'], position: { x: 400, y: 50 } });
    expect(Object.values(s.passages).some((p) => p.title === 'Script')).toBe(false);
  });

  it('rejects files without passages', () => {
    expect(() => importTwee('just text')).toThrow(/No passages/);
  });
});

describe('HTML export', () => {
  const playerJs = readFileSync('src/generated/player.js', 'utf8');

  it('escapes JSON so story text cannot break out of the script tag', () => {
    const out = jsonForScript({ t: '</script><script>alert(1)</script> &' });
    expect(out).not.toContain('</script');
    expect(out).not.toContain(' ');
    expect(JSON.parse(out)).toEqual({ t: '</script><script>alert(1)</script> &' });
  });

  it('requires the player bundle and sanitizes the accent colour', () => {
    const { story } = sampleStory();
    expect(() => exportHtml(story, { playerJs: '' })).toThrow(/player script/);
    expect(exportHtml(story, { playerJs: 'x', accent: 'red;}body{display:none' })).toContain(
      '--accent:#7C3AED',
    );
    expect(exportHtml(story, { playerJs: 'x', accent: '#112233' })).toContain('--accent:#112233');
  });

  it('produces a playable page (runs the real player in a DOM)', async () => {
    let { story, ids } = sampleStory();
    story = updatePassage(story, ids.left, { body: 'Evil <img src=x onerror="window.__pwned=1"> text' });
    const html = exportHtml(story, { playerJs, appVersion: '0.1.0' });
    expect(html).toContain('<title>Test Tale</title>');

    const doc = new DOMParser().parseFromString(html, 'text/html');
    document.body.innerHTML = doc.body.innerHTML.replace(/<script>[\s\S]*<\/script>/, '');
    localStorage.clear();
    // Execute the bundle the same way a browser would.
    // Running the real exported bundle is the point of this test.
    // eslint-disable-next-line no-new-func
    new Function(playerJs)();
    const app = document.getElementById('app')!;
    expect(app.querySelector('h2')!.textContent).toBe('Beginning');
    expect(app.textContent).toContain('You carry 10 gold.');

    const buttons = () => [...app.querySelectorAll<HTMLButtonElement>('[data-choice]')];
    expect(buttons().map((b) => b.textContent)).toEqual(['1. Go left', '2. Go right']);
    buttons()[1]!.click();
    expect(app.querySelector('h2')!.textContent).toBe('Go right');
    app.querySelector<HTMLButtonElement>('[data-act="back"]')!.click();
    expect(app.textContent).toContain('You carry 10 gold.');

    buttons()[0]!.click();
    expect(app.querySelector('.end')!.textContent).toBe('The End');
    expect(app.innerHTML).not.toContain('<img');
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();

    // Keyboard shortcut and saves.
    app.querySelector<HTMLButtonElement>('[data-act="restart"]')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }));
    expect(app.querySelector('h2')!.textContent).toBe('Go right');
    app.querySelector<HTMLButtonElement>('[data-act="saves"]')!.click();
    const dialog = document.querySelector('dialog')!;
    dialog.querySelector<HTMLButtonElement>('[data-save="1"]')!.click();
    expect(localStorage.length).toBe(1);
    app.querySelector<HTMLButtonElement>('[data-act="restart"]')!.click();
    app.querySelector<HTMLButtonElement>('[data-act="saves"]')!.click();
    document.querySelector<HTMLButtonElement>('dialog [data-load="1"]')!.click();
    expect(app.querySelector('h2')!.textContent).toBe('Go right');
  });
});
