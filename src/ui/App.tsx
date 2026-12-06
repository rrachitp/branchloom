import { Component, lazy, Suspense, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { checkForUpdate } from '../core/updates';
import type { Platform } from '../platform/platform';
import { Button, EmptyState } from './components/kit';
import { SearchDialog } from './components/SearchDialog';
import { NavRail, Toasts } from './components/Shell';
import { NAV } from './nav';
import { LibraryPage } from './pages/LibraryPage';
import { useApp } from './state/store';
import { useThemeScheme } from './theme/useTheme';
import { APP_VERSION } from './version';
import { Search, TriangleAlert } from 'lucide-react';

// Pages other than the library load on demand (H5), so the window appears faster.
const StoryPage = lazy(() => import('./pages/StoryPage').then((m) => ({ default: m.StoryPage })));
const MapPage = lazy(() => import('./pages/map/MapPage').then((m) => ({ default: m.MapPage })));
const CodexPage = lazy(() => import('./pages/CodexPage').then((m) => ({ default: m.CodexPage })));
const PlayPage = lazy(() => import('./pages/PlayPage').then((m) => ({ default: m.PlayPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function PageLoading() {
  return <div className="page page-loading" aria-busy="true" aria-label="Loading" />;
}

/** Keeps one broken page from taking down the whole app. Unsaved work is flushed first. */
class PageBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page crashed', error, info.componentStack);
    void useApp.getState().saveNow();
  }
  override componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  override render() {
    if (this.state.error) {
      return (
        <div className="page">
          <EmptyState
            icon={TriangleAlert}
            title="Something went wrong on this page"
            hint={`Your story was saved. ${this.state.error.message}`}
          >
            <Button onClick={() => this.setState({ error: null })}>Try again</Button>
            <Button variant="text" onClick={() => useApp.getState().navigate('library')}>
              Back to library
            </Button>
          </EmptyState>
        </div>
      );
    }
    return this.props.children;
  }
}

function isTextInput(el: EventTarget | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
  );
}

function useShortcuts(dark: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const st = useApp.getState();
      const k = e.key.toLowerCase();
      if (k === 'f' && e.shiftKey) {
        e.preventDefault();
        st.setSearchOpen(true);
      } else if (k === 's') {
        e.preventDefault();
        void st.saveNow();
      } else if (k === 't') {
        e.preventDefault();
        st.updateSettings((s) => ({ ...s, theme: { ...s.theme, mode: dark ? 'light' : 'dark' } }));
      } else if ((k === 'z' || k === 'y') && !isTextInput(e.target)) {
        // Inside text fields the browser's own undo handles typing.
        e.preventDefault();
        if (k === 'y' || e.shiftKey) st.redo();
        else st.undo();
      } else if (/^[1-6]$/.test(e.key)) {
        e.preventDefault();
        st.navigate(NAV[Number(e.key) - 1]!.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dark]);
}

function SaveIndicator() {
  const saveState = useApp((s) => s.saveState);
  const saveError = useApp((s) => s.saveError);
  const title = useApp((s) => s.story?.title);
  const saveNow = useApp((s) => s.saveNow);
  const setSearchOpen = useApp((s) => s.setSearchOpen);
  if (!title) return null;
  const text = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Save failed' }[
    saveState
  ];
  return (
    <div className="topbar">
      <strong className="topbar-title">{title}</strong>
      <button
        type="button"
        className={`save-state save-${saveState}`}
        onClick={() => void saveNow()}
        title={saveError ?? 'Ctrl+S saves now'}
      >
        {text}
      </button>
      <span className="grow" />
      <Button
        small
        variant="text"
        icon={Search}
        title="Search and replace (Ctrl+Shift+F)"
        onClick={() => setSearchOpen(true)}
      >
        Search
      </Button>
    </div>
  );
}

export function App({ platform }: { platform: Platform }) {
  const page = useApp((s) => s.page);
  const hasStory = useApp((s) => s.story !== null);
  const scheme = useThemeScheme();
  useShortcuts(scheme.dark);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    void useApp
      .getState()
      .init(platform)
      .then(() => {
        const { settings, toast } = useApp.getState();
        if (cancelled || !settings.updates.checkOnStart || platform.kind !== 'tauri') return;
        checkForUpdate(APP_VERSION, platform.fetch, ctrl.signal)
          .then(
            (u) =>
              !cancelled &&
              u.available &&
              toast(`Branchloom ${u.latest} is available. See Settings → Updates.`, 'info'),
          )
          .catch(() => undefined);
      });
    // Make sure the latest edits are on disk before the window closes.
    const off = platform.onBeforeClose(() => useApp.getState().saveNow());
    return () => {
      cancelled = true;
      ctrl.abort();
      off();
    };
  }, [platform]);

  const effectivePage = !hasStory && page !== 'settings' ? 'library' : page;
  const content = {
    library: <LibraryPage />,
    story: <StoryPage />,
    map: <MapPage />,
    codex: <CodexPage />,
    play: <PlayPage />,
    settings: <SettingsPage />,
  }[effectivePage];

  return (
    <div className="app">
      <NavRail
        dark={scheme.dark}
        onToggleTheme={() =>
          useApp
            .getState()
            .updateSettings((s) => ({ ...s, theme: { ...s.theme, mode: scheme.dark ? 'light' : 'dark' } }))
        }
      />
      <main className="main">
        <SaveIndicator />
        <PageBoundary resetKey={effectivePage}>
          <Suspense fallback={<PageLoading />}>{content}</Suspense>
        </PageBoundary>
      </main>
      <SearchDialog />
      <Toasts />
    </div>
  );
}
