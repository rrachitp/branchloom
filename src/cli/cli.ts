/**
 * Command-line tool on top of the same core engine as the app.
 *
 *   branchloom validate <story>            structure + logic checks (exit 1 on errors)
 *   branchloom stats <story>               counts
 *   branchloom playtest <story> [--runs N] [--seed N]
 *   branchloom export <story> --to html|twee|json [--out FILE]
 *
 * <story> can be a .branchloom.json file or a Twine .twee file.
 * I/O is injected so the whole CLI is unit-tested without touching disk.
 */
import { analyze } from '../core/graph';
import { exportHtml } from '../core/io/html';
import { parseStory, serializeStory, StoryFormatError } from '../core/io/json';
import { exportTwee, importTwee } from '../core/io/twee';
import type { Story } from '../core/model';
import { randomPlaythroughs } from '../core/runtime';

export interface CliIo {
  readFile(path: string): Promise<string>;
  writeFile(path: string, data: string): Promise<void>;
  out(line: string): void;
  err(line: string): void;
}

export const USAGE = `Branchloom CLI

Usage:
  branchloom validate <story>
  branchloom stats <story>
  branchloom playtest <story> [--runs 300] [--seed 1]
  branchloom export <story> --to html|twee|json [--out FILE]

<story> is a .branchloom.json file or a Twine .twee file.`;

function parseArgs(argv: string[]): { positional: string[]; flags: Record<string, string> } {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split('=', 2);
      flags[k!] = inline ?? (argv[i + 1] && !argv[i + 1]!.startsWith('--') ? argv[++i]! : 'true');
    } else positional.push(a);
  }
  return { positional, flags };
}

async function load(io: CliIo, path: string): Promise<Story> {
  const text = await io.readFile(path);
  return /\.(twee|tw)$/i.test(path) || text.trimStart().startsWith('::')
    ? importTwee(text)
    : parseStory(text);
}

function intFlag(v: string | undefined, def: number, min: number, max: number): number {
  const n = v === undefined ? def : Number.parseInt(v, 10);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new Error(`Expected a number between ${min} and ${max}, got "${v}"`);
  return n;
}

export async function runCli(argv: string[], io: CliIo, playerJs = ''): Promise<number> {
  const { positional, flags } = parseArgs(argv);
  const [cmd, file] = positional;
  if (!cmd || cmd === 'help' || flags.help) {
    io.out(USAGE);
    return cmd ? 0 : 2;
  }
  if (!file) {
    io.err(`Missing <story> for "${cmd}".\n\n${USAGE}`);
    return 2;
  }
  try {
    const story = await load(io, file);
    switch (cmd) {
      case 'validate': {
        const { issues } = analyze(story);
        for (const i of issues) io.out(`${i.severity === 'error' ? 'ERROR' : 'warn '}  ${i.message}`);
        const errors = issues.filter((i) => i.severity === 'error').length;
        io.out(`${story.title}: ${errors} error(s), ${issues.length - errors} warning(s).`);
        return errors ? 1 : 0;
      }
      case 'stats': {
        const s = analyze(story).stats;
        io.out(`${story.title}`);
        io.out(
          `passages ${s.passages}  choices ${s.choices}  endings ${s.endings}  words ${s.words}  variables ${s.variables}`,
        );
        return 0;
      }
      case 'playtest': {
        const runs = intFlag(flags.runs, 300, 1, 100_000);
        const seed = intFlag(flags.seed, 1, 0, 2 ** 31);
        const r = randomPlaythroughs(story, runs, 500, seed);
        io.out(`${runs} random runs (seed ${seed})`);
        io.out(
          `coverage ${(r.coverage * 100).toFixed(1)}%  endings reached ${r.endingsReached.size}  stuck runs ${[...r.stuckAt.values()].reduce((a, b) => a + b, 0)}  loops ${r.loops}`,
        );
        const missed = Object.values(story.passages).filter((p) => !r.visited.has(p.id));
        if (missed.length) io.out(`never reached: ${missed.map((p) => p.title).join(', ')}`);
        r.warnings.forEach((w) => io.out(`warn  ${w}`));
        return r.stuckAt.size || r.loops ? 1 : 0;
      }
      case 'export': {
        const to = flags.to;
        let data: string;
        if (to === 'html') data = exportHtml(story, { playerJs });
        else if (to === 'twee') data = exportTwee(story);
        else if (to === 'json') data = serializeStory(story);
        else {
          io.err('--to must be html, twee or json');
          return 2;
        }
        const out = flags.out;
        if (out && out !== 'true') {
          await io.writeFile(out, data);
          io.out(`Wrote ${out}`);
        } else io.out(data);
        return 0;
      }
      default:
        io.err(`Unknown command "${cmd}".\n\n${USAGE}`);
        return 2;
    }
  } catch (e) {
    const details = e instanceof StoryFormatError && e.details.length ? `\n  ${e.details.join('\n  ')}` : '';
    io.err(`${e instanceof Error ? e.message : String(e)}${details}`);
    return 1;
  }
}
