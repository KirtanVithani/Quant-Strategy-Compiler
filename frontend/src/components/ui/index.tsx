import clsx from 'clsx'
import { Loader2, X } from 'lucide-react'
import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle'
type Size = 'sm' | 'md'

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium transition select-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-400/40',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        variant === 'primary' && 'bg-mint-400 text-ink-950 hover:bg-mint-300 shadow-[0_0_0_1px_rgba(56,225,176,0.4),0_8px_20px_-8px_rgba(56,225,176,0.6)]',
        variant === 'secondary' && 'border border-ink-600 bg-ink-800 text-ink-100 hover:border-ink-500 hover:bg-ink-750',
        variant === 'ghost' && 'text-ink-300 hover:bg-ink-800 hover:text-ink-50',
        variant === 'subtle' && 'bg-ink-800/70 text-ink-200 hover:bg-ink-700 hover:text-ink-50',
        variant === 'danger' && 'border border-rose-q/40 bg-rose-q/10 text-rose-q hover:bg-rose-q/20',
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={clsx('card', className)}>{children}</section>
}

export function CardHeader({ title, icon, actions, subtitle }: { title: ReactNode; icon?: ReactNode; actions?: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="card-header">
      <div className="flex min-w-0 items-center gap-2.5">
        {icon && <span className="text-mint-400">{icon}</span>}
        <div className="min-w-0">
          <h2 className="card-title truncate">{title}</h2>
          {subtitle && <p className="truncate text-xs text-ink-400">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}

const BADGE: Record<string, string> = {
  mint: 'bg-mint-400/12 text-mint-300 ring-mint-400/25',
  iris: 'bg-iris-500/12 text-iris-300 ring-iris-400/25',
  amber: 'bg-amber-q/12 text-amber-q ring-amber-q/25',
  rose: 'bg-rose-q/12 text-rose-q ring-rose-q/25',
  sky: 'bg-sky-q/12 text-sky-q ring-sky-q/25',
  slate: 'bg-ink-700/60 text-ink-200 ring-ink-500/40',
}

export function Badge({ tone = 'slate', className, children }: { tone?: keyof typeof BADGE; className?: string; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', BADGE[tone], className)}>
      {children}
    </span>
  )
}

export function ResultBadge({ value, size = 'md' }: { value: boolean | null | undefined; size?: 'sm' | 'md' }) {
  const cls = size === 'sm' ? 'px-1.5 py-0 text-[10px]' : 'px-2 py-0.5 text-[11px]'
  if (value === true)
    return <span className={clsx('rounded-md bg-mint-400/15 font-mono font-semibold text-mint-300 ring-1 ring-inset ring-mint-400/30', cls)}>TRUE</span>
  if (value === false)
    return <span className={clsx('rounded-md bg-rose-q/12 font-mono font-semibold text-rose-q ring-1 ring-inset ring-rose-q/30', cls)}>FALSE</span>
  return <span className={clsx('rounded-md bg-amber-q/12 font-mono font-semibold text-amber-q ring-1 ring-inset ring-amber-q/30', cls)}>N/A</span>
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { id: T; label: ReactNode; icon?: ReactNode; count?: number }[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <div role="tablist" className={clsx('flex gap-1 overflow-x-auto rounded-xl bg-ink-900/80 p-1 ring-1 ring-ink-700', className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={clsx(
            'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition',
            value === t.id ? 'bg-ink-700 text-ink-50 shadow-sm' : 'text-ink-300 hover:text-ink-50',
          )}
        >
          {t.icon}
          {t.label}
          {t.count !== undefined && <span className="rounded bg-ink-600/70 px-1 font-mono text-[10px] text-ink-200">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: ReactNode; hint?: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-ink-900 p-1 ring-1 ring-ink-700">
      {options.map((o) => (
        <button
          key={String(o.value)}
          title={o.hint}
          onClick={() => onChange(o.value)}
          className={clsx(
            'flex-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition',
            o.value === value ? 'bg-mint-400/15 text-mint-300 ring-1 ring-mint-400/30' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-50',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('h-4 w-4 animate-spin text-ink-300', className)} />
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-ink-800 text-ink-300 ring-1 ring-ink-600">{icon}</div>
      <div>
        <h3 className="text-sm font-semibold text-ink-50">{title}</h3>
        {children && <p className="mx-auto mt-1 max-w-md text-sm text-ink-400">{children}</p>}
      </div>
      {action}
    </div>
  )
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={clsx('card flex max-h-[90vh] w-full flex-col rounded-b-none sm:rounded-2xl', wide ? 'max-w-4xl' : 'max-w-lg')}
      >
        <div className="card-header">
          <h2 className="card-title">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-ink-400 hover:bg-ink-700 hover:text-ink-50" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-700/70 px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Stat({ label, value, hint, tone = 'slate', icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'mint' | 'iris' | 'amber' | 'rose' | 'slate' | 'sky'; icon?: ReactNode }) {
  const color = { mint: 'text-mint-300', iris: 'text-iris-300', amber: 'text-amber-q', rose: 'text-rose-q', slate: 'text-ink-50', sky: 'text-sky-q' }[tone]
  return (
    <div className="card relative overflow-hidden px-4 py-3.5">
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        {icon && <span className="text-ink-500">{icon}</span>}
      </div>
      <div className={clsx('mt-1.5 font-mono text-2xl font-semibold tracking-tight tabular-nums', color)}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-ink-400">{hint}</div>}
    </div>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-400">{hint}</span>}
    </label>
  )
}

export function ErrorBox({ message, details }: { message: string; details?: string[] }) {
  return (
    <div className="rounded-xl border border-rose-q/30 bg-rose-q/8 px-4 py-3 text-sm text-rose-q">
      <p className="font-medium">{message}</p>
      {details && details.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-rose-q/90">
          {details.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
