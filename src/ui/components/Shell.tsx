import { Moon, Sun, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { NAV } from '../nav';
import { useApp } from '../state/store';
import { IconButton } from './kit';

export function NavRail({ dark, onToggleTheme }: { dark: boolean; onToggleTheme: () => void }) {
  const page = useApp((s) => s.page);
  const hasStory = useApp((s) => s.story !== null);
  const navigate = useApp((s) => s.navigate);
  const index = NAV.findIndex((n) => n.id === page);
  return (
    <nav className="nav-rail" aria-label="Main">
      <div className="nav-logo" aria-hidden>
        <img src="/icon.png" alt="" width={36} height={36} />
      </div>
      <div className="nav-items">
        <span className="nav-pill" style={{ transform: `translateY(${index * 64}px)` }} aria-hidden />
        {NAV.map((n) => {
          const disabled = n.needsStory && !hasStory;
          return (
            <button
              key={n.id}
              type="button"
              className={`nav-item${page === n.id ? ' active' : ''}`}
              aria-current={page === n.id ? 'page' : undefined}
              disabled={disabled}
              title={disabled ? `${n.label} (open a story first)` : `${n.label} (${n.shortcut})`}
              onClick={() => navigate(n.id)}
            >
              <n.icon size={22} aria-hidden />
              <span>{n.label}</span>
            </button>
          );
        })}
      </div>
      <IconButton
        icon={dark ? Sun : Moon}
        label={`Switch to ${dark ? 'light' : 'dark'} theme (Ctrl+T)`}
        onClick={onToggleTheme}
      />
    </nav>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span>{t.message}</span>
          <IconButton icon={X} label="Dismiss" onClick={() => dismiss(t.id)} />
        </div>
      ))}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="row gap-s wrap">{actions}</div>}
    </header>
  );
}
