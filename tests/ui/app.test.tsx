// @vitest-environment jsdom
/**
 * End-to-end smoke tests: the real <App/> with an in-memory platform.
 * They walk through the main user journeys the way a person would.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryPlatform } from '../../src/platform/platform';
import { App } from '../../src/ui/App';
import { resetAppStore, useApp } from '../../src/ui/state/store';
import { delta, fakeFetch, hangingResponse, jsonResponse, sseResponse } from '../helpers/fetch';
import { installDomStubs } from './dom-setup';

beforeAll(installDomStubs);
beforeEach(() => resetAppStore());
afterEach(() => {
  cleanup();
  resetAppStore();
  document.documentElement.removeAttribute('data-theme');
});

async function renderApp(platform = createMemoryPlatform()) {
  const user = userEvent.setup();
  render(<App platform={platform} />);
  await screen.findByRole('heading', { name: 'Your stories' });
  return { user, platform };
}

/** Clicks an item in the navigation rail. */
async function goTo(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(
    within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', {
      name: new RegExp(`^${name}`),
    }),
  );
}

async function openExample(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Open example story/ }));
  await waitFor(() => expect(useApp.getState().story?.title).toBe('The Lighthouse Keeper'));
}

describe('library', () => {
  it('shows an empty state and opens the example story on the map', async () => {
    const { user, platform } = await renderApp();
    expect(screen.getByText('No stories yet')).toBeInTheDocument();
    await openExample(user);
    expect(await screen.findByText('The Storm', { selector: '.passage-node strong' })).toBeInTheDocument();
    // Selected start passage is open in the editor.
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('The Storm');
    expect([...platform.fs.files.keys()].some((k) => k.startsWith('stories/'))).toBe(true);
  });

  it('creates a new story from the dialog', async () => {
    const { user } = await renderApp();
    await user.click(screen.getAllByRole('button', { name: /New story/ })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'New story' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'My Quest');
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(useApp.getState().story?.title).toBe('My Quest'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks for adult confirmation before allowing the Mature rating', async () => {
    const { user } = await renderApp();
    await user.click(screen.getAllByRole('button', { name: /New story/ })[0]!);
    await user.click(screen.getByRole('radio', { name: 'Mature' }));
    const confirm = await screen.findByRole('dialog', { name: /Mature stories are for adults/ });
    await user.click(within(confirm).getByRole('button', { name: 'I am 18 or older' }));
    expect(useApp.getState().settings.matureConfirmed).toBe(true);
    expect(screen.getByRole('radio', { name: 'Mature' })).toHaveAttribute('aria-checked', 'true');
  });

  it('deletes a story after confirmation', async () => {
    const { user } = await renderApp();
    await openExample(user);
    await goTo(user, 'Library');
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(useApp.getState().library).toHaveLength(0));
  });
});

describe('writing on the map', () => {
  it('edits text, adds a choice and creates its passage, then undoes', async () => {
    const { user } = await renderApp();
    await user.click(screen.getAllByRole('button', { name: /New story/ })[0]!);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Create' }));
    const body = await screen.findByRole('textbox', { name: 'Text' });
    await user.type(body, 'Hello **there**');
    await user.click(screen.getByRole('button', { name: 'Add choice' }));
    await user.type(screen.getByRole('textbox', { name: 'Choice 1 text' }), 'Open the door');
    await user.click(screen.getByRole('button', { name: 'New passage' }));
    const story = useApp.getState().story!;
    expect(Object.keys(story.passages)).toHaveLength(2);
    const created = Object.values(story.passages).find((p) => p.title === 'Open the door')!;
    expect(useApp.getState().selectedPassageId).toBe(created.id);
    act(() => useApp.getState().undo());
    expect(Object.keys(useApp.getState().story!.passages)).toHaveLength(1);
  });

  it('shows issues for dead ends and jumps to them', async () => {
    const { user } = await renderApp();
    await user.click(screen.getAllByRole('button', { name: /New story/ })[0]!);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Create' }));
    await user.click(await screen.findByRole('button', { name: /2 issues/ }));
    expect(screen.getByRole('button', { name: /has no choices/ })).toBeInTheDocument();
  });

  it('shows condition errors inline in advanced mode', async () => {
    const { user } = await renderApp();
    act(() => useApp.getState().updateSettings((s) => ({ ...s, advancedMode: true })));
    await openExample(user);
    const conditions = screen.getAllByRole('textbox', { name: 'Condition' });
    await user.type(conditions[0]!, 'mana >');
    expect(await screen.findByText(/ended unexpectedly/)).toBeInTheDocument();
  });
});

