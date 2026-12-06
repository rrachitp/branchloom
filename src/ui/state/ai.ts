/**
 * Glue between the UI and the core AI client: turns settings + stored keys
 * into endpoints, runs a prompt with fallback, and cleans the result.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  chatWithFallback,
  LlmError,
  stripThinking,
  type Endpoint,
  type FallbackResult,
} from '../../core/llm/client';
import { normalizeBaseUrl, PRESETS } from '../../core/llm/providers';
import type { Story } from '../../core/model';
import { buildPrompt, type AiAction, type BuiltPrompt, type ContextReport } from '../../core/prompt';
import type { Platform } from '../../platform/platform';
import type { Settings } from './settings';
import { useApp } from './store';

export type AiTask = 'prose' | 'quick';

/** Which provider route an action uses (W2): long writing vs short helper tasks. */
export const TASK_OF: Readonly<Record<AiAction['kind'], AiTask>> = {
  continue: 'prose',
  'write-for-choice': 'prose',
  rewrite: 'prose',
  bridge: 'prose',
  'suggest-choices': 'quick',
  summarize: 'quick',
  'flesh-out': 'quick',
};

/**
 * Enabled providers with a model, in priority order, with their keys loaded.
 * With a task, the provider routed to that task (Settings → Which model does
 * what) is tried first; the others stay as fallbacks.
 */
export async function endpointsFrom(
  settings: Settings,
  platform: Platform,
  task?: AiTask,
): Promise<Endpoint[]> {
  const out: Endpoint[] = [];
  for (const p of settings.ai.providers) {
    if (!p.enabled || !p.model.trim()) continue;
    let apiKey: string | undefined;
    if (PRESETS[p.kind].needsKey || p.kind === 'custom') {
      try {
        apiKey = (await platform.secrets.get(p.id)) ?? undefined;
      } catch {
        apiKey = undefined;
      }
      if (PRESETS[p.kind].needsKey && !apiKey) continue;
    }
    out.push({
      providerId: p.id,
      name: p.name,
      baseUrl: normalizeBaseUrl(p.baseUrl),
      model: p.model.trim(),
      apiKey,
    });
  }
  const preferred = task ? settings.ai.routing[task] : '';
  const i = preferred ? out.findIndex((e) => e.providerId === preferred) : -1;
  if (i > 0) out.unshift(...out.splice(i, 1));
  return out;
}

export function promptOptionsFrom(settings: Settings) {
  return {
    budgetTokens: settings.ai.budgetTokens,
    recentFull: settings.ai.recentFull,
    targetWords: settings.ai.targetWords,
  };
}

/**
 * One non-streaming request with routing, fallback and <think> stripping.
 * Used by Grow branch, which runs many short requests in sequence.
 */
export async function completePrompt(
  prompt: BuiltPrompt,
  task: AiTask,
  signal?: AbortSignal,
): Promise<string> {
  const { platform, settings } = useApp.getState();
  if (!platform) throw new Error('The app is still starting.');
  const endpoints = await endpointsFrom(settings, platform, task);
  const result = await chatWithFallback(
    endpoints,
    {
      messages: prompt.messages,
      maxTokens: prompt.maxTokens,
      temperature: task === 'quick' ? prompt.temperature : settings.ai.temperature,
      signal,
    },
    platform.fetch,
  );
  return stripThinking(result.text);
}

export function friendlyAiError(e: unknown): string {
  if (e instanceof LlmError) {
    if (e.kind === 'config' && /No AI provider/.test(e.message)) {
      return 'No AI provider is ready. Open Settings → AI providers, enable one, choose a model (and add a key for cloud providers).';
    }
    if (e.kind === 'network' && /localhost|127\.0\.0\.1/.test(e.message)) {
      return `${e.message} Is the local server running?`;
    }
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export interface AiRun {
  text: string;
  result: FallbackResult | null;
  report: ContextReport | null;
  error: string | null;
  running: boolean;
}

const IDLE: AiRun = { text: '', result: null, report: null, error: null, running: false };

/**
 * React hook that runs one AI action at a time. Starting a new run cancels
 * the previous one, and unmounting cancels any run in flight (no leaks, no
 * state updates on unmounted components).
 */
export function useAiRunner() {
  const [run, setRun] = useState<AiRun>(IDLE);
  const ctrl = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      ctrl.current?.abort();
      ctrl.current = null;
    };
  }, []);

  const start = useCallback(async (story: Story, action: AiAction): Promise<string | null> => {
    ctrl.current?.abort();
    const controller = new AbortController();
    ctrl.current = controller;
    const { platform, settings } = useApp.getState();
    if (!platform) return null;
    let text = '';
    let prompt;
    try {
      prompt = buildPrompt(story, action, promptOptionsFrom(settings), settings.ai.templates);
    } catch (e) {
      setRun({ ...IDLE, error: friendlyAiError(e) });
      return null;
    }
    setRun({ ...IDLE, running: true, report: prompt.report });
    // Batch streamed tokens into at most ~20 renders per second.
    let pending = false;
    const flush = () => {
      pending = false;
      if (mounted.current && ctrl.current === controller) setRun((r) => ({ ...r, text }));
    };
    try {
      const endpoints = await endpointsFrom(settings, platform, TASK_OF[action.kind]);
      const result = await chatWithFallback(
        endpoints,
        {
          messages: prompt.messages,
          maxTokens: prompt.maxTokens,
          temperature: action.kind === 'summarize' ? prompt.temperature : settings.ai.temperature,
          signal: controller.signal,
          onToken: (t) => {
            text += t;
            if (!pending) {
              pending = true;
              setTimeout(flush, 50);
            }
          },
        },
        platform.fetch,
      );
      const clean = stripThinking(result.text);
      if (mounted.current && ctrl.current === controller) {
        setRun({ text: clean, result, report: prompt.report, error: null, running: false });
      }
      return clean;
    } catch (e) {
      if (mounted.current && ctrl.current === controller) {
        const aborted = e instanceof LlmError && e.kind === 'aborted';
        setRun({
          text: stripThinking(text),
          result: null,
          report: prompt.report,
          error: aborted ? null : friendlyAiError(e),
          running: false,
        });
      }
      return null;
    } finally {
      if (ctrl.current === controller) ctrl.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    ctrl.current?.abort();
  }, []);

  const clear = useCallback(() => {
    ctrl.current?.abort();
    setRun(IDLE);
  }, []);

  return { run, start, cancel, clear };
}
