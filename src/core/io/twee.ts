/**
 * Twee 3 import/export, so stories can move to and from Twine.
 * Spec: https://github.com/iftechfoundation/twine-specs/blob/master/twee-3-specification.md
 *
 * Export targets the SugarCube story format, which can express our
 * conditions (<<if>>) and effects (setter links) directly.
 * Import reads passages and links; Twine macros are kept as plain text.
 */
import { newId, nowIso } from '../ids';
import { parseCondition, parseEffects, printNode } from '../expr';
import {
  SCHEMA_VERSION,
  type Choice,
  type Passage,
  type Story,
  type VariableDef,
  type VarValue,
} from '../model';
import { createPassage } from '../ops';

function uuidV4(): string {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`.toUpperCase();
}

/** Twee passage names cannot contain these unescaped. */
function escapeName(name: string): string {
  return name.replace(/\\/g, '\\\\').replace(/([[\]{}])/g, '\\$1');
}
function unescapeName(name: string): string {
  return name.replace(/\\(.)/g, '$1');
}

/** Link text/targets cannot contain brackets, "|", "->" or "<-". */
function safeLinkPart(s: string): string {
  return s
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/\|/g, '/')
    .replace(/->/g, '→')
    .replace(/<-/g, '←')
    .replace(/\n/g, ' ');
}

/** Converts Branchloom markup to SugarCube markup (bold/italic and naked variables). */
function bodyToSugarCube(body: string): string {
  return body
    .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, "''$1''")
    .replace(/\*(?=\S)([^*]*?\S)\*/g, '//$1//')
    .replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, '$$$1');
}

function exprToSugarCube(src: string): string {
  const node = parseCondition(src);
  return node ? printNode(node, '$') : 'true';
}

function effectsToSugarCube(src: string): string {
  return parseEffects(src)
    .map((a) => `$${a.name} ${a.op} ${printNode(a.value, '$')}`)
    .join('; ');
}

export function exportTwee(story: Story): string {
  // Twee requires unique passage names; make titles unique deterministically.
  const names = new Map<string, string>();
  const used = new Set(['storytitle', 'storydata', 'storyinit']);
  const ordered = Object.values(story.passages).sort((a, b) =>
    a.id === story.startPassageId ? -1 : b.id === story.startPassageId ? 1 : 0,
  );
  for (const p of ordered) {
    // Names must also be valid link targets, so apply the link-safe transform.
    const base = safeLinkPart(p.title.trim() || 'Untitled');
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} (${i})`;
    used.add(name.toLowerCase());
    names.set(p.id, name);
  }

  const out: string[] = [];
  out.push(`:: StoryTitle\n${story.title}\n`);
  const data = {
    ifid: uuidV4(),
    format: 'SugarCube',
    'format-version': '2.37.3',
    start: story.startPassageId ? names.get(story.startPassageId) : undefined,
    zoom: 1,
  };
  out.push(`:: StoryData\n${JSON.stringify(data, null, 2)}\n`);
  if (story.variables.length) {
    const init = story.variables.map((v) => `<<set $${v.name} to ${JSON.stringify(v.initial)}>>`).join('\n');
    out.push(`:: StoryInit\n${init}\n`);
  }
  for (const p of ordered) {
    const tags = [...p.tags.map((t) => t.replace(/\s+/g, '-')), ...(p.ending ? ['ending'] : [])];
    const meta = JSON.stringify({
      position: `${Math.round(p.position.x)},${Math.round(p.position.y)}`,
      size: '100,100',
    });
    const lines: string[] = [bodyToSugarCube(p.body).trimEnd()];
    const links: string[] = [];
    for (const c of p.choices) {
      if (!c.target || !names.has(c.target)) continue;
      const text = safeLinkPart(c.label || 'Continue');
      const target = safeLinkPart(names.get(c.target)!);
      let link: string;
      try {
        const setter = c.effects.trim() ? effectsToSugarCube(c.effects) : '';
        link = setter ? `[[${text}|${target}][${setter}]]` : `[[${text}->${target}]]`;
        if (c.condition.trim()) link = `<<if ${exprToSugarCube(c.condition)}>>${link}<</if>>`;
      } catch {
        link = `[[${text}->${target}]]`; // invalid expression: keep the link, drop the logic
      }
      links.push(link);
    }
    if (links.length) lines.push('', links.join('\n'));
    out.push(
      `:: ${escapeName(names.get(p.id)!)}${tags.length ? ` [${tags.join(' ')}]` : ''} ${meta}\n${lines.join('\n')}\n`,
    );
  }
  return out.join('\n');
}

