# ADR 0003: One OpenAI-compatible client for all LLM providers

**Status:** accepted (v0.1.0)

## Context
Local servers (Ollama, LM Studio, KoboldCpp, llama.cpp) and the free cloud tiers (OpenRouter, Groq, Gemini, Cerebras, Mistral) all expose `/v1/chat/completions` in the OpenAI format.

## Decision
A single client (`src/core/llm/client.ts`) with SSE streaming, typed errors, idle timeout, cancellation and ordered fallback. Presets only carry base URLs and hints; models are loaded live from `/models` because free model lists change often.

## Consequences
- Adding a provider is a preset entry, not new code.
- Fallback only happens on retryable errors (429, 5xx, network, timeout) and only before any text was streamed, so answers are never spliced.
- Requests go through Tauri's HTTP plugin (no browser CORS limits for local servers); the webview CSP stays strict.
- Provider-specific features (sampler settings, NSFW flags) will be added as optional fields (v0.5).
