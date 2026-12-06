/**
 * A tiny, safe expression language for choice conditions and effects.
 *
 *   condition:  gold >= 10 && (hasKey or name == "Ann")
 *   effects:    gold -= 10; hasKey = true; visits += 1
 *
 * It is parsed into an AST and interpreted - never passed to eval() - so a
 * story file downloaded from the internet cannot run code.
 */
import type { VarValue } from './model';

export class ExprError extends Error {
  constructor(
    message: string,
    readonly pos: number,
  ) {
    super(message);
    this.name = 'ExprError';
  }
}

// ---------------------------------------------------------------- tokenizer
type TokType = 'num' | 'str' | 'ident' | 'op' | 'eof';
interface Tok {
  type: TokType;
  value: string;
  pos: number;
}

const OPS = [
  '&&',
  '||',
  '==',
  '!=',
  '<=',
  '>=',
  '+=',
  '-=',
  '*=',
  '/=',
  '<',
  '>',
  '!',
  '+',
  '-',
  '*',
  '/',
  '%',
  '(',
  ')',
  '=',
  ';',
];
const MAX_SOURCE = 1000;
const MAX_DEPTH = 64;

function tokenize(src: string): Tok[] {
  if (src.length > MAX_SOURCE)
    throw new ExprError(`Expression is too long (max ${MAX_SOURCE} characters)`, 0);
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '\n') {
      toks.push({ type: 'op', value: ';', pos: i });
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      toks.push({ type: 'num', value: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let out = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          const n = src[j + 1]!;
          out += n === 'n' ? '\n' : n;
          j += 2;
        } else {
          out += src[j];
          j++;
        }
      }
      if (j >= src.length) throw new ExprError('Unterminated string', i);
      toks.push({ type: 'str', value: out, pos: i });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      toks.push({ type: 'ident', value: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`Unexpected character "${c}"`, i);
    toks.push({ type: 'op', value: op, pos: i });
    i += op.length;
  }
  toks.push({ type: 'eof', value: '', pos: src.length });
  return toks;
}

// ---------------------------------------------------------------- AST
export type Node =
  | { kind: 'lit'; value: VarValue }
  | { kind: 'var'; name: string; pos: number }
  | { kind: 'unary'; op: '!' | '-'; arg: Node }
  | { kind: 'binary'; op: string; left: Node; right: Node; pos: number };

export interface Assignment {
  name: string;
  op: '=' | '+=' | '-=' | '*=' | '/=';
  value: Node;
  pos: number;
}

