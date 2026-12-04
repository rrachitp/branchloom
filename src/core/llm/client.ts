/**
 * OpenAI-compatible chat client with streaming, cancellation, an idle
 * timeout, typed errors and fallback across providers.
 *
 * `fetchImpl` is injected: the desktop app passes Tauri's HTTP plugin fetch
 * (no CORS limits for local servers), tests pass a fake.
 */
import { SseParser } from './sse';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface Endpoint {
  providerId: string;
  name: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Called with each streamed text fragment. Enables streaming when set. */
  onToken?: (fragment: string) => void;
  /** Abort if no data arrives for this long (ms). */
  idleTimeoutMs?: number;
}

export interface ChatResult {
  text: string;
  providerId: string;
  model: string;
  finishReason: string | null;
}

export type LlmErrorKind =
  | 'aborted'
  | 'timeout'
  | 'auth'
  | 'not_found'
  | 'rate_limit'
  | 'server'
  | 'network'
  | 'bad_request'
  | 'bad_response'
  | 'config';

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly providerId?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
  /** Worth trying the next provider? */
  get retryable(): boolean {
    return (
      this.kind === 'rate_limit' ||
      this.kind === 'server' ||
      this.kind === 'network' ||
      this.kind === 'timeout'
    );
  }
}

const DEFAULT_IDLE_TIMEOUT = 90_000;

/**
 * Combines the caller's signal with an idle timer. `dispose` MUST be called
 * (done in a finally block) so timers and listeners never outlive a request.
 */
function linkSignal(outer: AbortSignal | undefined, idleMs: number) {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onOuterAbort = () => controller.abort();
  const reset = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, idleMs);
  };
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener('abort', onOuterAbort, { once: true });
  reset();
  return {
    signal: controller.signal,
    reset,
    timedOut: () => timedOut,
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer);
      outer?.removeEventListener('abort', onOuterAbort);
    },
  };
}

function headers(endpoint: Endpoint): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (endpoint.apiKey) h.Authorization = `Bearer ${endpoint.apiKey}`;
  if (endpoint.baseUrl.includes('openrouter.ai')) {
    h['HTTP-Referer'] = 'https://github.com/rrachitp/branchloom';
    h['X-Title'] = 'Branchloom';
  }
  return h;
}

async function errorFromResponse(res: Response, endpoint: Endpoint): Promise<LlmError> {
  let detail = '';
  try {
    const raw = (await res.text()).slice(0, 2000);
    try {
      const j = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
      detail = (typeof j.error === 'string' ? j.error : j.error?.message) ?? j.message ?? raw;
    } catch {
      detail = raw;
    }
  } catch {
    /* body unreadable - ignore */
  }
  detail = detail.replace(/\s+/g, ' ').trim().slice(0, 300);
  const who = endpoint.name;
  const s = res.status;
  if (s === 401 || s === 403)
    return new LlmError(
      'auth',
      `${who} rejected the API key (${s}). ${detail}`.trim(),
      endpoint.providerId,
      s,
    );
  if (s === 404)
    return new LlmError(
      'not_found',
      `${who} could not find that model or address (404). ${detail}`.trim(),
      endpoint.providerId,
      s,
    );
  if (s === 429)
    return new LlmError(
      'rate_limit',
      `${who} rate limit reached (429). ${detail}`.trim(),
      endpoint.providerId,
      s,
    );
  if (s >= 500)
    return new LlmError('server', `${who} server error (${s}). ${detail}`.trim(), endpoint.providerId, s);
  return new LlmError(
    'bad_request',
    `${who} refused the request (${s}). ${detail}`.trim(),
    endpoint.providerId,
    s,
  );
}

function fragmentOf(payload: unknown): { text: string; finish: string | null } {
  const choice = (
    payload as { choices?: { delta?: { content?: unknown }; text?: unknown; finish_reason?: unknown }[] }
  )?.choices?.[0];
  const content = choice?.delta?.content ?? choice?.text;
  return {
    text: typeof content === 'string' ? content : '',
    finish: typeof choice?.finish_reason === 'string' ? choice.finish_reason : null,
  };
}

