import type { FetchLike } from '../../src/core/llm/client';

/** Builds a streaming SSE Response from text chunks (split exactly as given). */
export function sseResponse(chunks: string[], opts: { delayMs?: number; status?: number } = {}): Response {
  const enc = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (i < chunks.length) controller.enqueue(enc.encode(chunks[i++]!));
      else controller.close();
    },
  });
  return new Response(body, { status: opts.status ?? 200, headers: { 'content-type': 'text/event-stream' } });
}

export function delta(text: string, finish: string | null = null): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: finish }] })}\n\n`;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export interface Call {
  url: string;
  init: RequestInit | undefined;
  body: Record<string, unknown> | undefined;
}

/** A fake fetch that answers from a queue and records calls. Honors AbortSignal. */
export function fakeFetch(
  ...responses: (Response | Error | ((call: Call) => Response | Promise<Response>))[]
): FetchLike & { calls: Call[] } {
  const calls: Call[] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    const call: Call = {
      url,
      init,
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined,
    };
    calls.push(call);
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const next = responses.shift();
    if (!next) throw new Error('fakeFetch: no response queued');
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(call) : next;
  }) as FetchLike & { calls: Call[] };
  fn.calls = calls;
  return fn;
}

/** A response whose body never produces data until aborted - for timeout/cancel tests. */
export function hangingResponse(signal: AbortSignal | null | undefined): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')), {
        once: true,
      });
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
