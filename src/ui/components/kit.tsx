/**
 * Small, accessible building blocks styled by src/ui/styles.css.
 * They follow the Material 3 look of the rrachitp app kit: rounded cards,
 * pill buttons, chips, segmented controls and stat tiles.
 */
import type { LucideIcon } from 'lucide-react';
import {
  forwardRef,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

type Variant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: LucideIcon;
  small?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'tonal', icon: Icon, small, className = '', children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`btn btn-${variant}${small ? ' btn-small' : ''} ${className}`}
      {...rest}
    >
      {Icon && <Icon size={small ? 15 : 17} aria-hidden />}
      {children && <span>{children}</span>}
    </button>
  );
});

export function IconButton({
  icon: Icon,
  label,
  className = '',
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean }) {
  return (
    <button
      type="button"
      className={`icon-btn${active ? ' active' : ''} ${className}`}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon size={18} aria-hidden />
    </button>
  );
}

export function Card({
  title,
  actions,
  children,
  className = '',
  subtitle,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-header">
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {actions && <div className="row gap-s">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Chip({
  children,
  tone = 'neutral',
  icon: Icon,
  onClick,
  title,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'primary' | 'error' | 'warning' | 'success';
  icon?: LucideIcon;
  onClick?: () => void;
  title?: string;
}) {
  const content = (
    <>
      {Icon && <Icon size={13} aria-hidden />}
      {children}
    </>
  );
  return onClick ? (
    <button type="button" className={`chip chip-${tone} chip-clickable`} onClick={onClick} title={title}>
      {content}
    </button>
  ) : (
    <span className={`chip chip-${tone}`} title={title}>
      {content}
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'selected' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <o.icon size={15} aria-hidden />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <label className="switch-row" htmlFor={id}>
      <span>
        <span className="switch-label">{label}</span>
        {hint && <span className="muted small block">{hint}</span>}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

interface FieldShell {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
}

export function TextField({
  label,
  hint,
  error,
  className = '',
  ...rest
}: FieldShell & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={id}>{label}</label>}
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? `${id}-d` : undefined}
        {...rest}
      />
      {(error || hint) && (
        <span id={`${id}-d`} className={error ? 'field-error' : 'field-hint'}>
          {error || hint}
        </span>
      )}
    </div>
  );
}

/**
 * Text field for values that must never be empty (names, titles). While the
 * user types, an empty draft is allowed; only non-empty values are committed,
 * and leaving the field empty restores the saved value.
 */
export function RequiredTextField({
  value,
  onCommit,
  ...rest
}: FieldShell &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
    value: string;
    onCommit: (v: string) => void;
  }) {
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  // Follow outside changes (undo, AI edits) without an effect-driven loop.
  if (value !== synced) {
    setSynced(value);
    setDraft(value);
  }
  return (
    <TextField
      {...rest}
      value={draft}
      error={draft.trim() ? rest.error : 'This cannot be empty'}
      onChange={(e) => {
        setDraft(e.target.value);
        if (e.target.value.trim()) {
          setSynced(e.target.value);
          onCommit(e.target.value);
        }
      }}
      onBlur={() => {
        if (!draft.trim()) setDraft(value);
      }}
    />
  );
}

export function TextArea({
  label,
  hint,
  error,
  className = '',
  ...rest
}: FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={id}>{label}</label>}
      <textarea
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? `${id}-d` : undefined}
        {...rest}
      />
      {(error || hint) && (
        <span id={`${id}-d`} className={error ? 'field-error' : 'field-hint'}>
          {error || hint}
        </span>
      )}
    </div>
  );
}

export function SelectField({
  label,
  hint,
  className = '',
  children,
  ...rest
}: FieldShell & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      {label && <label htmlFor={id}>{label}</label>}
      <select id={id} {...rest}>
        {children}
      </select>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  tone?: 'error' | 'warning' | 'success';
}) {
  return (
    <div className={`stat-tile${tone ? ` stat-${tone}` : ''}`}>
      {Icon && <Icon size={18} aria-hidden className="stat-icon" />}
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={30} aria-hidden />
      </div>
      <h3>{title}</h3>
      {hint && <p className="muted">{hint}</p>}
      {children && <div className="row gap-s wrap center">{children}</div>}
    </div>
  );
}
