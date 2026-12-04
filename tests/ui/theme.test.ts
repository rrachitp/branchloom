import { describe, expect, it } from 'vitest';
import {
  ACCENT_PRESETS,
  buildScheme,
  contrastRatio,
  DEFAULT_ACCENT,
  hexToOklch,
  isHexColor,
  oklchToHex,
  schemeToCssVars,
  toneToL,
} from '../../src/ui/theme/color';

describe('colour maths', () => {
  it.each(['#7c3aed', '#2563eb', '#16a34a', '#000000', '#ffffff', '#64748b'])(
    'round-trips %s through OKLCH',
    (hex) => {
      const [L, C, h] = hexToOklch(hex);
      expect(oklchToHex(L, C, h)).toBe(hex);
    },
  );

  it('pulls out-of-gamut colours back into sRGB', () => {
    expect(oklchToHex(0.7, 0.5, 140)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('maps tones monotonically', () => {
    expect(toneToL(0)).toBe(0);
    expect(toneToL(100)).toBe(1);
    expect(toneToL(5)).toBeLessThan(toneToL(40));
    expect(toneToL(40)).toBeLessThan(toneToL(90));
  });

  it('validates hex colours', () => {
    expect(isHexColor('#AbC123')).toBe(true);
    expect(isHexColor('red')).toBe(false);
    expect(isHexColor('#abc')).toBe(false);
  });
});

describe('schemes', () => {
  it('has 12 presets', () => expect(Object.keys(ACCENT_PRESETS)).toHaveLength(12));

  it.each(Object.entries(ACCENT_PRESETS))(
    '%s keeps readable text contrast (WCAG AA) in light and dark',
    (_n, seed) => {
      for (const dark of [false, true]) {
        const s = buildScheme(seed, dark);
        expect(contrastRatio(s.onSurface, s.surface)).toBeGreaterThanOrEqual(7);
        expect(contrastRatio(s.onSurfaceVariant, s.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(s.onPrimary, s.primary)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(s.onPrimaryContainer, s.primaryContainer)).toBeGreaterThanOrEqual(4.5);
        expect(s.series).toHaveLength(6);
      }
    },
  );

  it('dark surfaces are darker than light surfaces', () => {
    const light = buildScheme(DEFAULT_ACCENT, false);
    const dark = buildScheme(DEFAULT_ACCENT, true);
    expect(contrastRatio(dark.surface, '#000000')).toBeLessThan(contrastRatio(light.surface, '#000000'));
  });

  it('falls back to the default accent for invalid seeds', () => {
    expect(buildScheme('nonsense', false).seed).toBe(DEFAULT_ACCENT);
  });

  it('exports CSS variables', () => {
    const vars = schemeToCssVars(buildScheme('#2563EB', false));
    expect(vars['--md-primary']).toMatch(/^#/);
    expect(vars['--md-on-surface-variant']).toMatch(/^#/);
    expect(vars['--md-series-5']).toMatch(/^#/);
    expect(vars['--md-seed']).toBeUndefined();
  });
});
