/**
 * Builds a single self-contained HTML file that plays a story in any browser
 * (or on GitHub Pages). The player script is the same core runtime the app
 * uses, bundled by vite.player.config.ts and passed in as `playerJs`.
 */
import { escapeHtml } from '../markup';
import type { Story } from '../model';

export interface HtmlExportOptions {
  playerJs: string;
  /** Accent colour for buttons and links, e.g. "#7C3AED". */
  accent?: string;
  appVersion?: string;
}

/** JSON that is safe to place inside a <script> element. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function safeColor(c: string | undefined): string {
  return c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#7C3AED';
}

const CSS = `
:root{--accent:ACCENT;--bg:#fbfaf8;--fg:#1d1b20;--muted:#5f5c66;--card:#fff;--line:#e6e1e8}
@media (prefers-color-scheme:dark){:root{--bg:#141317;--fg:#e8e1e9;--muted:#a9a3ad;--card:#1d1b20;--line:#38343c}}
*{box-sizing:border-box}html,body{margin:0}
body{background:var(--bg);color:var(--fg);font:18px/1.7 Georgia,'Iowan Old Style','Palatino Linotype',serif}
main{max-width:720px;margin:0 auto;padding:32px 20px 80px}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;font:14px system-ui,sans-serif;color:var(--muted);border-bottom:1px solid var(--line);padding-bottom:12px;margin-bottom:24px}
header h1{font:600 18px system-ui,sans-serif;color:var(--fg);margin:0}
.tools{display:flex;gap:6px;flex-wrap:wrap}
.tools button{font:13px system-ui,sans-serif;background:transparent;color:var(--fg);border:1px solid var(--line);border-radius:999px;padding:6px 12px;cursor:pointer}
.tools button:disabled{opacity:.4;cursor:default}
h2{font-size:26px;line-height:1.3;margin:0 0 12px}
.choices{list-style:none;padding:0;margin:28px 0 0;display:grid;gap:10px}
.choices button{width:100%;text-align:left;font:16px/1.4 system-ui,sans-serif;background:var(--card);color:var(--fg);border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:10px;padding:14px 16px;cursor:pointer}
.choices button:hover:not(:disabled){border-color:var(--accent)}
.choices button:disabled{opacity:.5;cursor:not-allowed}
.end{margin-top:28px;font:600 15px system-ui,sans-serif;color:var(--accent)}
dialog{border:1px solid var(--line);border-radius:14px;background:var(--card);color:var(--fg);font:15px system-ui,sans-serif;min-width:300px}
dialog li{display:flex;justify-content:space-between;gap:8px;align-items:center;margin:6px 0}
footer{margin-top:60px;font:12px system-ui,sans-serif;color:var(--muted);text-align:center}
`;

export function exportHtml(story: Story, opts: HtmlExportOptions): string {
  if (!opts.playerJs.trim()) throw new Error('The player script is missing. Run "npm run build:player".');
  const title = escapeHtml(story.title);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Branchloom${opts.appVersion ? ' ' + escapeHtml(opts.appVersion) : ''}">
<title>${title}</title>
<style>${CSS.replace('ACCENT', safeColor(opts.accent))}</style>
</head>
<body>
<main id="app"><noscript>This story needs JavaScript to play.</noscript></main>
<script type="application/json" id="story-data">${jsonForScript(story)}</script>
<script>${opts.playerJs.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>
`;
}
