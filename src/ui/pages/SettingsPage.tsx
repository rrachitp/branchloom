import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Laptop,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { chat, listModels, LlmError } from '../../core/llm/client';
import {
  isLocalUrl,
  normalizeBaseUrl,
  PRESETS,
  PROVIDER_KINDS,
  validateBaseUrl,
  type ProviderConfig,
  type ProviderKind,
} from '../../core/llm/providers';
import { checkForUpdate, type UpdateInfo } from '../../core/updates';
import { DEFAULT_TEMPLATES, TEMPLATE_KEYS, TEMPLATE_PLACEHOLDERS, type TemplateKey } from '../../core/prompt';
import {
  Button,
  Card,
  Chip,
  IconButton,
  Segmented,
  SelectField,
  Switch,
  TextArea,
  TextField,
} from '../components/kit';
import { PageHeader } from '../components/Shell';
import { friendlyAiError } from '../state/ai';
import { createProvider, THEME_MODES, type Settings } from '../state/settings';
import { useApp } from '../state/store';
import { ACCENT_PRESETS, buildScheme, isHexColor } from '../theme/color';
import { APP_VERSION, REPO_URL } from '../version';

function useAbortOnUnmount() {
  const ref = useRef<AbortController[]>([]);
  useEffect(() => () => ref.current.forEach((c) => c.abort()), []);
  return () => {
    const c = new AbortController();
    ref.current = [...ref.current.filter((x) => !x.signal.aborted), c].slice(-10);
    return c;
  };
}

