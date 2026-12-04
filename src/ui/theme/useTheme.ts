import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/store';
import { buildScheme, isHexColor, schemeToCssVars, type Scheme } from './color';

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
}

/** Follows the OS light/dark setting; the listener is removed on unmount. */
function useSystemDark(): boolean {
  const [dark, setDark] = useState(systemPrefersDark);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return dark;
}

/** Computes the active scheme and applies it to <html> as CSS variables. */
export function useThemeScheme(): Scheme {
  const theme = useApp((s) => s.settings.theme);
  const platform = useApp((s) => s.platform);
  const systemDark = useSystemDark();
  const [windowsAccent, setWindowsAccent] = useState<string | null>(null);

  useEffect(() => {
    if (!theme.useWindowsAccent || !platform) return;
    let alive = true;
    platform
      .windowsAccent()
      .then((c) => alive && setWindowsAccent(isHexColor(c) ? c : null))
      .catch(() => alive && setWindowsAccent(null));
    return () => {
      alive = false;
    };
  }, [theme.useWindowsAccent, platform]);

  const dark = theme.mode === 'dark' || (theme.mode === 'system' && systemDark);
  const seed = theme.useWindowsAccent && windowsAccent ? windowsAccent : theme.accent;
  const scheme = useMemo(() => buildScheme(seed, dark), [seed, dark]);

  useEffect(() => {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(schemeToCssVars(scheme))) root.style.setProperty(k, v);
    root.dataset.theme = scheme.dark ? 'dark' : 'light';
    root.style.colorScheme = scheme.dark ? 'dark' : 'light';
    platform?.setNativeTheme(scheme.dark).catch(() => undefined);
  }, [scheme, platform]);

  return scheme;
}
