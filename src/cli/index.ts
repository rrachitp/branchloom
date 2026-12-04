/* Node entry point for the CLI, bundled by `npm run build:cli` into dist-cli/branchloom.mjs. */
import { readFile, rename, writeFile } from 'node:fs/promises';
import playerJs from '../generated/player.js?raw';
import { runCli } from './cli';

const code = await runCli(
  process.argv.slice(2),
  {
    readFile: (p) => readFile(p, 'utf8'),
    // Write to a temp file and rename, so a failed export never leaves half a file.
    writeFile: async (p, d) => {
      await writeFile(`${p}.tmp`, d, 'utf8');
      await rename(`${p}.tmp`, p);
    },
    out: (l) => process.stdout.write(l + '\n'),
    err: (l) => process.stderr.write(l + '\n'),
  },
  playerJs,
);
process.exitCode = code;
