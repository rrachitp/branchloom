// @vitest-environment jsdom
/**
 * End-to-end tests for the v0.1.1 / v0.2 features, driving the real <App/>.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryPlatform } from '../../src/platform/platform';
import { App } from '../../src/ui/App';
import { resetAppStore, useApp } from '../../src/ui/state/store';
import { createProvider } from '../../src/ui/state/settings';
import { fakeFetch, jsonResponse, type Call } from '../helpers/fetch';
import { installDomStubs } from './dom-setup';

beforeAll(installDomStubs);
beforeEach(() => resetAppStore());
afterEach(() => {
  cleanup();
  resetAppStore();
});

type User = ReturnType<typeof userEvent.setup>;

async function renderApp(platform = createMemoryPlatform()) {
  const user = userEvent.setup();
  render(<App platform={platform} />);
  await screen.findByRole('heading', { name: 'Your stories' });
  return { user, platform };
}
async function goTo(user: User, name: string) {
  await user.click(
    within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', {
      name: new RegExp(`^${name}`),
    }),
  );
}
async function openExample(user: User) {
  await user.click(await screen.findByRole('button', { name: /Open example story/ }));
  await waitFor(() => expect(useApp.getState().story?.title).toBe('The Lighthouse Keeper'));
}
const reply = (text: string) => jsonResponse({ choices: [{ message: { content: text } }] });

describe('v0.1.1 hardening', () => {
  it('H2: renaming a variable on the Story page updates conditions, effects and text', async () => {
    const { user } = await renderApp();
    await openExample(user);
    await goTo(user, 'Story');
    const name = (await screen.findAllByRole('textbox', { name: 'Variable name' }))[0]!;
    expect(name).toHaveValue('oil');
    await user.clear(name);
    await user.type(name, 'fuel');
    const s = useApp.getState().story!;
    expect(s.variables[0]!.name).toBe('fuel');
    const all = Object.values(s.passages);
    expect(all.some((p) => p.body.includes('{{fuel}}'))).toBe(true);
    expect(all.some((p) => p.body.includes('{{oil}}'))).toBe(false);
    expect(
      all.flatMap((p) => p.choices).some((c) => /\bfuel\b/.test(c.condition) || /\bfuel\b/.test(c.effects)),
    ).toBe(true);
    expect(all.flatMap((p) => p.choices).some((c) => /\boil\b/.test(c.condition + c.effects))).toBe(false);
  });

  it('H3: the Delete key removes the selected passage after confirming, but not while typing', async () => {
    const { user } = await renderApp();
    await openExample(user);
    const before = Object.keys(useApp.getState().story!.passages).length;
    // Typing in a field must not trigger it.
    await user.click(screen.getByRole('textbox', { name: 'Title' }));
    await user.keyboard('{Backspace}');
    expect(screen.queryByRole('dialog', { name: 'Delete passage?' })).not.toBeInTheDocument();
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('{Delete}');
    const dialog = await screen.findByRole('dialog', { name: 'Delete passage?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(Object.keys(useApp.getState().story!.passages)).toHaveLength(before - 1);
  });
});

describe('W1 Grow branch', () => {
  it('drafts a branch, lets the author review it, and adds accepted drafts in one undo step', async () => {
    const platform = createMemoryPlatform();
    platform.fetch = fakeFetch(
      reply('[{"label":"Signal the ship","idea":"x"},{"label":"Climb higher","idea":"y"}]'),
      reply('TITLE: The signal\n\nYou swing the lantern.'),
      reply('TITLE: Higher still\n\nThe wind howls.'),
    );
    const { user } = await renderApp(platform);
    act(() =>
      useApp.getState().updateSettings((s) => ({
        ...s,
        ai: {
          ...s.ai,
          providers: s.ai.providers.map((p) => ({ ...p, model: 'llama3' })),
          grow: { depth: 1, breadth: 2, maxPassages: 2 },
        },
      })),
    );
    await openExample(user);
    await user.click(screen.getByRole('radio', { name: 'Grow branch' }));
    const before = Object.keys(useApp.getState().story!.passages).length;
    await user.click(screen.getByRole('button', { name: 'Grow branch' }));
    const titles = await screen.findAllByRole('textbox', { name: 'Draft title' });
    expect(titles.map((t) => (t as HTMLInputElement).value)).toEqual(['The signal', 'Higher still']);
    expect(Object.keys(useApp.getState().story!.passages)).toHaveLength(before); // nothing added yet
    expect(screen.getByText(/2 drafts from 3 requests/)).toBeInTheDocument();

    await user.clear(titles[0]!);
    await user.type(titles[0]!, 'Lantern signal');
    const queue = screen.getByLabelText('Review queue');
    const accepts = within(queue).getAllByRole('button', { name: 'Accept' });
    await user.click(accepts[0]!);
    await user.click(within(queue).getAllByRole('button', { name: 'Reject' })[1]!);
    await user.click(screen.getByRole('button', { name: 'Add 1 accepted passage to story' }));
    const after = useApp.getState().story!;
    expect(Object.keys(after.passages)).toHaveLength(before + 1);
    expect(
      Object.values(after.passages).some(
        (p) => p.title === 'Lantern signal' && p.body === 'You swing the lantern.',
      ),
    ).toBe(true);
    act(() => useApp.getState().undo());
    expect(Object.keys(useApp.getState().story!.passages)).toHaveLength(before);
  });
});

describe('W2 model routing', () => {
  it('sends quick tasks to the provider chosen for them', async () => {
    const calls: string[] = [];
    const platform = createMemoryPlatform();
    platform.fetch = fakeFetch((c: Call) => {
      calls.push(c.url);
      return reply('[{"label":"A","idea":""}]');
    });
    const { user } = await renderApp(platform);
    const small = { ...createProvider('lmstudio'), id: 'prov_small', name: 'Small', model: 'tiny' };
    act(() =>
      useApp.getState().updateSettings((s) => ({
        ...s,
        ai: { ...s.ai, providers: [...s.ai.providers.map((p) => ({ ...p, model: 'big' })), small] },
      })),
    );
    await goTo(user, 'Settings');
    await user.selectOptions(await screen.findByRole('combobox', { name: /Quick tasks/ }), 'prov_small');
    expect(useApp.getState().settings.ai.routing.quick).toBe('prov_small');
    await goTo(user, 'Library');
    await openExample(user);
    await user.click(screen.getByRole('radio', { name: 'AI' }));
    await user.click(screen.getByRole('button', { name: 'Suggest choices' }));
    await screen.findByRole('checkbox', { name: /A/ });
    expect(calls[0]).toBe('http://localhost:1234/v1/chat/completions');
  });
});

describe('W3 prompt templates', () => {
  it('appear in advanced mode, are saved as custom and can be reset', async () => {
    const { user } = await renderApp();
    await goTo(user, 'Settings');
    expect(screen.queryByText('Prompt templates')).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: /Advanced mode/ }));
    const area = await screen.findByRole('textbox', { name: 'Template text' });
    await user.clear(area);
    await user.type(area, 'Keep going with {{{{title}}.');
    expect(useApp.getState().settings.ai.templates.continue).toBe('Keep going with {{title}}.');
    await user.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(useApp.getState().settings.ai.templates.continue).toBeUndefined();
  });
});

describe('W4 layout', () => {
  it('Arrange lays out the whole map as one undo step', async () => {
    const { user } = await renderApp();
    await openExample(user);
    const before = JSON.stringify(Object.values(useApp.getState().story!.passages).map((p) => p.position));
    await user.click(screen.getByRole('button', { name: 'Arrange' }));
    const after = Object.values(useApp.getState().story!.passages).map((p) => p.position);
    expect(JSON.stringify(after)).not.toBe(before);
    expect(useApp.getState().story!.passages[useApp.getState().story!.startPassageId!]!.position).toEqual({
      x: 0,
      y: 0,
    });
    act(() => useApp.getState().undo());
    expect(JSON.stringify(Object.values(useApp.getState().story!.passages).map((p) => p.position))).toBe(
      before,
    );
    expect(screen.getByRole('button', { name: 'Tidy branch' })).toBeInTheDocument();
  });
});

describe('W5 search', () => {
  it('Ctrl+Shift+F finds text, jumps to the passage, and replaces all', async () => {
    const { user } = await renderApp();
    await openExample(user);
    await user.keyboard('{Control>}{Shift>}f{/Shift}{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Search the story' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Find' }), 'logbook');
    const hit = await within(dialog).findByRole('button', { name: /Search the keeper's desk first/ });
    await user.type(within(dialog).getByRole('textbox', { name: 'Replace with' }), 'diary');
    await user.click(within(dialog).getByRole('button', { name: /Replace all/ }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Replace all?' })).getByRole('button', {
        name: /Replace/,
      }),
    );
    expect(Object.values(useApp.getState().story!.passages).some((p) => p.body.includes('logbook'))).toBe(
      false,
    );
    expect(Object.values(useApp.getState().story!.passages).some((p) => p.body.includes('diary'))).toBe(true);
    void hit;
  });

  it('opens codex entries from results', async () => {
    const { user } = await renderApp();
    await openExample(user);
    await user.click(screen.getByRole('button', { name: /^Search/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Search the story' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Find' }), 'lamp-lighter');
    await user.click(await within(dialog).findByRole('button', { name: /Maren/ }));
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Maren');
  });
});

describe('W6 templates', () => {
  it('creates a new story from the Mystery template', async () => {
    const { user } = await renderApp();
    await user.click(screen.getAllByRole('button', { name: /New story/ })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'New story' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Who took the cake?');
    await user.click(within(dialog).getByRole('radio', { name: /Mystery/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(useApp.getState().story?.title).toBe('Who took the cake?'));
    const s = useApp.getState().story!;
    expect(s.variables.map((v) => v.name)).toEqual(['clues']);
    expect(s.codex.templates.map((t) => t.name)).toEqual(['Clue']);
    expect(Object.keys(s.passages)).toHaveLength(6);
    expect(screen.getByText('No problems found')).toBeInTheDocument();
  });
});
