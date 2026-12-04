import { describe, expect, it, vi } from 'vitest';
import {
  chat,
  chatWithFallback,
  listModels,
  LlmError,
  stripThinking,
  type Endpoint,
} from '../../src/core/llm/client';
import {
  isLocalUrl,
  normalizeBaseUrl,
  PRESETS,
  PROVIDER_KINDS,
  validateBaseUrl,
} from '../../src/core/llm/providers';
import { SseParser } from '../../src/core/llm/sse';
import { delta, fakeFetch, hangingResponse, jsonResponse, sseResponse } from '../helpers/fetch';

const ep = (over: Partial<Endpoint> = {}): Endpoint => ({
  providerId: 'p1',
  name: 'Local',
  baseUrl: 'http://localhost:11434/v1',
  model: 'llama3',
  ...over,
});
const msgs = [{ role: 'user' as const, content: 'Hi' }];

describe('SseParser', () => {
  it('handles events split across arbitrary chunk boundaries', () => {
    const full = 'data: {"a":1}\n\ndata: {"b":2}\r\n\r\n: keep-alive\n\ndata: [DONE]\n\n';
    for (let size = 1; size <= full.length; size += 3) {
      const p = new SseParser();
      const out: string[] = [];
      for (let i = 0; i < full.length; i += size) out.push(...p.push(full.slice(i, i + size)));
      out.push(...p.end());
      expect(out).toEqual(['{"a":1}', '{"b":2}', '[DONE]']);
    }
  });

  it('joins multi-line data, ignores other fields and flushes at end', () => {
    const p = new SseParser();
    expect(p.push('event: x\nid: 1\ndata: line1\ndata: line2\n\ndata:nospace')).toEqual(['line1\nline2']);
    expect(p.end()).toEqual(['nospace']);
  });

  it('handles a lone CR split from its LF', () => {
    const p = new SseParser();
    expect(p.push('data: a\r')).toEqual([]);
    expect(p.push('\n\r\n')).toEqual(['a']);
  });

  it('refuses unbounded lines', () => {
    expect(() => new SseParser().push('x'.repeat(1_000_001))).toThrow(/too long/);
  });
});

describe('chat (streaming)', () => {
  it('streams fragments and returns the full text', async () => {
    const f = fakeFetch(
      sseResponse([delta('Once '), delta('upon'), delta(' a time', 'stop'), 'data: [DONE]\n\n']),
    );
    const tokens: string[] = [];
    const res = await chat(ep({ apiKey: 'k' }), { messages: msgs, onToken: (t) => tokens.push(t) }, f);
    expect(res).toMatchObject({ text: 'Once upon a time', finishReason: 'stop', providerId: 'p1' });
    expect(tokens).toEqual(['Once ', 'upon', ' a time']);
    const call = f.calls[0]!;
    expect(call.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(call.body).toMatchObject({ model: 'llama3', stream: true, messages: msgs });
    expect((call.init!.headers as Record<string, string>).Authorization).toBe('Bearer k');
  });

  it('works when the server ends without [DONE] and with UTF-8 split mid-character', async () => {
    const bytes = new TextEncoder().encode(delta('héllo ✓'));
    const cut = bytes.indexOf(0xc3) + 1; // split inside "é"
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, cut));
        c.enqueue(bytes.slice(cut));
        c.close();
      },
    });
    const f = fakeFetch(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
    const res = await chat(ep(), { messages: msgs, onToken: () => {} }, f);
    expect(res.text).toBe('héllo ✓');
  });

  it('adds OpenRouter attribution headers only for OpenRouter', async () => {
    const f = fakeFetch(jsonResponse({ choices: [{ message: { content: 'x' } }] }));
    await chat(ep({ baseUrl: 'https://openrouter.ai/api/v1' }), { messages: msgs }, f);
    expect((f.calls[0]!.init!.headers as Record<string, string>)['X-Title']).toBe('Branchloom');
  });

  it('surfaces in-stream errors', async () => {
    const f = fakeFetch(sseResponse([delta('a'), 'data: {"error":{"message":"overloaded"}}\n\n']));
    await expect(chat(ep(), { messages: msgs, onToken: () => {} }, f)).rejects.toMatchObject({
      kind: 'server',
    });
  });

  it('rejects empty streams', async () => {
    const f = fakeFetch(sseResponse(['data: [DONE]\n\n']));
    await expect(chat(ep(), { messages: msgs, onToken: () => {} }, f)).rejects.toMatchObject({
      kind: 'bad_response',
    });
  });
});

