import { describe, expect, it } from 'vitest';
import {
  applyEffects,
  checkCondition,
  evaluate,
  ExprError,
  parseCondition,
  parseEffects,
  printNode,
  validateCondition,
  validateEffects,
} from '../../src/core/expr';

const vars = { gold: 10, hasKey: false, name: 'Ann', trust: 2 };

describe('conditions', () => {
  it.each([
    ['', true],
    ['   ', true],
    ['gold >= 10', true],
    ['gold > 10', false],
    ['gold == 10 && !hasKey', true],
    ['hasKey || name == "Ann"', true],
    ["name == 'Bob'", false],
    ['not hasKey and gold < 20', true],
    ['gold - 5 * 2 == 0', true],
    ['(gold - 5) * 2 == 10', true],
    ['gold % 3 == 1', true],
    ['-gold < 0', true],
    ['trust != 2 or gold / 2 == 5', true],
    ['name + "!" == "Ann!"', true],
    ['gold', true],
    ['hasKey', false],
    ['true', true],
    ['1.5e1 == 15', true],
    ['.5 < 1', true],
  ])('%s -> %s', (src, expected) => {
    expect(checkCondition(src, vars)).toBe(expected);
  });

  it('respects precedence: && binds tighter than ||', () => {
    expect(checkCondition('true || false && false', vars)).toBe(true);
    expect(checkCondition('(true || false) && false', vars)).toBe(false);
  });

  it('short-circuits so the right side is not evaluated', () => {
    expect(checkCondition('hasKey && missing > 1', vars)).toBe(false);
    expect(checkCondition('gold > 1 || missing', vars)).toBe(true);
  });

  it.each([
    ['gold >=', 'ended unexpectedly'],
    ['gold > > 1', 'Unexpected'],
    ['(gold > 1', 'Expected ")"'],
    ['"open', 'Unterminated string'],
    ['gold # 1', 'Unexpected character'],
    ['1 < gold < 20', 'Chained comparisons'],
    ['gold 1', 'Unexpected text'],
  ])('rejects %s', (src, msg) => {
    expect(() => parseCondition(src)).toThrow(msg);
  });

  it('reports unknown variables at evaluation time', () => {
    expect(() => checkCondition('missing > 1', vars)).toThrow(/Unknown variable "missing"/);
  });

  it('does not treat prototype properties as variables', () => {
    expect(() => checkCondition('constructor', vars)).toThrow(ExprError);
    expect(() => checkCondition('toString', {})).toThrow(ExprError);
  });

  it('refuses type-mixing comparisons and arithmetic', () => {
    expect(() => checkCondition('name > 3', vars)).toThrow(/Cannot compare/);
    expect(() => checkCondition('hasKey < true', vars)).toThrow(/Cannot compare/);
    expect(() => checkCondition('gold - name == 1', vars)).toThrow(/Expected a number/);
    expect(() => checkCondition('-name', vars)).toThrow(/Cannot negate/);
  });

  it('errors on division by zero instead of producing Infinity', () => {
    expect(() => checkCondition('gold / 0 > 1', vars)).toThrow(/Division by zero/);
    expect(() => checkCondition('gold % 0 > 1', vars)).toThrow(/Division by zero/);
  });

  it('limits length and nesting so hostile files cannot hang the app', () => {
    expect(() => parseCondition('1 + '.repeat(400) + '1')).toThrow(/too long/);
    expect(() => parseCondition('('.repeat(200) + '1' + ')'.repeat(200))).toThrow(/nested too deeply/);
    expect(() => parseCondition('!'.repeat(200) + 'true')).toThrow(/nested too deeply/);
  });

  it('caches parsed conditions and the cached error', () => {
    const a = parseCondition('gold > 1');
    expect(parseCondition('gold > 1')).toBe(a);
    expect(() => parseCondition('gold >')).toThrow();
    expect(() => parseCondition('gold >')).toThrow();
  });

  it('string escapes work', () => {
    const node = parseCondition('"a\\"b\\nc"');
    expect(evaluate(node!, {})).toBe('a"b\nc');
  });
});

describe('effects', () => {
  it('applies assignments in order and does not mutate input', () => {
    const input = { ...vars };
    const out = applyEffects('gold -= 3; hasKey = true\ntrust *= 2; name += " Smith"', input);
    expect(out).toEqual({ gold: 7, hasKey: true, name: 'Ann Smith', trust: 4 });
    expect(input).toEqual(vars);
  });

  it('later effects see earlier results', () => {
    expect(applyEffects('gold = 1; trust = gold + 1', vars).trust).toBe(2);
  });

  it('allows empty effects and stray separators', () => {
    expect(applyEffects('', vars)).toEqual(vars);
    expect(applyEffects(';; gold += 1 ;', vars).gold).toBe(11);
  });

  it.each([
    ['missing = 1', /Unknown variable "missing"/],
    ['gold = "rich"', /is a number and cannot hold a string/],
    ['hasKey += 1', /Expected a number/],
    ['gold /= 0', /Division by zero/],
    ['gold = 1e308 * 10', /invalid number/],
  ])('rejects %s', (src, msg) => {
    expect(() => applyEffects(src, vars)).toThrow(msg);
  });

  it.each([
    ['gold', /Expected "="/],
    ['5 = gold', /must start with a variable/],
    ['true = 1', /must start with a variable/],
    ['gold = 1 trust = 2', /Separate effects/],
  ])('syntax error in %s', (src, msg) => {
    expect(() => parseEffects(src)).toThrow(msg);
  });
});

describe('validation', () => {
  const declared = new Set(['gold', 'hasKey']);
  it('returns no problems for valid input', () => {
    expect(validateCondition('gold > 1 && !hasKey', declared)).toEqual([]);
    expect(validateEffects('gold += 1; hasKey = gold > 3', declared)).toEqual([]);
  });
  it('flags undeclared variables and syntax errors', () => {
    expect(validateCondition('mana > 1', declared)[0]!.message).toMatch(/Unknown variable "mana"/);
    expect(validateCondition('gold >', declared)[0]!.message).toMatch(/ended unexpectedly/);
    expect(validateEffects('mana = 1', declared)).toHaveLength(1);
    expect(validateEffects('gold = mana', declared)[0]!.message).toMatch(/mana/);
    expect(validateEffects('gold', declared)).toHaveLength(1);
  });
});

describe('printing', () => {
  it.each([
    ['gold >= 10 && !hasKey', '$gold >= 10 && !$hasKey'],
    ['(gold - 5) * 2 == 10', '($gold - 5) * 2 == 10'],
    ['gold - (5 - 2) > 0', '$gold - (5 - 2) > 0'],
    ['name == "A\\"nn"', '$name == "A\\"nn"'],
    ['a || b && c', '$a || $b && $c'],
    ['(a || b) && c', '($a || $b) && $c'],
  ])('%s', (src, expected) => {
    expect(printNode(parseCondition(src)!, '$')).toBe(expected);
  });

  it('round-trips through the parser with the same meaning', () => {
    const src = '(gold - 5) * 2 >= trust && !(hasKey || name == "x")';
    const printed = printNode(parseCondition(src)!);
    expect(checkCondition(printed, vars)).toBe(checkCondition(src, vars));
  });
});