describe('play mode', () => {
  it('plays through choices, uses variables, saves and reaches an ending', async () => {
    const { user, platform } = await renderApp();
    await openExample(user);
    await goTo(user, 'Play');
    expect(await screen.findByRole('heading', { name: 'The Storm', level: 2 })).toBeInTheDocument();
    expect(screen.getByText(/You carry 2 cans of oil/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Search the keeper's desk first/ }));
    await user.click(screen.getByRole('button', { name: /Climb to the lamp/ }));
    // hasLog is now true, so the hidden-step choice appears.
    expect(screen.getByRole('button', { name: /Check the hollow step/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Saves' }));
    await user.click(await screen.findByRole('button', { name: 'Save here' }));
    await waitFor(() => expect([...platform.fs.files.keys()].some((k) => k.startsWith('saves/'))).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: /Check the hollow step/ }));
    await user.click(screen.getByRole('button', { name: /Refill the lamp/ }));
    await user.click(screen.getByRole('button', { name: /Wait for dawn/ }));
    await user.click(screen.getByRole('button', { name: /Use the spare oil/ }));
    expect(await screen.findByText('The End')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByText('The End')).not.toBeInTheDocument();
  });

  it('runs the coverage tester', async () => {
    const { user } = await renderApp();
    await openExample(user);
    await goTo(user, 'Play');
    await user.click(await screen.findByRole('button', { name: 'Run playthroughs' }));
    expect(await screen.findByText('100%')).toBeInTheDocument();
  });
});

describe('settings and theme', () => {
  it('switches to dark mode and changes the accent', async () => {
    const { user } = await renderApp();
    await goTo(user, 'Settings');
    await user.click(await screen.findByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    await user.click(screen.getByRole('radio', { name: 'Teal' }));
    expect(useApp.getState().settings.theme.accent).toBe('#0D9488');
  });

  it('Ctrl+T toggles the theme', async () => {
    const { user } = await renderApp();
    await user.keyboard('{Control>}t{/Control}');
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
  });

  it('adds a provider, stores its key as a secret and loads models', async () => {
    const platform = createMemoryPlatform();
    platform.fetch = fakeFetch(jsonResponse({ data: [{ id: 'llama-3.3-70b' }] }));
    const { user } = await renderApp(platform);
    await goTo(user, 'Settings');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Provider type' }), 'groq');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const groq = useApp.getState().settings.ai.providers.find((p) => p.kind === 'groq')!;
    const keyField = screen.getByPlaceholderText('Required');
    await user.type(keyField, 'gsk_secret');
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(await platform.secrets.get(groq.id)).toBe('gsk_secret');
    expect(JSON.stringify(useApp.getState().settings)).not.toContain('gsk_secret');
    await user.click(screen.getAllByRole('button', { name: 'Load models' })[1]!);
    await waitFor(() =>
      expect(useApp.getState().settings.ai.providers.find((p) => p.id === groq.id)!.model).toBe(
        'llama-3.3-70b',
      ),
    );
  });
});

describe('AI co-writer', () => {
  function aiPlatform(fetchImpl: ReturnType<typeof fakeFetch>) {
    const platform = createMemoryPlatform();
    platform.fetch = fetchImpl;
    return platform;
  }

  it('explains how to set up a provider when none is ready', async () => {
    const { user } = await renderApp();
    await openExample(user);
    await user.click(screen.getByRole('radio', { name: 'AI co-writer' }));
    expect(screen.getByText('Set up an AI provider')).toBeInTheDocument();
  });

  it('suggests choices and adds the picked ones', async () => {
    const reply =
      '[{"label":"Light a flare","idea":"Red light"},{"label":"Call the coastguard","idea":"Radio"}]';
    const f = fakeFetch(sseResponse([delta(reply.slice(0, 20)), delta(reply.slice(20)), 'data: [DONE]\n\n']));
    const { user } = await renderApp(aiPlatform(f));
    act(() =>
      useApp.getState().updateSettings((s) => ({
        ...s,
        ai: { ...s.ai, providers: s.ai.providers.map((p) => ({ ...p, model: 'llama3' })) },
      })),
    );
    await openExample(user);
    await user.click(screen.getByRole('radio', { name: 'AI co-writer' }));
    await user.click(screen.getByRole('button', { name: 'Suggest choices' }));
    const option = await screen.findByRole('checkbox', { name: /Light a flare/ });
    await user.click(option);
    await user.click(screen.getByRole('button', { name: 'Add selected choices' }));
    const start = useApp.getState().story!.passages[useApp.getState().story!.startPassageId!]!;
    expect(start.choices.map((c) => c.label)).toContain('Light a flare');
    expect(start.choices.map((c) => c.label)).not.toContain('Call the coastguard');
    // The request used the story context and the local endpoint.
    expect(f.calls[0]!.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(JSON.stringify(f.calls[0]!.body)).toContain('Keeper');
  });

  it('cancels the request when the passage is closed (no leaks)', async () => {
    let signal: AbortSignal | null | undefined;
    const f = fakeFetch((call) => {
      signal = call.init?.signal;
      return hangingResponse(signal);
    });
    const { user } = await renderApp(aiPlatform(f));
    act(() =>
      useApp.getState().updateSettings((s) => ({
        ...s,
        ai: { ...s.ai, providers: s.ai.providers.map((p) => ({ ...p, model: 'llama3' })) },
      })),
    );
    await openExample(user);
    await user.click(screen.getByRole('radio', { name: 'AI co-writer' }));
    await user.click(screen.getByRole('button', { name: /Continue writing/ }));
    await waitFor(() => expect(signal).toBeDefined());
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    act(() => useApp.getState().select(null));
    await waitFor(() => expect(signal!.aborted).toBe(true));
  });

  it('shows a readable error when the local server is down', async () => {
    const f = fakeFetch(new TypeError('Failed to fetch'));
    const { user } = await renderApp(aiPlatform(f));
    act(() =>
      useApp.getState().updateSettings((s) => ({
        ...s,
        ai: { ...s.ai, providers: s.ai.providers.map((p) => ({ ...p, model: 'llama3' })) },
      })),
    );
    await openExample(user);
    await user.click(screen.getByRole('radio', { name: 'AI co-writer' }));
    await user.click(screen.getByRole('button', { name: /Continue writing/ }));
    expect(await screen.findByText(/Is the local server running\?/)).toBeInTheDocument();
  });
});

describe('codex', () => {
  it('adds a character and a custom entry type', async () => {
    const { user } = await renderApp();
    await openExample(user);
    await goTo(user, 'Codex');
    expect(await screen.findByRole('button', { name: /Maren/ })).toBeInTheDocument();
    await user.click(screen.getByTitle('Add Character'));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(name);
    // An empty name is never committed to the story (it would make the file invalid).
    expect(
      Object.values(useApp.getState().story!.codex.entries).some((e) => e.name === 'New character'),
    ).toBe(true);
    expect(screen.getByText('This cannot be empty')).toBeInTheDocument();
    await user.type(name, 'Captain Rook');
    expect(Object.values(useApp.getState().story!.codex.entries).some((e) => e.name === 'Captain Rook')).toBe(
      true,
    );

    await user.click(screen.getByRole('button', { name: 'New entry type' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Type name' }), 'Spell');
    await user.click(within(dialog).getByRole('button', { name: 'Save type' }));
    expect(useApp.getState().story!.codex.templates.map((t) => t.name)).toEqual(['Spell']);
    expect(screen.getByTitle('Add Spell')).toBeInTheDocument();
  });
});

describe('story page', () => {
  it('edits setup, adds a variable and exports a playable HTML file', async () => {
    const { user, platform } = await renderApp();
    await openExample(user);
    await goTo(user, 'Story');
    await user.type(await screen.findByRole('textbox', { name: 'Genre' }), '!');
    expect(useApp.getState().story!.setup.genre).toBe('Cosy mystery!');
    await user.click(screen.getByRole('button', { name: 'Add variable' }));
    expect(useApp.getState().story!.variables).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: /Playable web page/ }));
    await waitFor(() => expect(platform.savedFiles.has('the-lighthouse-keeper.html')).toBe(true));
    expect(platform.savedFiles.get('the-lighthouse-keeper.html')).toContain(
      '<title>The Lighthouse Keeper</title>',
    );
  });
});