export async function chat(endpoint: Endpoint, req: ChatRequest, fetchImpl: FetchLike): Promise<ChatResult> {
  if (!endpoint.model.trim()) {
    throw new LlmError('config', `Choose a model for ${endpoint.name} in Settings.`, endpoint.providerId);
  }
  const stream = Boolean(req.onToken);
  const link = linkSignal(req.signal, req.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT);
  const fail = (e: unknown): never => {
    if (e instanceof LlmError) throw e;
    if (req.signal?.aborted) throw new LlmError('aborted', 'Cancelled.', endpoint.providerId);
    if (link.timedOut())
      throw new LlmError('timeout', `${endpoint.name} stopped responding.`, endpoint.providerId);
    const msg = e instanceof Error ? e.message : String(e);
    throw new LlmError(
      'network',
      `Could not reach ${endpoint.name} at ${endpoint.baseUrl}. ${msg}`.trim(),
      endpoint.providerId,
    );
  };
  try {
    let res: Response;
    try {
      res = await fetchImpl(`${endpoint.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: headers(endpoint),
        signal: link.signal,
        body: JSON.stringify({
          model: endpoint.model,
          messages: req.messages,
          temperature: req.temperature ?? 0.8,
          max_tokens: req.maxTokens ?? 700,
          stream,
        }),
      });
    } catch (e) {
      return fail(e);
    }
    link.reset();
    if (!res.ok) throw await errorFromResponse(res, endpoint);

    const isSse = (res.headers.get('content-type') ?? '').includes('text/event-stream');
    if (!stream || !isSse || !res.body) {
      let json: unknown;
      try {
        const raw = await res.text();
        json = isSse ? lastJsonFromSse(raw) : JSON.parse(raw);
      } catch (e) {
        if (link.signal.aborted) return fail(e);
        throw new LlmError(
          'bad_response',
          `${endpoint.name} sent a reply that is not valid JSON.`,
          endpoint.providerId,
        );
      }
      const choice = (json as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] })
        ?.choices?.[0];
      const text = typeof choice?.message?.content === 'string' ? choice.message.content : '';
      if (!text)
        throw new LlmError('bad_response', `${endpoint.name} returned an empty reply.`, endpoint.providerId);
      req.onToken?.(text);
      return {
        text,
        providerId: endpoint.providerId,
        model: endpoint.model,
        finishReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : null,
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SseParser();
    let text = '';
    let finish: string | null = null;
    const handle = (payloads: string[]): boolean => {
      for (const data of payloads) {
        if (data.trim() === '[DONE]') return true;
        let json: unknown;
        try {
          json = JSON.parse(data);
        } catch {
          continue; // ignore malformed keep-alive fragments
        }
        const err = (json as { error?: { message?: string } }).error;
        if (err)
          throw new LlmError(
            'server',
            `${endpoint.name}: ${err.message ?? 'stream error'}`,
            endpoint.providerId,
          );
        const f = fragmentOf(json);
        if (f.text) {
          text += f.text;
          req.onToken?.(f.text);
        }
        if (f.finish) finish = f.finish;
      }
      return false;
    };
    try {
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (e) {
          return fail(e);
        }
        if (chunk.done) break;
        link.reset();
        if (handle(parser.push(decoder.decode(chunk.value, { stream: true })))) break;
      }
      handle(parser.push(decoder.decode()));
      handle(parser.end());
    } finally {
      reader.cancel().catch(() => undefined);
    }
    if (req.signal?.aborted) throw new LlmError('aborted', 'Cancelled.', endpoint.providerId);
    if (!text)
      throw new LlmError('bad_response', `${endpoint.name} returned an empty reply.`, endpoint.providerId);
    return { text, providerId: endpoint.providerId, model: endpoint.model, finishReason: finish };
  } finally {
    link.dispose();
  }
}

/** For servers that answer a stream request with a complete SSE body at once. */
function lastJsonFromSse(raw: string): unknown {
  const parser = new SseParser();
  let text = '';
  let finish: string | null = null;
  for (const data of [...parser.push(raw), ...parser.end()]) {
    if (data.trim() === '[DONE]') break;
    const f = fragmentOf(JSON.parse(data));
    text += f.text;
    if (f.finish) finish = f.finish;
  }
  return { choices: [{ message: { content: text }, finish_reason: finish }] };
}

export interface FallbackResult extends ChatResult {
  /** Providers that failed before the one that answered. */
  skipped: { providerId: string; name: string; error: string }[];
}

/**
 * Tries endpoints in order. Moves on only for retryable failures (rate limit,
 * server error, network, timeout) and only if nothing was streamed yet, so
 * the user never sees two answers spliced together.
 */
export async function chatWithFallback(
  endpoints: Endpoint[],
  req: ChatRequest,
  fetchImpl: FetchLike,
): Promise<FallbackResult> {
  if (endpoints.length === 0) {
    throw new LlmError('config', 'No AI provider is enabled. Add one in Settings → AI providers.');
  }
  const skipped: FallbackResult['skipped'] = [];
  for (let i = 0; i < endpoints.length; i++) {
    const ep = endpoints[i]!;
    let streamed = false;
    try {
      const result = await chat(
        ep,
        { ...req, onToken: req.onToken ? (t) => ((streamed = true), req.onToken!(t)) : undefined },
        fetchImpl,
      );
      return { ...result, skipped };
    } catch (e) {
      const err = e instanceof LlmError ? e : new LlmError('network', String(e), ep.providerId);
      const last = i === endpoints.length - 1;
      if (!err.retryable || streamed || last || req.signal?.aborted) {
        if (skipped.length && err.kind !== 'aborted') {
          err.message += ` (also tried: ${skipped.map((s) => s.name).join(', ')})`;
        }
        throw err;
      }
      skipped.push({ providerId: ep.providerId, name: ep.name, error: err.message });
    }
  }
  /* c8 ignore next */
  throw new LlmError('config', 'No provider answered.');
}

/** Lists model ids from GET {base}/models. */
export async function listModels(
  endpoint: Omit<Endpoint, 'model'>,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<string[]> {
  const link = linkSignal(signal, 20_000);
  try {
    let res: Response;
    try {
      res = await fetchImpl(`${endpoint.baseUrl}/models`, {
        headers: headers({ ...endpoint, model: '' }),
        signal: link.signal,
      });
    } catch (e) {
      if (signal?.aborted) throw new LlmError('aborted', 'Cancelled.', endpoint.providerId);
      if (link.timedOut())
        throw new LlmError('timeout', `${endpoint.name} did not answer in time.`, endpoint.providerId);
      throw new LlmError(
        'network',
        `Could not reach ${endpoint.name} at ${endpoint.baseUrl}. ${e instanceof Error ? e.message : ''}`.trim(),
        endpoint.providerId,
      );
    }
    if (!res.ok) throw await errorFromResponse(res, { ...endpoint, model: '' });
    let json: { data?: { id?: unknown }[]; models?: { name?: unknown }[] };
    try {
      json = (await res.json()) as typeof json;
    } catch {
      throw new LlmError(
        'bad_response',
        `${endpoint.name} sent an unexpected model list.`,
        endpoint.providerId,
      );
    }
    const ids = [...(json.data ?? []).map((m) => m.id), ...(json.models ?? []).map((m) => m.name)].filter(
      (x): x is string => typeof x === 'string' && x.length > 0,
    );
    return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
  } finally {
    link.dispose();
  }
}

/** Removes <think>…</think> blocks that reasoning models (DeepSeek R1, Qwen3…) emit. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '') // opening tag lost (some servers strip it)
    .replace(/<think>[\s\S]*$/i, '') // unterminated block at the end
    .trim();
}