describe('chat (non-streaming)', () => {
  it('reads a JSON reply and still reports it through onToken', async () => {
    const f = fakeFetch(
      jsonResponse({ choices: [{ message: { content: 'Hello' }, finish_reason: 'length' }] }),
    );
    const onToken = vi.fn();
    const res = await chat(ep(), { messages: msgs, onToken }, f);
    expect(res).toMatchObject({ text: 'Hello', finishReason: 'length' });
    expect(onToken).toHaveBeenCalledWith('Hello');
  });

  it('handles a whole SSE body when not streaming', async () => {
    const f = fakeFetch(sseResponse([delta('A') + delta('B') + 'data: [DONE]\n\n']));
    expect((await chat(ep(), { messages: msgs }, f)).text).toBe('AB');
  });

  it('rejects invalid JSON and empty content', async () => {
    await expect(chat(ep(), { messages: msgs }, fakeFetch(new Response('oops')))).rejects.toMatchObject({
      kind: 'bad_response',
    });
    await expect(
      chat(ep(), { messages: msgs }, fakeFetch(jsonResponse({ choices: [] }))),
    ).rejects.toMatchObject({
      kind: 'bad_response',
    });
  });

  it('requires a model', async () => {
    await expect(chat(ep({ model: ' ' }), { messages: msgs }, fakeFetch())).rejects.toMatchObject({
      kind: 'config',
    });
  });
});

describe('chat errors', () => {
  it.each([
    [401, 'auth', false],
    [403, 'auth', false],
    [404, 'not_found', false],
    [400, 'bad_request', false],
    [429, 'rate_limit', true],
    [503, 'server', true],
  ])('HTTP %i -> %s (retryable=%s)', async (status, kind, retryable) => {
    const f = fakeFetch(jsonResponse({ error: { message: 'details here' } }, status));
    const err = await chat(ep(), { messages: msgs }, f).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ kind, status, retryable });
    expect((err as Error).message).toContain('details here');
  });

  it('reads plain-text and string error bodies', async () => {
    const e1 = await chat(
      ep(),
      { messages: msgs },
      fakeFetch(new Response('Bad gateway', { status: 502 })),
    ).catch((e) => e);
    expect((e1 as Error).message).toContain('Bad gateway');
    const e2 = await chat(ep(), { messages: msgs }, fakeFetch(jsonResponse({ error: 'nope' }, 400))).catch(
      (e) => e,
    );
    expect((e2 as Error).message).toContain('nope');
  });

  it('maps fetch failures to network errors', async () => {
    const err = await chat(ep(), { messages: msgs }, fakeFetch(new TypeError('fetch failed'))).catch(
      (e) => e,
    );
    expect(err).toMatchObject({ kind: 'network', retryable: true });
    expect((err as Error).message).toContain('localhost:11434');
  });

  it('cancels mid-stream when the caller aborts', async () => {
    const ctrl = new AbortController();
    const f = fakeFetch((call) => hangingResponse(call.init?.signal));
    const p = chat(ep(), { messages: msgs, signal: ctrl.signal, onToken: () => {} }, f);
    setTimeout(() => ctrl.abort(), 10);
    await expect(p).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('fails fast when already aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      chat(ep(), { messages: msgs, signal: ctrl.signal }, fakeFetch(jsonResponse({}))),
    ).rejects.toMatchObject({
      kind: 'aborted',
    });
  });

  it('times out when the server goes silent, and cleans up its timer', async () => {
    const f = fakeFetch((call) => hangingResponse(call.init?.signal));
    const before = process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
    await expect(
      chat(ep(), { messages: msgs, onToken: () => {}, idleTimeoutMs: 30 }, f),
    ).rejects.toMatchObject({
      kind: 'timeout',
    });
    const after = process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
    expect(after).toBeLessThanOrEqual(before);
  });

  it('removes its abort listener from the caller signal after finishing (no leak)', async () => {
    const ctrl = new AbortController();
    const add = vi.spyOn(ctrl.signal, 'addEventListener');
    const remove = vi.spyOn(ctrl.signal, 'removeEventListener');
    for (let i = 0; i < 5; i++) {
      await chat(
        ep(),
        { messages: msgs, signal: ctrl.signal },
        fakeFetch(jsonResponse({ choices: [{ message: { content: 'x' } }] })),
      );
    }
    expect(add).toHaveBeenCalledTimes(5);
    expect(remove).toHaveBeenCalledTimes(5);
  });
});

