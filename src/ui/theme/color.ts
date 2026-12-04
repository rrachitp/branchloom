/**
 * Material You style dynamic colour, ported from rrachitp/ragdesk
 * (src/ragdesk/ui/kit/theme.py) so every rrachitp app shares one look.
 *
 * One seed colour -> OKLCH -> tonal palettes -> Material 3 colour roles.
 */
export const ACCENT_PRESETS: Readonly<Record<string, string>> = {
  Ocean: '#2563EB',
  Sky: '#0EA5E9',
  Teal: '#0D9488',
  Forest: '#16A34A',
  Lime: '#65A30D',
  Amber: '#D97706',
  Coral: '#EA580C',
  Crimson: '#DC2626',
  Rose: '#DB2777',
  Violet: '#7C3AED',
  Indigo: '#4F46E5',
  Graphite: '#64748B',
};
export const DEFAULT_ACCENT = '#7C3AED';

export function isHexColor(s: unknown): s is string {
  return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
}

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => srgbToLinear(v / 255)) as [
    number,
    number,
    number,
  ];
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const [l_, m_, s_] = [l, m, s].map(Math.cbrt) as [number, number, number];
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const h = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return [L, Math.hypot(A, B), h];
}

function oklchToLinear(L: number, C: number, h: number): [number, number, number] {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLCH -> #rrggbb, reducing chroma until the colour fits in sRGB. */
export function oklchToHex(L: number, C: number, h: number): string {
  let rgb = oklchToLinear(L, C, h);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(L, mid, h))) lo = mid;
      else hi = mid;
    }
    rgb = oklchToLinear(L, lo, h);
  }
  return (
    '#' +
    rgb
      .map((v) => Math.round(Math.max(0, Math.min(1, linearToSrgb(Math.max(0, Math.min(1, v))))) * 255))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/** Material "tone" (CIELAB L*, 0-100) -> OKLab L. */
export function toneToL(tone: number): number {
  if (tone <= 0) return 0;
  if (tone >= 100) return 1;
  return tone > 8 ? (tone + 16) / 116 : (tone * (24 / 116)) / 8;
}

export function tone(hue: number, chroma: number, t: number): string {
  const taper = t >= 20 && t <= 85 ? 1 : 0.65;
  return oklchToHex(toneToL(t), chroma * taper, hue);
}

export interface Scheme {
  dark: boolean;
  seed: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  secondaryContainer: string;
  onSecondaryContainer: string;
  tertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;
  surface: string;
  surfaceLowest: string;
  surfaceLow: string;
  surfaceContainer: string;
  surfaceHigh: string;
  surfaceHighest: string;
  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  outlineVariant: string;
  error: string;
  errorContainer: string;
  onErrorContainer: string;
  success: string;
  successContainer: string;
  warning: string;
  warningContainer: string;
  inverseSurface: string;
  inverseOnSurface: string;
  scrim: string;
  series: string[];
}

export function buildScheme(seed: string, dark: boolean): Scheme {
  const safeSeed = isHexColor(seed) ? seed : DEFAULT_ACCENT;
  const [, C, h] = hexToOklch(safeSeed);
  const cp = C < 0.03 ? 0.045 : Math.min(Math.max(C, 0.1), 0.2);
  const P = (t: number) => tone(h, cp, t);
  const S = (t: number) => tone(h, cp * 0.33, t);
  const T = (t: number) => tone((h + 60) % 360, cp * 0.8, t);
  const N = (t: number) => tone(h, Math.min(0.012, cp * 0.1), t);
  const NV = (t: number) => tone(h, Math.min(0.025, cp * 0.2), t);
  const E = (t: number) => tone(25, 0.19, t);
  const G = (t: number) => tone(150, 0.14, t);
  const W = (t: number) => tone(75, 0.15, t);
  const st = dark ? 72 : 52;
  const series = [P(st), ...[150, 60, 210, 285, 105].map((d) => tone((h + d) % 360, 0.15, st))];
  if (dark) {
    return {
      dark,
      seed: safeSeed,
      primary: P(80),
      onPrimary: P(20),
      primaryContainer: P(30),
      onPrimaryContainer: P(90),
      secondaryContainer: S(30),
      onSecondaryContainer: S(90),
      tertiary: T(80),
      tertiaryContainer: T(30),
      onTertiaryContainer: T(90),
      surface: N(6),
      surfaceLowest: N(4),
      surfaceLow: N(10),
      surfaceContainer: N(12),
      surfaceHigh: N(17),
      surfaceHighest: N(22),
      onSurface: N(90),
      onSurfaceVariant: NV(80),
      outline: NV(60),
      outlineVariant: NV(30),
      error: E(80),
      errorContainer: E(30),
      onErrorContainer: E(90),
      success: G(80),
      successContainer: G(30),
      warning: W(80),
      warningContainer: W(30),
      inverseSurface: N(90),
      inverseOnSurface: N(20),
      scrim: '#000000',
      series,
    };
  }
  return {
    dark,
    seed: safeSeed,
    primary: P(40),
    onPrimary: '#ffffff',
    primaryContainer: P(90),
    onPrimaryContainer: P(10),
    secondaryContainer: S(90),
    onSecondaryContainer: S(10),
    tertiary: T(40),
    tertiaryContainer: T(90),
    onTertiaryContainer: T(10),
    surface: N(98),
    surfaceLowest: '#ffffff',
    surfaceLow: N(96),
    surfaceContainer: N(94),
    surfaceHigh: N(92),
    surfaceHighest: N(90),
    onSurface: N(10),
    onSurfaceVariant: NV(30),
    outline: NV(50),
    outlineVariant: NV(80),
    error: E(40),
    errorContainer: E(90),
    onErrorContainer: E(10),
    success: G(40),
    successContainer: G(90),
    warning: W(40),
    warningContainer: W(90),
    inverseSurface: N(20),
    inverseOnSurface: N(95),
    scrim: '#000000',
    series,
  };
}

/** WCAG relative luminance contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => srgbToLinear(v / 255)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** CSS custom properties (`--md-primary` etc.) for a scheme. */
export function schemeToCssVars(s: Scheme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(s)) {
    if (typeof v !== 'string' || k === 'seed') continue;
    vars[`--md-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = v;
  }
  s.series.forEach((c, i) => (vars[`--md-series-${i}`] = c));
  return vars;
}
