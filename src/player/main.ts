/**
 * Standalone reader embedded in exported HTML files. Built with
 * vite.player.config.ts into src/generated/player.js.
 * Uses only DOM APIs plus the shared core runtime, so behaviour matches Play mode.
 */
import { escapeHtml, renderMarkup } from '../core/markup';
import type { Story } from '../core/model';
import {
  availableChoices,
  canGoBack,
  choose,
  currentPassage,
  goBack,
  isEnding,
  reconcileState,
  startRun,
  type RunState,
} from '../core/runtime';

const SLOTS = 3;

function storage(): Storage | null {
  try {
    const s = window.localStorage;
    s.getItem('x');
    return s;
  } catch {
    return null; // private mode or file:// restrictions
  }
}

export function mountPlayer(root: HTMLElement, story: Story): void {
  let state: RunState = startRun(story);
  const key = (slot: number) => `branchloom:${story.id}:slot${slot}`;

  function render(): void {
    const passage = currentPassage(story, state);
    const { choices } = availableChoices(story, state);
    const ended = isEnding(story, state);
    root.innerHTML = `
      <header>
        <h1>${escapeHtml(story.title)}</h1>
        <div class="tools">
          <button data-act="back" ${canGoBack(state) ? '' : 'disabled'}>Back</button>
          <button data-act="restart">Restart</button>
          <button data-act="saves" ${storage() ? '' : 'disabled title="Saving is not available in this browser"'}>Saves</button>
        </div>
      </header>
      <article aria-live="polite">
        <h2 tabindex="-1">${escapeHtml(passage?.title ?? '')}</h2>
        ${renderMarkup(passage?.body ?? '', state.vars)}
      </article>
      ${
        ended
          ? '<p class="end">The End</p>'
          : `<ol class="choices">${choices
              .map(
                (c, i) =>
                  `<li><button data-choice="${escapeHtml(c.choice.id)}" ${c.enabled ? '' : 'disabled'}>${i < 9 ? `${i + 1}. ` : ''}${escapeHtml(c.choice.label || 'Continue')}</button></li>`,
              )
              .join('')}</ol>`
      }
      <footer>Made with Branchloom</footer>`;
    root.querySelector('h2')?.focus?.();
  }

  function openSaves(): void {
    const s = storage();
    if (!s) return;
    const dialog = document.createElement('dialog');
    const rows: string[] = [];
    for (let i = 1; i <= SLOTS; i++) {
      let label = 'Empty';
      try {
        const raw = s.getItem(key(i));
        if (raw) label = escapeHtml((JSON.parse(raw) as { label?: string }).label ?? 'Saved');
      } catch {
        label = 'Unreadable';
      }
      rows.push(
        `<li><span>Slot ${i}: ${label}</span><span><button data-save="${i}">Save</button> <button data-load="${i}" ${label === 'Empty' ? 'disabled' : ''}>Load</button></span></li>`,
      );
    }
    dialog.innerHTML = `<h3>Saves</h3><ol>${rows.join('')}</ol><button data-close>Close</button>`;
    dialog.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const save = t.getAttribute('data-save');
      const load = t.getAttribute('data-load');
      try {
        if (save) {
          const title = currentPassage(story, state)?.title ?? '';
          s.setItem(
            key(Number(save)),
            JSON.stringify({ label: `${title} · ${new Date().toLocaleString()}`, state }),
          );
        } else if (load) {
          const raw = s.getItem(key(Number(load)));
          if (raw) state = reconcileState(story, (JSON.parse(raw) as { state: RunState }).state).state;
        }
      } catch {
        /* storage full or corrupt slot: ignore, keep playing */
      }
      if (save || load || t.hasAttribute('data-close')) {
        if (typeof dialog.close === 'function') dialog.close();
        dialog.remove();
        render();
      }
    });
    document.body.appendChild(dialog);
    // Older browsers lack <dialog> methods; fall back to the open attribute.
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  root.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    const id = t.getAttribute('data-choice');
    if (id) {
      try {
        state = choose(story, state, id);
      } catch {
        return; // choice became unavailable; ignore the click
      }
    } else if (t.dataset.act === 'back') state = goBack(state);
    else if (t.dataset.act === 'restart') state = startRun(story);
    else if (t.dataset.act === 'saves') return openSaves();
    else return;
    render();
    window.scrollTo?.(0, 0);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return;
    const n = Number(e.key);
    if (n >= 1 && n <= 9) root.querySelectorAll<HTMLButtonElement>('[data-choice]')[n - 1]?.click();
  });
  render();
}

function boot(): void {
  const root = document.getElementById('app');
  const data = document.getElementById('story-data');
  if (!root || !data?.textContent) return;
  try {
    mountPlayer(root, JSON.parse(data.textContent) as Story);
  } catch (e) {
    root.textContent = `This story could not be started: ${e instanceof Error ? e.message : String(e)}`;
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