// ------------------------------------------------------------------ import
interface RawPassage {
  name: string;
  tags: string[];
  meta: Record<string, unknown>;
  text: string;
}

function splitPassages(source: string): RawPassage[] {
  const text = source.replace(/\r\n?/g, '\n');
  const out: RawPassage[] = [];
  const headerRe = /^::[ \t]*(.*)$/gm;
  const headers = [...text.matchAll(headerRe)];
  headers.forEach((m, i) => {
    const start = m.index! + m[0].length + 1;
    const end = i + 1 < headers.length ? headers[i + 1]!.index! : text.length;
    let header = m[1]!.trim();
    let meta: Record<string, unknown> = {};
    const metaMatch = /\s(\{.*\})\s*$/.exec(header);
    if (metaMatch) {
      try {
        meta = JSON.parse(metaMatch[1]!) as Record<string, unknown>;
      } catch {
        meta = {};
      }
      header = header.slice(0, metaMatch.index).trim();
    }
    let tags: string[] = [];
    const tagMatch = /(?<!\\)\[([^\]]*)\]\s*$/.exec(header);
    if (tagMatch) {
      tags = tagMatch[1]!.split(/\s+/).filter(Boolean);
      header = header.slice(0, tagMatch.index).trim();
    }
    out.push({ name: unescapeName(header), tags, meta, text: text.slice(start, end).replace(/\s+$/, '') });
  });
  return out;
}

/** [[link]] with an optional SugarCube setter: [[text|target][$x += 1]]. */
const LINK_RE = /\[\[([^\]]*)\](?:\[([^\]]*)\])?\]/g;
/** <<if cond>>[[link]]<</if>> wrapping exactly one link, as written by our exporter. */
const IF_LINK_RE = /<<if\s+(.+?)>>\s*(\[\[[^\]]*\](?:\[[^\]]*\])?\])\s*<<\/if>>/g;

const SUGAR_WORDS: Record<string, string> = {
  is: '==',
  isnot: '!=',
  eq: '==',
  neq: '!=',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
  and: '&&',
  or: '||',
  not: '!',
  to: '=',
};

/** Converts a SugarCube expression ($vars, word operators) to Branchloom syntax, or '' if unsupported. */
function fromSugarCube(src: string, kind: 'condition' | 'effects'): string {
  const out = src
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, '$1')
    .replace(/\b(isnot|is|eq|neq|gte|gt|lte|lt|and|or|not|to)\b/g, (w) => SUGAR_WORDS[w]!)
    .replace(/===/g, '==')
    .replace(/!==/g, '!=')
    .trim();
  try {
    if (kind === 'condition') parseCondition(out);
    else parseEffects(out.replace(/,/g, ';'));
    return kind === 'effects' ? out.replace(/,/g, ';') : out;
  } catch {
    return '';
  }
}

function parseLink(inner: string): { label: string; target: string } {
  if (inner.includes('|')) {
    const i = inner.lastIndexOf('|');
    return { label: inner.slice(0, i), target: inner.slice(i + 1) };
  }
  if (inner.includes('->')) {
    const i = inner.lastIndexOf('->');
    return { label: inner.slice(0, i), target: inner.slice(i + 2) };
  }
  if (inner.includes('<-')) {
    const i = inner.indexOf('<-');
    return { label: inner.slice(i + 2), target: inner.slice(0, i) };
  }
  return { label: inner, target: inner };
}