const WORD_OPS: Record<string, string> = { and: '&&', or: '||', not: '!' };

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private readonly toks: Tok[]) {}

  private peek(): Tok {
    return this.toks[this.i]!;
  }
  private opOf(t: Tok): string | null {
    if (t.type === 'op') return t.value;
    if (t.type === 'ident' && WORD_OPS[t.value]) return WORD_OPS[t.value]!;
    return null;
  }
  private takeOp(...ops: string[]): string | null {
    const op = this.opOf(this.peek());
    if (op !== null && ops.includes(op)) {
      this.i++;
      return op;
    }
    return null;
  }
  private expect(op: string): void {
    if (!this.takeOp(op)) {
      const t = this.peek();
      throw new ExprError(
        `Expected "${op}" but found ${t.type === 'eof' ? 'end of input' : `"${t.value}"`}`,
        t.pos,
      );
    }
  }
  atEnd(): boolean {
    return this.peek().type === 'eof';
  }
  position(): number {
    return this.peek().pos;
  }

  expression(): Node {
    if (++this.depth > MAX_DEPTH) throw new ExprError('Expression is nested too deeply', this.peek().pos);
    try {
      return this.or();
    } finally {
      this.depth--;
    }
  }
  private or(): Node {
    let left = this.and();
    for (let pos = this.peek().pos; this.takeOp('||'); pos = this.peek().pos) {
      left = { kind: 'binary', op: '||', left, right: this.and(), pos };
    }
    return left;
  }
  private and(): Node {
    let left = this.not();
    for (let pos = this.peek().pos; this.takeOp('&&'); pos = this.peek().pos) {
      left = { kind: 'binary', op: '&&', left, right: this.not(), pos };
    }
    return left;
  }
  private not(): Node {
    if (this.takeOp('!')) {
      if (++this.depth > MAX_DEPTH) throw new ExprError('Expression is nested too deeply', this.peek().pos);
      try {
        return { kind: 'unary', op: '!', arg: this.not() };
      } finally {
        this.depth--;
      }
    }
    return this.cmp();
  }
  private cmp(): Node {
    const left = this.add();
    const pos = this.peek().pos;
    const op = this.takeOp('==', '!=', '<', '<=', '>', '>=');
    if (!op) return left;
    const node: Node = { kind: 'binary', op, left, right: this.add(), pos };
    if (this.opOf(this.peek()) && ['==', '!=', '<', '<=', '>', '>='].includes(this.opOf(this.peek())!)) {
      throw new ExprError('Chained comparisons are not allowed; use && between them', this.peek().pos);
    }
    return node;
  }
  private add(): Node {
    let left = this.mul();
    for (
      let pos = this.peek().pos, op = this.takeOp('+', '-');
      op;
      pos = this.peek().pos, op = this.takeOp('+', '-')
    ) {
      left = { kind: 'binary', op, left, right: this.mul(), pos };
    }
    return left;
  }
  private mul(): Node {
    let left = this.unary();
    for (
      let pos = this.peek().pos, op = this.takeOp('*', '/', '%');
      op;
      pos = this.peek().pos, op = this.takeOp('*', '/', '%')
    ) {
      left = { kind: 'binary', op, left, right: this.unary(), pos };
    }
    return left;
  }
  private unary(): Node {
    if (this.takeOp('-')) {
      if (++this.depth > MAX_DEPTH) throw new ExprError('Expression is nested too deeply', this.peek().pos);
      try {
        return { kind: 'unary', op: '-', arg: this.unary() };
      } finally {
        this.depth--;
      }
    }
    return this.primary();
  }
  private primary(): Node {
    const t = this.peek();
    if (t.type === 'num') {
      this.i++;
      return { kind: 'lit', value: Number(t.value) };
    }
    if (t.type === 'str') {
      this.i++;
      return { kind: 'lit', value: t.value };
    }
    if (t.type === 'ident' && !WORD_OPS[t.value]) {
      this.i++;
      if (t.value === 'true') return { kind: 'lit', value: true };
      if (t.value === 'false') return { kind: 'lit', value: false };
      return { kind: 'var', name: t.value, pos: t.pos };
    }
    if (this.takeOp('(')) {
      const e = this.expression();
      this.expect(')');
      return e;
    }
    throw new ExprError(
      t.type === 'eof' ? 'Expression ended unexpectedly' : `Unexpected "${t.value}"`,
      t.pos,
    );
  }

  assignments(): Assignment[] {
    const out: Assignment[] = [];
    while (!this.atEnd()) {
      if (this.takeOp(';')) continue;
      const t = this.peek();
      if (t.type !== 'ident' || WORD_OPS[t.value] || t.value === 'true' || t.value === 'false') {
        throw new ExprError('Each effect must start with a variable name, like: gold += 5', t.pos);
      }
      this.i++;
      const op = this.takeOp('=', '+=', '-=', '*=', '/=') as Assignment['op'] | null;
      if (!op)
        throw new ExprError(`Expected "=", "+=", "-=", "*=" or "/=" after ${t.value}`, this.peek().pos);
      out.push({ name: t.value, op, value: this.expression(), pos: t.pos });
      if (!this.atEnd() && !this.takeOp(';')) {
        throw new ExprError('Separate effects with ";" or a new line', this.peek().pos);
      }
    }
    return out;
  }
}

// Parsing the same condition every render would be wasteful; keep a small LRU.
const cache = new Map<string, Node | ExprError>();
const CACHE_MAX = 500;