function ProviderCard({ p, index, count }: { p: ProviderConfig; index: number; count: number }) {
  const platform = useApp((s) => s.platform);
  const updateSettings = useApp((s) => s.updateSettings);
  const preset = PRESETS[p.kind];
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState<{ tone: 'success' | 'error' | 'neutral'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const newController = useAbortOnUnmount();
  const urlError = validateBaseUrl(p.baseUrl);
  const local = isLocalUrl(p.baseUrl);

  useEffect(() => {
    let alive = true;
    platform?.secrets
      .get(p.id)
      .then((k) => alive && setHasKey(Boolean(k)))
      .catch(() => alive && setHasKey(false));
    return () => {
      alive = false;
    };
  }, [platform, p.id]);

  const patch = (change: Partial<ProviderConfig>) =>
    updateSettings((s) => ({
      ...s,
      ai: { ...s.ai, providers: s.ai.providers.map((x) => (x.id === p.id ? { ...x, ...change } : x)) },
    }));
  const move = (to: number) =>
    updateSettings((s) => {
      const list = [...s.ai.providers];
      const [item] = list.splice(index, 1);
      list.splice(to, 0, item!);
      return { ...s, ai: { ...s.ai, providers: list } };
    });
  const remove = async () => {
    await platform?.secrets.delete(p.id).catch(() => undefined);
    updateSettings((s) => ({
      ...s,
      ai: { ...s.ai, providers: s.ai.providers.filter((x) => x.id !== p.id) },
    }));
  };

  const saveKey = async () => {
    if (!platform || !key.trim()) return;
    try {
      await platform.secrets.set(p.id, key.trim());
      setKey('');
      setHasKey(true);
      setStatus({
        tone: 'success',
        text: platform.secrets.secure
          ? 'Key saved in your system keychain.'
          : 'Key saved for this browser session only.',
      });
    } catch (e) {
      setStatus({
        tone: 'error',
        text: `Could not save the key: ${e instanceof Error ? e.message : String(e)}`,
      });
    }
  };

  const endpoint = async () => ({
    providerId: p.id,
    name: p.name,
    baseUrl: normalizeBaseUrl(p.baseUrl),
    model: p.model.trim(),
    apiKey: (await platform?.secrets.get(p.id).catch(() => null)) ?? undefined,
  });

  const loadModels = async () => {
    if (!platform) return;
    setBusy(true);
    setStatus({ tone: 'neutral', text: 'Loading models…' });
    try {
      const list = await listModels(await endpoint(), platform.fetch, newController().signal);
      setModels(list);
      setStatus({
        tone: list.length ? 'success' : 'error',
        text: list.length ? `${list.length} models found.` : 'The server returned no models.',
      });
      if (!p.model && list[0]) patch({ model: list[0] });
    } catch (e) {
      if (!(e instanceof LlmError && e.kind === 'aborted'))
        setStatus({ tone: 'error', text: friendlyAiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (!platform) return;
    setBusy(true);
    setStatus({ tone: 'neutral', text: 'Sending a test message…' });
    const t0 = performance.now();
    try {
      const res = await chat(
        await endpoint(),
        {
          messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
          maxTokens: 20,
          temperature: 0,
          signal: newController().signal,
          idleTimeoutMs: 60_000,
        },
        platform.fetch,
      );
      setStatus({
        tone: 'success',
        text: `Works. "${res.text.trim().slice(0, 40)}" in ${((performance.now() - t0) / 1000).toFixed(1)} s.`,
      });
    } catch (e) {
      if (!(e instanceof LlmError && e.kind === 'aborted'))
        setStatus({ tone: 'error', text: friendlyAiError(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`provider-card${p.enabled ? '' : ' disabled'}`}>
      <div className="row gap-s">
        <span className="provider-rank">{index + 1}</span>
        {local ? <HardDrive size={18} aria-hidden /> : <Cloud size={18} aria-hidden />}
        <TextField
          className="grow"
          aria-label="Provider name"
          value={p.name}
          maxLength={60}
          onChange={(e) => patch({ name: e.target.value || preset.name })}
        />
        <Chip
          tone={local ? 'success' : 'warning'}
          title={local ? 'Runs on your computer or network' : 'Your prompts are sent to this company'}
        >
          {local ? 'Private' : 'Cloud'}
        </Chip>
        <IconButton
          icon={ArrowUp}
          label="Try earlier"
          disabled={index === 0}
          onClick={() => move(index - 1)}
        />
        <IconButton
          icon={ArrowDown}
          label="Try later"
          disabled={index === count - 1}
          onClick={() => move(index + 1)}
        />
        <IconButton icon={Trash2} label="Remove provider" onClick={() => void remove()} />
      </div>
      <p className="muted small">{preset.hint}</p>
      <Switch checked={p.enabled} onChange={(enabled) => patch({ enabled })} label="Use this provider" />
      <TextField
        label="Server address"
        value={p.baseUrl}
        error={urlError ?? undefined}
        maxLength={500}
        onChange={(e) => patch({ baseUrl: e.target.value })}
      />
      {(preset.needsKey || p.kind === 'custom') && (
        <div className="row gap-s align-end">
          <TextField
            className="grow"
            label={
              <span className="row gap-xs">
                <KeyRound size={14} aria-hidden /> API key {hasKey && <Chip tone="success">saved</Chip>}
              </span>
            }
            type="password"
            autoComplete="off"
            placeholder={hasKey ? 'Enter a new key to replace it' : preset.needsKey ? 'Required' : 'Optional'}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <Button disabled={!key.trim()} onClick={() => void saveKey()}>
            Save key
          </Button>
          {preset.keyUrl && (
            <Button variant="text" icon={ExternalLink} onClick={() => void platform?.openUrl(preset.keyUrl!)}>
              Get a key
            </Button>
          )}
        </div>
      )}
      <div className="row gap-s align-end">
        {models.length > 0 ? (
          <SelectField
            className="grow"
            label="Model"
            value={p.model}
            onChange={(e) => patch({ model: e.target.value })}
          >
            {!models.includes(p.model) && <option value={p.model}>{p.model || 'Choose a model'}</option>}
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </SelectField>
        ) : (
          <TextField
            className="grow"
            label="Model"
            placeholder="Load the list or type a model id"
            value={p.model}
            maxLength={200}
            onChange={(e) => patch({ model: e.target.value })}
          />
        )}
        <Button icon={RefreshCw} disabled={busy || Boolean(urlError)} onClick={() => void loadModels()}>
          Load models
        </Button>
        <Button
          icon={Zap}
          disabled={busy || !p.model.trim() || Boolean(urlError)}
          onClick={() => void test()}
        >
          Test
        </Button>
      </div>
      {status && (
        <p
          className={
            status.tone === 'error'
              ? 'field-error'
              : status.tone === 'success'
                ? 'field-success'
                : 'muted small'
          }
        >
          {status.text}
        </p>
      )}
    </div>
  );
}

const TEMPLATE_LABEL: Record<TemplateKey, string> = {
  system: 'System prompt (every request)',
  continue: 'Continue writing',
  continueEmpty: 'Write an empty passage',
  'suggest-choices': 'Suggest choices',
  'write-for-choice': 'Write next passage for a choice',
  rewrite: 'Rewrite',
  summarize: 'Recap',
  bridge: 'Bridge two passages',
  'flesh-out': 'Flesh out codex entry',
};

/** W2: which provider is tried first for long prose and for quick helper tasks. */
function RoutingCard() {
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const ready = settings.ai.providers.filter((p) => p.enabled && p.model.trim());
  const route = (task: 'prose' | 'quick', id: string) =>
    updateSettings((s) => ({ ...s, ai: { ...s.ai, routing: { ...s.ai.routing, [task]: id } } }));
  const options = (
    <>
      <option value="">Normal order (top of the list first)</option>
      {ready.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name} · {p.model}
        </option>
      ))}
    </>
  );
  return (
    <Card
      title="Which model does what"
      subtitle="Use a fast model for short helper tasks and a stronger one for prose. The others stay as fallbacks. Tip: add the same provider twice with different models, e.g. a small and a large Ollama model."
    >
      <div className="row gap-m wrap">
        <SelectField
          className="grow"
          label="Writing prose (continue, write next, rewrite, bridge, grow)"
          value={settings.ai.routing.prose}
          onChange={(e) => route('prose', e.target.value)}
        >
          {options}
        </SelectField>
        <SelectField
          className="grow"
          label="Quick tasks (choice ideas, recaps, codex)"
          value={settings.ai.routing.quick}
          onChange={(e) => route('quick', e.target.value)}
        >
          {options}
        </SelectField>
      </div>
    </Card>
  );
}

/** W3: edit the wording of every AI instruction (advanced mode). */
function TemplatesCard() {
  const templates = useApp((s) => s.settings.ai.templates);
  const updateSettings = useApp((s) => s.updateSettings);
  const [key, setKey] = useState<TemplateKey>('continue');
  const value = templates[key] ?? DEFAULT_TEMPLATES[key];
  const custom = templates[key] !== undefined && templates[key] !== DEFAULT_TEMPLATES[key];
  const save = (text: string) =>
    updateSettings((s) => {
      const next = { ...s.ai.templates };
      if (text === DEFAULT_TEMPLATES[key]) delete next[key];
      else next[key] = text;
      return { ...s, ai: { ...s.ai, templates: next } };
    });
  return (
    <Card
      title="Prompt templates"
      subtitle="Change how Branchloom asks the AI. {{placeholders}} are filled in for you; the story context is added before the task unless you place {{context}} yourself. The audience-rating rules are always added."
    >
      <div className="row gap-s wrap align-end">
        <SelectField
          className="grow"
          label="Template"
          value={key}
          onChange={(e) => setKey(e.target.value as TemplateKey)}
        >
          {TEMPLATE_KEYS.map((k) => (
            <option key={k} value={k}>
              {TEMPLATE_LABEL[k]}
              {templates[k] !== undefined ? ' (custom)' : ''}
            </option>
          ))}
        </SelectField>
        <Button variant="outlined" disabled={!custom} onClick={() => save(DEFAULT_TEMPLATES[key])}>
          Reset to default
        </Button>
      </div>
      <TextArea
        aria-label="Template text"
        className="mono-area"
        rows={8}
        maxLength={8000}
        value={value}
        onChange={(e) => save(e.target.value)}
      />
      <div className="row gap-s wrap">
        <span className="muted small">Placeholders:</span>
        {TEMPLATE_PLACEHOLDERS[key].map((p) => (
          <Chip key={p}>{`{{${p}}}`}</Chip>
        ))}
        {custom && <Chip tone="primary">custom</Chip>}
      </div>
    </Card>
  );
}

function UpdatesCard() {
  const platform = useApp((s) => s.platform);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const newController = useAbortOnUnmount();
  const check = async () => {
    if (!platform) return;
    setBusy(true);
    setError(null);
    try {
      setInfo(await checkForUpdate(APP_VERSION, platform.fetch, newController().signal));
      updateSettings((s) => ({ ...s, updates: { ...s.updates, lastChecked: new Date().toISOString() } }));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Updates" subtitle={`You have version ${APP_VERSION}.`}>
      <Switch
        checked={settings.updates.checkOnStart}
        onChange={(checkOnStart) =>
          updateSettings((s) => ({ ...s, updates: { ...s.updates, checkOnStart } }))
        }
        label="Check for updates when the app starts"
        hint="Only reads the public release list on GitHub."
      />
      <div className="row gap-s wrap">
        <Button icon={RefreshCw} disabled={busy} onClick={() => void check()}>
          Check now
        </Button>
        {info?.available && (
          <Button icon={Download} variant="filled" onClick={() => void platform?.openUrl(info.url)}>
            Download {info.latest}
          </Button>
        )}
      </div>
      {info && !info.available && (
        <p className="field-success row gap-s">
          <CheckCircle2 size={15} aria-hidden /> You are up to date.
        </p>
      )}
      {error && <p className="field-error">{error}</p>}
    </Card>
  );
}

export function SettingsPage() {
  const settings = useApp((s) => s.settings);
  const platform = useApp((s) => s.platform);
  const updateSettings = useApp((s) => s.updateSettings);
  const [addKind, setAddKind] = useState<ProviderKind>('openrouter');
  const set = (fn: (s: Settings) => Settings) => updateSettings(fn);
  const theme = settings.theme;
  const preview = buildScheme(theme.accent, document.documentElement.dataset.theme === 'dark');

  return (
    <div className="page">
      <PageHeader title="Settings" />
      <div className="two-col">
        <Card
          title={
            <span className="row gap-s">
              <Palette size={18} aria-hidden /> Appearance
            </span>
          }
        >
          <div className="stack">
            <Segmented
              label="Theme"
              value={theme.mode}
              onChange={(mode) => set((s) => ({ ...s, theme: { ...s.theme, mode } }))}
              options={THEME_MODES.map((m) => ({
                value: m,
                label: m === 'system' ? 'System' : m === 'light' ? 'Light' : 'Dark',
                icon: m === 'system' ? Laptop : m === 'light' ? Sun : Moon,
              }))}
            />
            <div className="swatches" role="radiogroup" aria-label="Accent colour">
              {Object.entries(ACCENT_PRESETS).map(([name, hex]) => (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={theme.accent.toLowerCase() === hex.toLowerCase() && !theme.useWindowsAccent}
                  title={name}
                  className="swatch"
                  style={{ background: hex }}
                  onClick={() =>
                    set((s) => ({ ...s, theme: { ...s.theme, accent: hex, useWindowsAccent: false } }))
                  }
                />
              ))}
              <label className="swatch swatch-custom" title="Custom colour">
                <input
                  type="color"
                  aria-label="Custom colour"
                  value={theme.accent}
                  onChange={(e) =>
                    isHexColor(e.target.value) &&
                    set((s) => ({
                      ...s,
                      theme: { ...s.theme, accent: e.target.value, useWindowsAccent: false },
                    }))
                  }
                />
                <Plus size={16} aria-hidden />
              </label>
            </div>
            {platform?.kind === 'tauri' && (
              <Switch
                checked={theme.useWindowsAccent}
                onChange={(useWindowsAccent) =>
                  set((s) => ({ ...s, theme: { ...s.theme, useWindowsAccent } }))
                }
                label="Use my Windows accent colour"
              />
            )}
            <div>
              <span className="label">Generated palette</span>
              <div className="palette-preview">
                {[
                  preview.primary,
                  preview.primaryContainer,
                  preview.tertiary,
                  preview.secondaryContainer,
                  preview.surfaceHigh,
                  ...preview.series,
                ].map((c, i) => (
                  <span key={i} style={{ background: c }} title={c} />
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card
          title={
            <span className="row gap-s">
              <Sparkles size={18} aria-hidden /> Writing
            </span>
          }
        >
          <div className="stack">
            <Switch
              checked={settings.advancedMode}
              onChange={(advancedMode) => set((s) => ({ ...s, advancedMode }))}
              label="Advanced mode"
              hint="Shows choice conditions and effects, passage tags and notes, and the prompt template editor."
            />
            <TextField
              label={`Creativity (temperature): ${settings.ai.temperature.toFixed(1)}`}
              type="range"
              min={0}
              max={1.5}
              step={0.1}
              value={settings.ai.temperature}
              onChange={(e) => set((s) => ({ ...s, ai: { ...s.ai, temperature: Number(e.target.value) } }))}
            />
            <TextField
              label="Length of AI passages (words)"
              type="number"
              min={30}
              max={2000}
              value={settings.ai.targetWords}
              onChange={(e) =>
                set((s) => ({
                  ...s,
                  ai: { ...s.ai, targetWords: Math.round(Number(e.target.value)) || 220 },
                }))
              }
            />
            <TextField
              label="Context budget (tokens)"
              hint="How much story the AI sees. Lower it for free tiers with small limits; raise it for local models."
              type="number"
              min={500}
              max={100000}
              step={500}
              value={settings.ai.budgetTokens}
              onChange={(e) =>
                set((s) => ({
                  ...s,
                  ai: { ...s.ai, budgetTokens: Math.round(Number(e.target.value)) || 5000 },
                }))
              }
            />
          </div>
        </Card>
      </div>

      <Card
        title={
          <span className="row gap-s">
            <Cloud size={18} aria-hidden /> AI providers
          </span>
        }
        subtitle="Tried top to bottom: if one hits a rate limit or is offline, the next one answers. Local providers are private and free; cloud free tiers have daily limits and may use your prompts under their own terms."
        actions={
          <>
            <SelectField
              aria-label="Provider type"
              value={addKind}
              onChange={(e) => setAddKind(e.target.value as ProviderKind)}
            >
              {PROVIDER_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PRESETS[k].name}
                </option>
              ))}
            </SelectField>
            <Button
              icon={Plus}
              onClick={() =>
                set((s) => ({
                  ...s,
                  ai: { ...s.ai, providers: [...s.ai.providers, createProvider(addKind)] },
                }))
              }
              disabled={settings.ai.providers.length >= 20}
            >
              Add
            </Button>
          </>
        }
      >
        {platform && !platform.secrets.secure && (
          <p className="muted small">
            Running in a browser: API keys are kept only for this browser session. The desktop app stores them
            in your system keychain.
          </p>
        )}
        <div className="stack">
          {settings.ai.providers.length === 0 && (
            <p className="muted">No providers. Add Ollama to write with a free local model.</p>
          )}
          {settings.ai.providers.map((p, i) => (
            <ProviderCard key={p.id} p={p} index={i} count={settings.ai.providers.length} />
          ))}
        </div>
      </Card>

      <RoutingCard />
      {settings.advancedMode && <TemplatesCard />}

      <div className="two-col">
        <UpdatesCard />
        <Card title="About">
          <p>Branchloom {APP_VERSION} · MIT © rrachitp</p>
          <p className="muted small">
            Your stories are saved in the app's data folder with an automatic backup of the previous version.
          </p>
          <Button variant="text" icon={ExternalLink} onClick={() => void platform?.openUrl(REPO_URL)}>
            Source code and help
          </Button>
        </Card>
      </div>
    </div>
  );
}
