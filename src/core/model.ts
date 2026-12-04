/**
 * Story data model.
 *
 * Every story is a single JSON document validated by the zod schemas below.
 * `schemaVersion` lets us migrate old files forward (see io/json.ts), so a
 * story saved by v0.1 keeps opening in later versions.
 */
import { z } from 'zod';

export const SCHEMA_VERSION = 1 as const;

export const RATINGS = ['general', 'teen', 'mature'] as const;
export type Rating = (typeof RATINGS)[number];

/** Presentation mode. Only `text` is implemented in v0.1; the others are reserved (see docs/ROADMAP.md). */
export const STORY_MODES = ['text', 'vn', 'hybrid'] as const;
export type StoryMode = (typeof STORY_MODES)[number];

export const VARIABLE_TYPES = ['number', 'boolean', 'string'] as const;

const id = z.string().min(1).max(64);

export const choiceSchema = z.object({
  id,
  label: z.string().max(500),
  /** Target passage id, or null when the author has not linked it yet. */
  target: id.nullable(),
  /** Optional condition in the Branchloom expression language, e.g. `gold >= 10 && hasKey`. */
  condition: z.string().max(1000).default(''),
  /** Optional effects, e.g. `gold -= 10; hasKey = true`. */
  effects: z.string().max(1000).default(''),
});
export type Choice = z.infer<typeof choiceSchema>;

export const passageSchema = z.object({
  id,
  title: z.string().max(200),
  body: z.string().max(200_000),
  /** Short recap used as compressed AI context for long paths. */
  summary: z.string().max(2000).default(''),
  notes: z.string().max(20_000).default(''),
  tags: z.array(z.string().max(60)).max(50).default([]),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }).default({ x: 0, y: 0 }),
  choices: z.array(choiceSchema).max(50).default([]),
  /** Marks an intentional ending, so it is not reported as a dead end. */
  ending: z.boolean().default(false),
});
export type Passage = z.infer<typeof passageSchema>;

export const variableSchema = z.object({
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,39}$/, 'Use letters, digits and _ (max 40)'),
  type: z.enum(VARIABLE_TYPES),
  initial: z.union([z.number().finite(), z.boolean(), z.string().max(500)]),
  description: z.string().max(500).default(''),
});
export type VariableDef = z.infer<typeof variableSchema>;
export type VarValue = number | boolean | string;

export const FIELD_KINDS = ['text', 'longtext', 'number', 'list'] as const;

export const templateFieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().min(1).max(60),
  kind: z.enum(FIELD_KINDS),
  placeholder: z.string().max(200).default(''),
});
export type TemplateField = z.infer<typeof templateFieldSchema>;

export const codexTemplateSchema = z.object({
  id,
  name: z.string().min(1).max(60),
  /** lucide icon name used by the UI; purely cosmetic. */
  icon: z.string().max(40).default('file-text'),
  fields: z.array(templateFieldSchema).max(40),
  builtIn: z.boolean().default(false),
});
export type CodexTemplate = z.infer<typeof codexTemplateSchema>;

export const codexEntrySchema = z.object({
  id,
  templateId: id,
  name: z.string().min(1).max(120),
  /** Extra trigger words. The entry name always counts as a trigger. */
  keywords: z.array(z.string().max(60)).max(30).default([]),
  fields: z.record(z.string(), z.string().max(20_000)).default({}),
  /** Always send this entry to the AI, even when it is not mentioned. */
  alwaysInclude: z.boolean().default(false),
});
export type CodexEntry = z.infer<typeof codexEntrySchema>;

export const POVS = ['first', 'second', 'third'] as const;
export const TENSES = ['past', 'present'] as const;

export const setupSchema = z.object({
  premise: z.string().max(5000).default(''),
  genre: z.string().max(120).default(''),
  style: z.string().max(5000).default(''),
  pov: z.enum(POVS).default('second'),
  tense: z.enum(TENSES).default('present'),
  /** Free-form instructions appended to every AI request for this story. */
  aiInstructions: z.string().max(5000).default(''),
});
export type StorySetup = z.infer<typeof setupSchema>;

export const storySchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  title: z.string().min(1).max(200),
  author: z.string().max(120).default(''),
  description: z.string().max(5000).default(''),
  rating: z.enum(RATINGS).default('general'),
  mode: z.enum(STORY_MODES).default('text'),
  tags: z.array(z.string().max(60)).max(50).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
  startPassageId: id.nullable(),
  passages: z.record(z.string(), passageSchema),
  variables: z.array(variableSchema).max(200).default([]),
  setup: setupSchema.default(() => setupSchema.parse({})),
  codex: z
    .object({
      templates: z.array(codexTemplateSchema).max(50).default([]),
      entries: z.record(z.string(), codexEntrySchema).default({}),
    })
    .default({ templates: [], entries: {} }),
});
export type Story = z.infer<typeof storySchema>;

/** Lightweight listing info for the library, stored next to each story. */
export interface StorySummary {
  id: string;
  title: string;
  rating: Rating;
  mode: StoryMode;
  updatedAt: string;
  passageCount: number;
  wordCount: number;
}

export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export function summarize(story: Story): StorySummary {
  const passages = Object.values(story.passages);
  return {
    id: story.id,
    title: story.title,
    rating: story.rating,
    mode: story.mode,
    updatedAt: story.updatedAt,
    passageCount: passages.length,
    wordCount: passages.reduce((n, p) => n + countWords(p.body), 0),
  };
}
