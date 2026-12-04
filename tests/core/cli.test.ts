import { describe, expect, it } from 'vitest';
import { runCli, USAGE, type CliIo } from '../../src/cli/cli';
import { serializeStory } from '../../src/core/io/json';
import { exportTwee } from '../../src/core/io/twee';
import { addPassage, updateChoice, updatePassage } from '../../src/core/ops';
import { sampleStory } from '../helpers/story';

function memIo(files: Record<string, string>) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    readFile: async (p) => {
      if (!(p in files)) throw new Error(`ENOENT: ${p}`);
      return files[p]!;
    },
    writeFile: async (p, d) => void (files[p] = d),
    out: (l) => out.push(l),
    err: (l) => err.push(l),
  };
  return { io, out, err, files };
}

describe('CLI', () => {
  const { story, ids } = sampleStory();
  const good = serializeStory(story);

  it('prints usage', async () => {
    const m = memIo({});
    expect(await runCli([], m.io)).toBe(2);
    expect(await runCli(['help'], m.io)).toBe(0);
    expect(m.out[0]).toBe(USAGE);
    expect(await runCli(['validate'], m.io)).toBe(2);
    expect(await runCli(['dance', 's.json'], memIo({ 's.json': good }).io)).toBe(2);
  });

  it('validates a clean story and fails on errors', async () => {
    const m = memIo({ 's.json': good });
    expect(await runCli(['validate', 's.json'], m.io)).toBe(0);
    expect(m.out.at(-1)).toBe('Test Tale: 0 error(s), 0 warning(s).');
    const cid = story.passages[ids.start]!.choices[0]!.id;
    const bad = serializeStory(updateChoice(story, ids.start, cid, { condition: 'mana > 1' }));
    const m2 = memIo({ 'b.json': bad });
    expect(await runCli(['validate', 'b.json'], m2.io)).toBe(1);
    expect(m2.out.join('\n')).toMatch(/ERROR {2}Condition on "Go left": Unknown variable "mana"/);
  });

  it('reads Twee files too', async () => {
    const m = memIo({ 's.twee': exportTwee(story) });
    expect(await runCli(['stats', 's.twee'], m.io)).toBe(0);
    expect(m.out[1]).toMatch(/passages 4 {2}choices 4 {2}endings 2/);
  });

  it('play-tests deterministically and flags stuck runs', async () => {
    const m = memIo({ 's.json': good });
    expect(await runCli(['playtest', 's.json', '--runs', '50', '--seed=3'], m.io)).toBe(0);
    expect(m.out[1]).toMatch(/^coverage 100.0%/);
    const stuck = serializeStory(
      updatePassage(addPassage(story, { title: 'Island' })[0], ids.left, { ending: false }),
    );
    const m2 = memIo({ 'x.json': stuck });
    expect(await runCli(['playtest', 'x.json'], m2.io)).toBe(1);
    expect(m2.out.join('\n')).toMatch(/never reached: Island/);
    expect(await runCli(['playtest', 's.json', '--runs', 'lots'], memIo({ 's.json': good }).io)).toBe(1);
  });

  it('exports to every format, to a file or stdout', async () => {
    const m = memIo({ 's.json': good });
    expect(await runCli(['export', 's.json', '--to', 'twee', '--out', 'o.twee'], m.io)).toBe(0);
    expect(m.files['o.twee']).toContain(':: StoryTitle');
    expect(await runCli(['export', 's.json', '--to', 'html'], m.io, 'console.log(1)')).toBe(0);
    expect(m.out.at(-1)).toContain('<title>Test Tale</title>');
    expect(await runCli(['export', 's.json', '--to', 'json'], m.io)).toBe(0);
    expect(await runCli(['export', 's.json', '--to', 'pdf'], m.io)).toBe(2);
  });

  it('reports unreadable or damaged files with details', async () => {
    const m = memIo({ 'bad.json': '{"schemaVersion":1}' });
    expect(await runCli(['validate', 'missing.json'], m.io)).toBe(1);
    expect(m.err[0]).toMatch(/ENOENT/);
    expect(await runCli(['validate', 'bad.json'], m.io)).toBe(1);
    expect(m.err[1]).toMatch(/damaged or incomplete\.\n {2}id: /);
  });
});
