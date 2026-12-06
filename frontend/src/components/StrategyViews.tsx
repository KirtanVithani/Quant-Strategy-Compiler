import clsx from 'clsx'
import { AlertTriangle, HelpCircle, Info, LogIn, LogOut, Sigma, XOctagon } from 'lucide-react'
import type { Clarification, CompileResult } from '../api/types'
import { useWorkspace } from '../context/Workspace'
import { Badge } from './ui'

const SEV = {
  error: { icon: XOctagon, tone: 'text-rose-q', ring: 'border-rose-q/30 bg-rose-q/[0.06]', label: 'Error' },
  question: { icon: HelpCircle, tone: 'text-amber-q', ring: 'border-amber-q/30 bg-amber-q/[0.06]', label: 'Needs clarification' },
  warning: { icon: AlertTriangle, tone: 'text-amber-q', ring: 'border-ink-600 bg-ink-900/60', label: 'Warning' },
  assumption: { icon: Info, tone: 'text-iris-300', ring: 'border-ink-700 bg-ink-900/40', label: 'Assumption' },
} as const

export function Clarifications({ items, onApply }: { items: Clarification[]; onApply?: (span: string, replacement: string) => void }) {
  const order = { error: 0, question: 1, warning: 2, assumption: 3 }
  const sorted = [...items].sort((a, b) => order[a.severity] - order[b.severity])
  if (!sorted.length) return null
  return (
    <div className="space-y-2">
      {sorted.map((c, i) => {
        const s = SEV[c.severity]
        const Icon = s.icon
        return (
          <div key={`${c.code}-${i}`} className={clsx('rounded-xl border px-3.5 py-2.5', s.ring)}>
            <div className="flex items-start gap-2.5">
              <Icon className={clsx('mt-0.5 h-4 w-4 shrink-0', s.tone)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={clsx('text-[11px] font-semibold uppercase tracking-wider', s.tone)}>{s.label}</span>
                  {c.section !== 'general' && <Badge tone={c.section === 'entry' ? 'mint' : 'rose'}>{c.section}</Badge>}
                </div>
                <p className="mt-0.5 text-[13px] leading-relaxed text-ink-200">{c.message}</p>
                {c.options.length > 0 && c.span && onApply && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {c.options.map((o) => (
                      <button
                        key={o.label}
                        onClick={() => onApply(c.span!, o.replacement)}
                        className="rounded-lg border border-ink-600 bg-ink-800 px-2.5 py-1 text-xs text-ink-100 transition hover:border-mint-400/50 hover:text-mint-300"
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function Overview({ compiled }: { compiled: CompileResult }) {
  const { evaluation, evaluationStale } = useWorkspace()
  const counts = new Map((evaluation && !evaluationStale ? evaluation.conditions : []).map((c) => [c.id, c.counts]))
  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2">
        {(['entry', 'exit'] as const).map((s) => (
          <div key={s} className="rounded-xl border border-ink-700 bg-ink-900/50 p-4">
            <div className="mb-2 flex items-center gap-2">
              {s === 'entry' ? <LogIn className="h-4 w-4 text-mint-400" /> : <LogOut className="h-4 w-4 text-rose-q" />}
              <span className="label">{s === 'entry' ? 'Entry rule' : 'Exit rule'}</span>
            </div>
            {compiled.summary[s] ? (
              <p className="text-sm leading-relaxed text-ink-50">{compiled.summary[s]}</p>
            ) : (
              <p className="text-sm italic text-ink-400">Not defined</p>
            )}
          </div>
        ))}
      </div>

      <div>
        <div className="label mb-2">Indicators detected</div>
        <div className="flex flex-wrap gap-2">
          {compiled.indicators.length === 0 && <span className="text-sm text-ink-400">None</span>}
          {compiled.indicators.map((i) => (
            <span key={i.key} className="rounded-lg bg-iris-500/10 px-2.5 py-1 font-mono text-xs text-iris-300 ring-1 ring-iris-400/25">
              {i.label}
            </span>
          ))}
        </div>
      </div>

      <div>
        <div className="label mb-2">Conditions</div>
        <div className="overflow-hidden rounded-xl border border-ink-700">
          <table className="w-full text-sm">
            <thead className="bg-ink-900/70 text-left text-[11px] uppercase tracking-wider text-ink-400">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Rule</th>
                <th className="px-3 py-2 font-medium">Condition</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Type</th>
                {counts.size > 0 && <th className="px-3 py-2 text-right font-medium">True bars</th>}
              </tr>
            </thead>
            <tbody>
              {compiled.conditions.map((c, i) => (
                <tr key={c.id} className="border-t border-ink-700/70">
                  <td className="px-3 py-2 font-mono text-xs text-ink-400">C{i + 1}</td>
                  <td className="px-3 py-2">
                    <Badge tone={c.section === 'entry' ? 'mint' : 'rose'}>{c.section}</Badge>
                  </td>
                  <td className="px-3 py-2 text-ink-100">{c.text}</td>
                  <td className="hidden px-3 py-2 text-xs text-ink-400 sm:table-cell">{c.type === 'cross' ? 'crossover (event)' : 'comparison (state)'}</td>
                  {counts.size > 0 && <td className="px-3 py-2 text-right font-mono text-xs text-mint-300">{counts.get(c.id)?.true ?? '–'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function MathPanel({ compiled }: { compiled: CompileResult }) {
  const m = compiled.math
  return (
    <div className="space-y-6">
      {(['entry', 'exit'] as const).map(
        (s) =>
          m[s] && (
            <div key={s} className="rounded-xl border border-ink-700 bg-ink-950 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="label">{s === 'entry' ? 'Entry signal' : 'Exit signal'}</span>
                <span className="text-[11px] text-ink-400">needs ≈ {m[s]!.warmup + 1} bars of history</span>
              </div>
              <div className="font-mono text-base text-mint-300">{m[s]!.compact}</div>
              <div className="mt-2 overflow-x-auto font-mono text-[12.5px] leading-relaxed whitespace-nowrap text-ink-200">{m[s]!.expanded}</div>
            </div>
          ),
      )}

      <div>
        <div className="label mb-2">Conditions</div>
        <div className="space-y-2">
          {m.conditions.map((c) => (
            <div key={c.id} className="rounded-xl border border-ink-700 bg-ink-900/50 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-ink-700 px-1.5 py-0.5 font-mono text-xs text-ink-50">{c.label}</span>
                <Badge tone={c.section === 'entry' ? 'mint' : 'rose'}>{c.section}</Badge>
                <span className="text-sm text-ink-200">{c.text}</span>
              </div>
              <div className="mt-2 overflow-x-auto font-mono text-[13px] whitespace-nowrap text-iris-300">{c.expression}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-400">{c.explanation}</p>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="label mb-2 flex items-center gap-1.5">
          <Sigma className="h-3.5 w-3.5" /> Indicator definitions
        </div>
        <div className="grid gap-2 xl:grid-cols-2">
          {m.definitions.map((d) => (
            <div key={d.key} className="rounded-xl border border-ink-700 bg-ink-900/50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm text-ink-50">{d.label}</span>
                <Badge tone="slate">{d.unit}</Badge>
              </div>
              <div className="mt-2 overflow-x-auto rounded-lg bg-ink-950 px-3 py-2 font-mono text-[12px] whitespace-nowrap text-mint-300">{d.formula}</div>
              <p className="mt-2 text-xs leading-relaxed text-ink-300">{d.explanation}</p>
              {d.warmup > 0 && <p className="mt-1 text-[11px] text-ink-400">First {d.warmup} bar(s) have no value yet (warm-up).</p>}
            </div>
          ))}
        </div>
      </div>

      <ul className="space-y-1.5 rounded-xl border border-ink-700 bg-ink-900/40 p-4 text-xs leading-relaxed text-ink-300">
        {m.notes.map((n, i) => (
          <li key={i} className="flex gap-2">
            <span className="text-mint-400">•</span>
            {n}
          </li>
        ))}
      </ul>
    </div>
  )
}