describe('chatWithFallback', () => {
  const a = ep({ providerId: 'a', name: 'A' });
  const b = ep({ providerId: 'b', name: 'B', baseUrl: 'https://b.example/v1' });

  it('moves to the next provider on rate limits and reports what was skipped', async () => {
    const f = fakeFetch(
      jsonResponse({}, 429),
      jsonResponse({ choices: [{ message: { content: 'from B' } }] }),
    );
    const res = await chatWithFallback([a, b], { messages: msgs }, f);
    expect(res.text).toBe('from B');
    expect(res.providerId).toBe('b');
    expect(res.skipped.map((s) => s.providerId)).toEqual(['a']);
  });

  it('does not fall back on auth errors', async () => {
    const f = fakeFetch(jsonResponse({}, 401));
    await expect(chatWithFallback([a, b], { messages: msgs }, f)).rejects.toMatchObject({
      kind: 'auth',
      providerId: 'a',
    });
    expect(f.calls).toHaveLength(1);
  });

  it('does not fall back after text was already streamed', async () => {
    const f = fakeFetch(sseResponse([delta('half'), 'data: {"error":{"message":"boom"}}\n\n']));
    await expect(chatWithFallback([a, b], { messages: msgs, onToken: () => {} }, f)).rejects.toMatchObject({
      kind: 'server',
    });
    expect(f.calls).toHaveLength(1);
  });

  it('mentions every provider tried when all fail', async () => {
    const f = fakeFetch(jsonResponse({}, 503), jsonResponse({}, 503));
    const err = await chatWithFallback([a, b], { messages: msgs }, f).catch((e) => e);
    expect((err as Error).message).toMatch(/also tried: A/);
  });

  it('needs at least one provider', async () => {
    await expect(chatWithFallback([], { messages: msgs }, fakeFetch())).rejects.toMatchObject({
      kind: 'config',
    });
  });

  it('wraps unexpected non-LlmError failures', async () => {
    const f = fakeFetch(
      () => {
        throw new LlmError('server', 'x');
      },
      jsonResponse({ choices: [{ message: { content: 'ok' } }] }),
    );
    expect((await chatWithFallback([a, b], { messages: msgs }, f)).text).toBe('ok');
  });
});

describe('listModels', () => {
  it('reads OpenAI-style and Ollama-style lists, sorted and de-duplicated', async () => {
    const f = fakeFetch(
      jsonResponse({ data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }, { id: 3 }], models: [{ name: 'c' }] }),
    );
    expect(await listModels(ep(), f)).toEqual(['a', 'b', 'c']);
    expect(f.calls[0]!.url).toBe('http://localhost:11434/v1/models');
  });

  it('reports errors', async () => {
    await expect(listModels(ep(), fakeFetch(jsonResponse({}, 401)))).rejects.toMatchObject({ kind: 'auth' });
    await expect(listModels(ep(), fakeFetch(new TypeError('down')))).rejects.toMatchObject({
      kind: 'network',
    });
    await expect(listModels(ep(), fakeFetch(new Response('x')))).rejects.toMatchObject({
      kind: 'bad_response',
    });
    const c = new AbortController();
    c.abort();
    await expect(listModels(ep(), fakeFetch(jsonResponse({})), c.signal)).rejects.toMatchObject({
      kind: 'aborted',
    });
  });
});

describe('stripThinking', () => {
  it.each([
    ['<think>plan</think>Answer', 'Answer'],
    ['plan</think>\nAnswer', 'Answer'],
    ['Answer<think>unfinished', 'Answer'],
    ['No thinking', 'No thinking'],
  ])('%s', (input, out) => expect(stripThinking(input)).toBe(out));
});

describe('providers', () => {
  it('has a preset for every kind, all with OpenAI-style base URLs', () => {
    for (const k of PROVIDER_KINDS) {
      expect(PRESETS[k].kind).toBe(k);
      expect(validateBaseUrl(PRESETS[k].baseUrl)).toBeNull();
      expect(PRESETS[k].needsKey).toBe(!PRESETS[k].local && k !== 'custom');
    }
  });

  it.each([
    ['http://localhost:11434/v1', true],
    ['http://127.0.0.1:5001', true],
    ['http://192.168.1.20:11434/v1', true],
    ['http://10.0.0.5', true],
    ['http://172.20.1.1', true],
    ['http://desktop.local:11434', true],
    ['http://[::1]:8080', true],
    ['http://172.40.1.1', false],
    ['https://api.groq.com/openai/v1', false],
    ['not a url', false],
  ])('isLocalUrl(%s) = %s', (url, local) => expect(isLocalUrl(url)).toBe(local));

  it('validates and normalizes base URLs', () => {
    expect(validateBaseUrl('http://example.com/v1')).toMatch(/https/);
    expect(validateBaseUrl('ftp://x')).toMatch(/http/);
    expect(validateBaseUrl('::')).toMatch(/valid/);
    expect(normalizeBaseUrl(' https://x.ai/v1/chat/completions/ ')).toBe('https://x.ai/v1');
    expect(normalizeBaseUrl('https://x.ai/v1///')).toBe('https://x.ai/v1');
  });
});
