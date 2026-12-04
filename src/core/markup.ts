/**
 * Passage text format (deliberately small, so it is easy to learn):
 *
 *   blank line      -> new paragraph
 *   single newline  -> line break
 *   **bold**  *italic*
 *   {{gold}}        -> value of a story variable
 *
 * Output is built from escaped text only, so story files cannot inject HTML
 * or scripts into the app or into exported players.
 */
import type { VarValue } from './model';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]!);
}

function inline(escaped: string, vars: Readonly<Record<string, VarValue>>): string {
  return escaped
    .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(?=\S)([^*]*?\S)\*/g, '<em>$1</em>')
    .replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (whole, name: string) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? escapeHtml(String(vars[name])) : whole,
    );
}

export function renderMarkup(text: string, vars: Readonly<Record<string, VarValue>> = {}): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map(
      (para) =>
        `<p>${para
          .split('\n')
          .map((line) => inline(escapeHtml(line), vars))
          .join('<br>')}</p>`,
    )
    .join('\n');
}

/** Plain text without markup, for AI prompts and previews. */
export function toPlainText(text: string, vars: Readonly<Record<string, VarValue>> = {}): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, '$1')
    .replace(/\*(?=\S)([^*]*?\S)\*/g, '$1')
    .replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (whole, name: string) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
    )
    .trim();
}

/** First ~n characters on a word boundary, with an ellipsis when cut. */
export function excerpt(text: string, n = 140): string {
  const plain = toPlainText(text).replace(/\s+/g, ' ');
  if (plain.length <= n) return plain;
  const cut = plain.slice(0, n);
  const at = cut.lastIndexOf(' ');
  return (at > n * 0.6 ? cut.slice(0, at) : cut).trimEnd() + '…';
}