export function parseCondition(src: string): Node | null {
  const trimmed = src.trim();
  if (!trimmed) return null;
  const hit = cache.get(trimmed);
  if (hit) {
    if (hit instanceof ExprError) throw hit;
    return hit;
  }
  let result: Node | ExprError;
  try {
    const p = new Parser(tokenize(trimmed));
    const node = p.expression();
    if (!p.atEnd()) throw new ExprError('Unexpected text after the expression', p.position());
    result = node;
  } catch (e) {
    if (!(e instanceof ExprError)) throw e;
    result = e;
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(trimmed, result);
  if (result instanceof ExprError) throw result;
  return result;
}

export function parseEffects(src: string): Assignment[] {
  if (!src.trim()) return [];
  return new Parser(tokenize(src)).assignments();
}

// ---------------------------------------------------------------- evaluation
export type Vars = Readonly<Record<string, VarValue>>;

function typeName(v: VarValue): string {
  return typeof v;
}

export function evaluate(node: Node, vars: Vars): VarValue {
  switch (node.kind) {
    case 'lit':
      return node.value;
    case 'var': {
      if (!Object.prototype.hasOwnProperty.call(vars, node.name)) {
        throw new ExprError(`Unknown variable "${node.name}"`, node.pos);
      }
      return vars[node.name]!;
    }
    case 'unary': {
      const v = evaluate(node.arg, vars);
      if (node.op === '!') return !truthy(v);
      if (typeof v !== 'number') throw new ExprError(`Cannot negate a ${typeName(v)}`, 0);
      return -v;
    }
    case 'binary': {
      if (node.op === '&&') return truthy(evaluate(node.left, vars)) && truthy(evaluate(node.right, vars));
      if (node.op === '||') return truthy(evaluate(node.left, vars)) || truthy(evaluate(node.right, vars));
      const a = evaluate(node.left, vars);
      const b = evaluate(node.right, vars);
      switch (node.op) {
        case '==':
          return a === b;
        case '!=':
          return a !== b;
        case '<':
        case '<=':
        case '>':
        case '>=': {
          if (typeof a !== typeof b || typeof a === 'boolean') {
            throw new ExprError(`Cannot compare ${typeName(a)} with ${typeName(b)}`, node.pos);
          }
          const r = a < b ? -1 : a > b ? 1 : 0;
          return node.op === '<' ? r < 0 : node.op === '<=' ? r <= 0 : node.op === '>' ? r > 0 : r >= 0;
        }
        case '+':
          if (typeof a === 'string' || typeof b === 'string') return String(a) + String(b);
          return num(a, node.pos) + num(b, node.pos);
        case '-':
          return num(a, node.pos) - num(b, node.pos);
        case '*':
          return num(a, node.pos) * num(b, node.pos);
        case '/':
        case '%': {
          const d = num(b, node.pos);
          if (d === 0) throw new ExprError('Division by zero', node.pos);
          return node.op === '/' ? num(a, node.pos) / d : num(a, node.pos) % d;
        }
      }
      throw new ExprError(`Unknown operator ${node.op}`, node.pos);
    }
  }
}

function num(v: VarValue, pos: number): number {
  if (typeof v !== 'number') throw new ExprError(`Expected a number but got ${typeName(v)}`, pos);
  return v;
}

export function truthy(v: VarValue): boolean {
  return v !== false && v !== 0 && v !== '';
}

/** Evaluates a condition string. Empty conditions are always true. */
export function checkCondition(src: string, vars: Vars): boolean {
  const node = parseCondition(src);
  return node === null ? true : truthy(evaluate(node, vars));
}

/**
 * Applies effects and returns a NEW vars object (input is never mutated).
 * Values keep the declared type of the variable; assigning a string to a
 * number variable is an error rather than silent corruption.
 */
export function applyEffects(src: string, vars: Vars): Record<string, VarValue> {
  const out: Record<string, VarValue> = { ...vars };
  for (const a of parseEffects(src)) {
    if (!Object.prototype.hasOwnProperty.call(out, a.name)) {
      throw new ExprError(`Unknown variable "${a.name}" (declare it under Variables)`, a.pos);
    }
    const current = out[a.name]!;
    const rhs = evaluate(a.value, out);
    let next: VarValue;
    if (a.op === '=') next = rhs;
    else if (a.op === '+=' && (typeof current === 'string' || typeof rhs === 'string'))
      next = String(current) + String(rhs);
    else {
      const x = num(current, a.pos);
      const y = num(rhs, a.pos);
      if (a.op === '/=' && y === 0) throw new ExprError('Division by zero', a.pos);
      next = a.op === '+=' ? x + y : a.op === '-=' ? x - y : a.op === '*=' ? x * y : x / y;
    }
    if (typeof next !== typeof current) {
      throw new ExprError(`"${a.name}" is a ${typeName(current)} and cannot hold a ${typeName(next)}`, a.pos);
    }
    if (typeof next === 'number' && !Number.isFinite(next)) {
      throw new ExprError(`"${a.name}" would become an invalid number`, a.pos);
    }
    out[a.name] = next;
  }
  return out;
}

/** Variable names used by an AST (for validation). */
export function variablesIn(node: Node | null, acc = new Set<string>()): Set<string> {
  if (!node) return acc;
  if (node.kind === 'var') acc.add(node.name);
  else if (node.kind === 'unary') variablesIn(node.arg, acc);
  else if (node.kind === 'binary') {
    variablesIn(node.left, acc);
    variablesIn(node.right, acc);
  }
  return acc;
}

export interface ExprProblem {
  message: string;
  pos: number;
}

/** Static check: syntax errors and undeclared variables. Returns [] when valid. */
export function validateCondition(src: string, declared: ReadonlySet<string>): ExprProblem[] {
  try {
    const node = parseCondition(src);
    return [...variablesIn(node)]
      .filter((n) => !declared.has(n))
      .map((n) => ({ message: `Unknown variable "${n}"`, pos: 0 }));
  } catch (e) {
    if (e instanceof ExprError) return [{ message: e.message, pos: e.pos }];
    throw e;
  }
}

export function validateEffects(src: string, declared: ReadonlySet<string>): ExprProblem[] {
  try {
    const problems: ExprProblem[] = [];
    for (const a of parseEffects(src)) {
      if (!declared.has(a.name)) problems.push({ message: `Unknown variable "${a.name}"`, pos: a.pos });
      for (const n of variablesIn(a.value)) {
        if (!declared.has(n)) problems.push({ message: `Unknown variable "${n}"`, pos: a.pos });
      }
    }
    return problems;
  } catch (e) {
    if (e instanceof ExprError) return [{ message: e.message, pos: e.pos }];
    throw e;
  }
}

// ---------------------------------------------------------------- renaming
/**
 * Renames a variable inside condition/effect source while keeping the
 * author's formatting. Strings and word operators are never touched. Source
 * that does not tokenize (e.g. half-typed) falls back to a whole-word
 * replacement outside quotes.
 */
export function renameIdentifier(src: string, from: string, to: string): string {
  if (!src || from === to || !src.includes(from)) return src;
  try {
    const toks = tokenize(src);
    let out = '';
    let last = 0;
    for (const t of toks) {
      if (t.type === 'ident' && t.value === from) {
        out += src.slice(last, t.pos) + to;
        last = t.pos + from.length;
      }
    }
    return out + src.slice(last);
  } catch {
    // Strings (including an unterminated one at the end) are kept as they are.
    const parts = src.split(/("(?:[^"\\]|\\.)*(?:"|$)|'(?:[^'\\]|\\.)*(?:'|$))/);
    const re = new RegExp(`(?<![A-Za-z0-9_])${from}(?![A-Za-z0-9_])`, 'g');
    return parts.map((p, i) => (i % 2 === 1 ? p : p.replace(re, to))).join('');
  }
}

// ---------------------------------------------------------------- printing
const PREC: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 3,
  '<=': 3,
  '>': 3,
  '>=': 3,
  '+': 4,
  '-': 4,
  '*': 5,
  '/': 5,
  '%': 5,
};

/** Prints an AST back to source. `varPrefix` lets Twee/SugarCube export write `$gold`. */
export function printNode(node: Node, varPrefix = '', parentPrec = 0): string {
  switch (node.kind) {
    case 'lit':
      return typeof node.value === 'string' ? JSON.stringify(node.value) : String(node.value);
    case 'var':
      return varPrefix + node.name;
    case 'unary':
      return node.op + printNode(node.arg, varPrefix, 6);
    case 'binary': {
      const p = PREC[node.op] ?? 0;
      const s = `${printNode(node.left, varPrefix, p)} ${node.op} ${printNode(node.right, varPrefix, p + 1)}`;
      return p < parentPrec ? `(${s})` : s;
    }
  }
}