/** Reads `<<set $x to 5>>` lines from StoryInit into variable definitions. */
function parseStoryInit(text: string): VariableDef[] {
  const vars: VariableDef[] = [];
  for (const m of text.matchAll(/<<set\s+\$([A-Za-z_][A-Za-z0-9_]{0,39})\s+(?:to|=)\s+(.+?)>>/g)) {
    let value: unknown;
    try {
      value = JSON.parse(m[2]!.trim().replace(/^'(.*)'$/, '"$1"'));
    } catch {
      continue;
    }
    const type = typeof value;
    if (
      (type === 'number' || type === 'boolean' || type === 'string') &&
      !vars.some((v) => v.name === m[1])
    ) {
      vars.push({
        name: m[1]!,
        type: type as VariableDef['type'],
        initial: value as VarValue,
        description: '',
      });
    }
  }
  return vars.slice(0, 200);
}

/** Imports a Twee 3 file. Links become choices; the rest of the text stays in the passage body. */
export function importTwee(source: string): Story {
  const raws = splitPassages(source);
  if (raws.length === 0) throw new Error('No passages found. Twee passages start with "::".');
  const special = new Map(
    raws.filter((r) => ['StoryTitle', 'StoryData', 'StoryInit'].includes(r.name)).map((r) => [r.name, r]),
  );
  const variables = parseStoryInit(special.get('StoryInit')?.text ?? '');
  let startName: string | undefined;
  try {
    const data = JSON.parse(special.get('StoryData')?.text ?? '{}') as { start?: unknown };
    if (typeof data.start === 'string') startName = data.start;
  } catch {
    /* optional */
  }
  const story = raws.filter(
    (r) =>
      !['StoryTitle', 'StoryData', 'StoryInit'].includes(r.name) &&
      !r.tags.includes('script') &&
      !r.tags.includes('stylesheet'),
  );
  const byName = new Map<string, Passage>();
  story.forEach((r, i) => {
    const pos = typeof r.meta.position === 'string' ? r.meta.position.split(',').map(Number) : [];
    const position =
      pos.length === 2 && pos.every(Number.isFinite)
        ? { x: pos[0]!, y: pos[1]! }
        : { x: (i % 6) * 320, y: Math.floor(i / 6) * 200 };
    byName.set(
      r.name,
      createPassage({
        title: r.name.slice(0, 200),
        tags: r.tags.filter((t) => t !== 'ending').slice(0, 50),
        ending: r.tags.includes('ending'),
        position,
      }),
    );
  });

  for (const r of story) {
    const p = byName.get(r.name)!;
    const choices: Choice[] = [];
    const addChoice = (inner: string, setter: string | undefined, condition: string) => {
      const { label, target } = parseLink(inner);
      const to = byName.get(target.trim());
      if (choices.length >= 50) return;
      choices.push({
        id: newId('ch_'),
        label: label.trim().slice(0, 500),
        target: to?.id ?? null,
        condition: condition ? fromSugarCube(condition, 'condition') : '',
        effects: setter ? fromSugarCube(setter, 'effects') : '',
      });
    };
    const body = r.text
      .replace(IF_LINK_RE, (_whole, cond: string, link: string) => {
        const m = /^\[\[([^\]]*)\](?:\[([^\]]*)\])?\]$/.exec(link)!;
        addChoice(m[1]!, m[2], cond);
        return '';
      })
      .replace(LINK_RE, (_whole, inner: string, setter: string | undefined) => {
        addChoice(inner, setter, '');
        return '';
      })
      .replace(/''(.+?)''/g, '**$1**')
      .replace(/\/\/(.+?)\/\//g, '*$1*')
      .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (whole, name: string) =>
        variables.some((v) => v.name === name) ? `{{${name}}}` : whole,
      )
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    byName.set(r.name, { ...p, body: body.slice(0, 200_000), choices });
  }

  const passages = Object.fromEntries([...byName.values()].map((p) => [p.id, p]));
  const start = (startName && byName.get(startName)) || byName.get('Start') || [...byName.values()][0];
  const now = nowIso();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('s_'),
    title: (special.get('StoryTitle')?.text.trim() || 'Imported story').slice(0, 200),
    author: '',
    description: 'Imported from Twine.',
    rating: 'general',
    mode: 'text',
    tags: [],
    createdAt: now,
    updatedAt: now,
    startPassageId: start?.id ?? null,
    passages,
    variables,
    setup: { premise: '', genre: '', style: '', pov: 'second', tense: 'present', aiInstructions: '' },
    codex: { templates: [], entries: {} },
  };
}
