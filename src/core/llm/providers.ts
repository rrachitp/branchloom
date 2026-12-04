/**
 * Provider presets. Almost every local server and free cloud tier speaks the
 * OpenAI Chat Completions format, so one client covers all of them.
 *
 * Free tiers and model lists change often, so presets deliberately carry no
 * hard-coded model names or rate limits: the user loads the live model list
 * from the provider ("Load models" in Settings).
 */
export const PROVIDER_KINDS = [
  'ollama',
  'lmstudio',
  'koboldcpp',
  'llamacpp',
  'openrouter',
  'groq',
  'gemini',
  'cerebras',
  'mistral',
  'custom',
] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export interface ProviderPreset {
  kind: ProviderKind;
  name: string;
  baseUrl: string;
  /** True when the provider runs on the user's own machine or LAN. */
  local: boolean;
  needsKey: boolean;
  /** Where to create a key (cloud providers). */
  keyUrl?: string;
  /** One-line hint shown in Settings. */
  hint: string;
}

export const PRESETS: Record<ProviderKind, ProviderPreset> = {
  ollama: {
    kind: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    local: true,
    needsKey: false,
    hint: 'Free and private. Install Ollama, then run e.g. "ollama pull llama3.1".',
  },
  lmstudio: {
    kind: 'lmstudio',
    name: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
    local: true,
    needsKey: false,
    hint: 'Start the local server from the Developer tab in LM Studio.',
  },
  koboldcpp: {
    kind: 'koboldcpp',
    name: 'KoboldCpp',
    baseUrl: 'http://localhost:5001/v1',
    local: true,
    needsKey: false,
    hint: 'Popular for story writing. Load a GGUF model and keep the default port.',
  },
  llamacpp: {
    kind: 'llamacpp',
    name: 'llama.cpp server',
    baseUrl: 'http://localhost:8080/v1',
    local: true,
    needsKey: false,
    hint: 'Run "llama-server -m model.gguf".',
  },
  openrouter: {
    kind: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    local: false,
    needsKey: true,
    keyUrl: 'https://openrouter.ai/keys',
    hint: 'Many models in one place. Models ending in ":free" cost nothing but have daily limits.',
  },
  groq: {
    kind: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    local: false,
    needsKey: true,
    keyUrl: 'https://console.groq.com/keys',
    hint: 'Very fast free tier with per-minute and per-day limits.',
  },
  gemini: {
    kind: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    local: false,
    needsKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    hint: 'Free tier from Google AI Studio with a long context window.',
  },
  cerebras: {
    kind: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    local: false,
    needsKey: true,
    keyUrl: 'https://cloud.cerebras.ai',
    hint: 'Fast free tier with a daily token allowance.',
  },
  mistral: {
    kind: 'mistral',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    local: false,
    needsKey: true,
    keyUrl: 'https://console.mistral.ai/api-keys',
    hint: 'Free experimental tier for Mistral models.',
  },
  custom: {
    kind: 'custom',
    name: 'Custom (OpenAI-compatible)',
    baseUrl: 'http://localhost:8000/v1',
    local: false,
    needsKey: false,
    hint: 'Any server that implements /v1/chat/completions, including one on another PC in your network.',
  },
};

export interface ProviderConfig {
  id: string;
  kind: ProviderKind;
  name: string;
  baseUrl: string;
  model: string;
  enabled: boolean;
}

/** True for localhost, private LAN ranges and .local hosts. */
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    return (
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return false;
  }
}

export function normalizeBaseUrl(url: string): string {
  return url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/, '');
}

export function validateBaseUrl(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Use an http:// or https:// address.';
    if (u.protocol === 'http:' && !isLocalUrl(url)) {
      return 'Use https:// for internet servers. Plain http:// is only allowed on your own computer or network.';
    }
    return null;
  } catch {
    return 'This is not a valid web address.';
  }
}
