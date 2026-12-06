import clsx from 'clsx'
import {
  BookOpen,
  Bot,
  CheckCircle2,
  Database,
  FlaskConical,
  GraduationCap,
  Info,
  LayoutDashboard,
  Library,
  Menu,
  PenLine,
  SearchCode,
  X,
  XCircle,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { api } from '../../api/client'
import { useWorkspace } from '../../context/Workspace'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/editor', label: 'Strategy Editor', icon: PenLine },
  { to: '/playground', label: 'Testing Playground', icon: FlaskConical },
  { to: '/scenarios', label: 'Scenario Explorer', icon: SearchCode },
  { to: '/data', label: 'Data Import', icon: Database },
  { to: '/library', label: 'Strategy Library', icon: Library },
  { to: '/learn', label: 'Indicator Guide', icon: GraduationCap },
  { to: '/settings', label: 'AI Settings', icon: Bot },
]

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0">
        <rect width="32" height="32" rx="9" fill="#111622" stroke="#252e42" />
        <path d="M6 22 L12 15 L17 19 L26 9" fill="none" stroke="#38e1b0" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="26" cy="9" r="2.4" fill="#8e9bff" />
      </svg>
      <div className="leading-tight">
        <div className="text-sm font-semibold tracking-tight text-ink-50">Quant Strategy</div>
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-mint-400">Compiler</div>
      </div>
    </div>
  )
}

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="space-y-0.5">
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            clsx(
              'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition',
              isActive ? 'bg-ink-750 text-ink-50 ring-1 ring-ink-600' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-50',
            )
          }
        >
          {({ isActive }) => (
            <>
              <Icon className={clsx('h-4 w-4', isActive ? 'text-mint-400' : 'text-ink-400 group-hover:text-ink-200')} />
              {label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

function ApiStatus() {
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    const check = () => api.health().then(() => alive && setOk(true)).catch(() => alive && setOk(false))
    check()
    const t = setInterval(check, 20000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])
  return (
    <div className="flex items-center gap-2 text-xs text-ink-400">
      <span className={clsx('h-2 w-2 rounded-full', ok === null ? 'bg-ink-500' : ok ? 'bg-mint-400 shadow-[0_0_8px_#38e1b0]' : 'bg-rose-q')} />
      {ok === null ? 'Connecting…' : ok ? 'Engine online · local' : 'API offline'}
    </div>
  )
}

function Toasts() {
  const { toasts, dismissToast } = useWorkspace()
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className="card pointer-events-auto flex items-start gap-3 px-4 py-3 text-sm">
          {t.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mint-400" />
          ) : t.kind === 'error' ? (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-q" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-iris-400" />
          )}
          <span className="flex-1 text-ink-100">{t.message}</span>
          <button onClick={() => dismissToast(t.id)} className="text-ink-400 hover:text-ink-50" aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setOpen(false), [loc.pathname])
  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-ink-700/70 bg-ink-950/60 px-4 py-5 lg:flex">
        <Logo />
        <div className="mt-8 flex-1">
          <div className="label mb-2 px-3">Workspace</div>
          <Nav />
        </div>
        <div className="space-y-3 rounded-xl border border-ink-700/70 bg-ink-850 p-3">
          <ApiStatus />
          <p className="flex gap-2 text-[11px] leading-relaxed text-ink-400">
            <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Educational research tool. No live data, no broker connection, no trade recommendations.
          </p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex items-center justify-between border-b border-ink-700/70 bg-ink-900/85 px-4 py-3 backdrop-blur lg:hidden">
          <Logo />
          <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-ink-200 hover:bg-ink-800" aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
        </header>
        {open && (
          <div className="fixed inset-0 z-50 bg-black/60 lg:hidden" onClick={() => setOpen(false)}>
            <div className="h-full w-72 border-r border-ink-700 bg-ink-900 p-4" onClick={(e) => e.stopPropagation()}>
              <div className="mb-6 flex items-center justify-between">
                <Logo />
                <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-ink-300 hover:bg-ink-800" aria-label="Close menu">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <Nav onNavigate={() => setOpen(false)} />
              <div className="mt-6 px-3">
                <ApiStatus />
              </div>
            </div>
          </div>
        )}
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      <Toasts />
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 font-mono text-[11px] uppercase tracking-[0.18em] text-mint-400">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-ink-50 sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-3xl text-sm text-ink-300">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
