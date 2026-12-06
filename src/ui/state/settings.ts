/**
 * App settings, validated with zod so a hand-edited or corrupt settings.json
 * can never crash the app: anything invalid falls back to defaults.
 */
import { z } from 'zod';
import { newId } from '../../core/ids';
import { PRESETS, PROVIDER_KINDS, type ProviderConfig, type ProviderKind } from '../../core/llm/providers';
import { DEFAULT_ACCENT, isHexColor } from '../theme/color';

export const THEME_MODES = ['system', 'light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

const providerSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  kind: z.enum(PROVIDER_KINDS),
  name: z.string().min(1).max(60),
  baseUrl: z.string().max(500),
  model: z.string().max(200).default(''),
  enabled: z.boolean().default(true),
});

export const settingsSchema = z.object({
  version: z.literal(1).default(1),
  theme: z
    .object({
      mode: z.enum(THEME_MODES).catch('system'),
      accent: z.string().refine(isHexColor).catch(DEFAULT_ACCENT),
      useWindowsAccent: z.boolean().catch(false),
    })
    .catch({ mode: 'system', accent: DEFAULT_ACCENT, useWindowsAccent: false }),
  ai: z
    .object({
      /** Tried in order; later providers are fallbacks. */
      providers: z.array(providerSchema).max(20).catch([]),
      temperature: z.number().min(0).max(2).catch(0.8),
      targetWords: z.number().int().min(30).max(2000).catch(220),
      budgetTokens: z.number().int().min(500).max(100_000).catch(5000),
      recentFull: z.number().int().min(0).max(10).catch(2),
      /** W2: provider tried first for each kind of task ('' = normal order). */
      routing: z
        .object({ prose: z.string().max(64).catch(''), quick: z.string().max(64).catch('') })
        .catch({ prose: '', quick: '' }),
      /** W3: custom prompt templates by key; missing or blank = built-in default. */
      templates: z.record(z.string(), z.string().max(8000)).catch({}),
      /** W1: last Grow branch settings. */
      grow: z
        .object({
          depth: z.number().int().min(1).max(3).catch(2),
          breadth: z.number().int().min(1).max(4).catch(2),
          maxPassages: z.number().int().min(1).max(20).catch(6),
        })
        .catch({ depth: 2, breadth: 2, maxPassages: 6 }),
    })
    .catch(() => defaultAi()),
  updates: z
    .object({ checkOnStart: z.boolean().catch(true), lastChecked: z.string().optional().catch(undefined) })
    .catch({ checkOnStart: true }),
  /** Hides conditions/effects and advanced options until the author asks for them. */
  advancedMode: z.boolean().catch(false),
  /** The user confirmed they are 18+ before choosing the Mature rating. */
  matureConfirmed: z.boolean().catch(false),
});
export type Settings = z.infer<typeof settingsSchema>;

export function createProvider(kind: ProviderKind): ProviderConfig {
  const p = PRESETS[kind];
  return { id: newId('prov_'), kind, name: p.name, baseUrl: p.baseUrl, model: '', enabled: true };
}

function defaultAi(): Settings['ai'] {
  return {
    providers: [{ ...createProvider('ollama'), id: 'prov_ollama' }],
    temperature: 0.8,
    targetWords: 220,
    budgetTokens: 5000,
    recentFull: 2,
    routing: { prose: '', quick: '' },
    templates: {},
    grow: { depth: 2, breadth: 2, maxPassages: 6 },
  };
}

export function defaultSettings(): Settings {
  return {
    version: 1,
    theme: { mode: 'system', accent: DEFAULT_ACCENT, useWindowsAccent: false },
    ai: defaultAi(),
    updates: { checkOnStart: true },
    advancedMode: false,
    matureConfirmed: false,
  };
}

export function parseSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return defaultSettings();
  const result = settingsSchema.safeParse(raw);
  return result.success ? result.data : defaultSettings();
}
