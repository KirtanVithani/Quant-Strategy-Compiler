import { ArrowRight, Binary, Code2, Database, FileText, FlaskConical, GitBranch, Library, Network, PenLine, SearchCode, Sigma, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/client'
import type { Dashboard as D } from '../api/types'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, Spinner, Stat } from '../components/ui'
import { useWorkspace } from '../context/Workspace'
import { timeAgo } from './Library'

const PIPELINE = [
  { icon: FileText, title: 'Plain English', text: '“Enter when the 20 MA crosses above the 50 MA…”' },
  { icon: Binary, title: 'Parse', text: 'Indicators, thresholds, AND / OR / NOT, ambiguities' },
  { icon: Network, title: 'Logic tree', text: 'Structured JSON & an editable flow diagram' },
  { icon: Sigma, title: 'Formulas', text: 'Exact maths with beginner explanations' },
  { icon: Code2, title: 'Python', text: 'Readable, commented pandas pseudocode' },
  { icon: FlaskConical, title: 'Test', text: 'Bar-by-bar evaluation on synthetic or CSV data' },
]

const BAR_COLORS = ['#38e1b0', '#8e9bff', '#5cc8ff', '#f5b94a', '#c18bff', '#f2707a']

export default function Dashboard() {
  const ws = useWorkspace()
  const navigate = useNavigate()
  const [d, setD] = useState<D | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    api.dashboard().then(setD).catch((e) => setErr((e as Error).message))
  }, [])

  return (
    <div className="space-y-6">
      <section className="card relative overflow-hidden">
        <div className="grid-bg absolute inset-0 opacity-60" />
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-mint-400/10 blur-3xl" />
        <div className="absolute -bottom-32 right-40 h-72 w-72 rounded-full bg-iris-500/10 blur-3xl" />
        <div className="relative grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <Badge tone="mint" className="mb-3"><Sparkles className="h-3 w-3" /> Educational quant research</Badge>
            <h1 className="text-3xl font-semibold tracking-tight text-ink-50 sm:text-4xl">
              From a trading idea<br className="hidden sm:block" /> to <span className="text-mint-400">precise logic</span>.
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-300">
              Describe a strategy in everyday language. The compiler turns it into structured conditions, formulas and Python — then lets you see, bar by bar, exactly when and why each rule is true. Runs fully offline, no API keys.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="primary" icon={<PenLine className="h-4 w-4" />} onClick={() => navigate('/editor')}>
                {ws.compiled ? 'Continue editing' : 'Describe a strategy'}
              </Button>
              <Button icon={<FlaskConical className="h-4 w-4" />} onClick={() => navigate('/playground')}>Testing playground</Button>
            </div>
          </div>
          <div className="rounded-2xl border border-ink-700 bg-ink-950/80 p-4 font-mono text-[12px] leading-relaxed shadow-2xl">
            <div className="mb-2 flex gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-q/70" /><span className="h-2.5 w-2.5 rounded-full bg-amber-q/70" /><span className="h-2.5 w-2.5 rounded-full bg-mint-400/70" /></div>
            <div className="text-ink-400"># you write</div>
            <div className="text-ink-100">Enter when the 20 SMA crosses above the 50 SMA and volatility is below 2%.</div>
            <div className="mt-2 text-ink-400"># compiler produces</div>
            <div className="text-iris-300">Entry(t) = [SMA₂₀(t) &gt; SMA₅₀(t)] ∧ [SMA₂₀(t−1) ≤ SMA₅₀(t−1)]</div>
            <div className="pl-[4.6rem] text-iris-300">∧ σ₂₀(t) &lt; 0.02</div>
            <div className="mt-2 text-mint-300">entry_signal = c1 &amp; c2</div>
          </div>
        </div>
      </section>

      {err && <ErrorBox message={err} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Saved strategies" value={d?.counts.strategies ?? '–'} icon={<Library className="h-4 w-4" />} tone="mint" />
        <Stat label="Conditions defined" value={d?.counts.conditions ?? '–'} icon={<GitBranch className="h-4 w-4" />} tone="iris" />
        <Stat label="Test runs" value={d?.counts.experiments ?? '–'} icon={<FlaskConical className="h-4 w-4" />} tone="sky" />
        <Stat label="CSV datasets" value={d?.counts.datasets ?? '–'} icon={<Database className="h-4 w-4" />} tone="amber" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { to: '/editor', icon: PenLine, title: 'Strategy editor', text: 'Write rules in plain English' },
          { to: '/scenarios', icon: SearchCode, title: 'Scenario explorer', text: 'Why is a rule true or false?' },
          { to: '/data', icon: Database, title: 'Import CSV', text: 'Test on your own OHLCV data' },
          { to: '/learn', icon: Sigma, title: 'Indicator guide', text: 'Formulas explained simply' },
        ].map((a) => (
          <Link key={a.to} to={a.to} className="card group flex items-center gap-4 px-4 py-4 transition hover:border-ink-500">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-ink-800 text-mint-400 ring-1 ring-ink-600"><a.icon className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-ink-50">{a.title}</div>
              <div className="truncate text-xs text-ink-400">{a.text}</div>
            </div>
            <ArrowRight className="h-4 w-4 text-ink-500 transition group-hover:translate-x-0.5 group-hover:text-mint-400" />
          </Link>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader title="Recent strategies" icon={<Library className="h-4 w-4" />} actions={<Link to="/library" className="text-xs text-mint-400 hover:underline">View all</Link>} />
          {!d ? (
            <div className="grid h-40 place-items-center"><Spinner /></div>
          ) : d.recent_strategies.length === 0 ? (
            <EmptyState icon={<Library className="h-5 w-5" />} title="No strategies yet">Save your first strategy from the editor.</EmptyState>
          ) : (
            <div className="divide-y divide-ink-700/70">
              {d.recent_strategies.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    ws.loadStrategy(s)
                    navigate('/editor')
                  }}
                  className="flex w-full items-center gap-4 px-5 py-3.5 text-left transition hover:bg-ink-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-ink-50">{s.name}</div>
                    <div className="truncate text-xs text-ink-400">{s.compiled?.summary?.entry}</div>
                  </div>
                  <div className="hidden shrink-0 gap-1 md:flex">
                    {s.tags.slice(0, 2).map((t) => <Badge key={t} tone="iris">#{t}</Badge>)}
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-500">{timeAgo(s.updated_at)}</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-5">
          <CardHeader title="Indicator usage" icon={<Sigma className="h-4 w-4" />} subtitle="Across saved strategies" />
          <div className="p-4">
            {d && d.indicator_usage.length ? (
              <ResponsiveContainer width="100%" height={Math.max(160, d.indicator_usage.length * 30)}>
                <BarChart data={d.indicator_usage} layout="vertical" margin={{ left: 10, right: 20, top: 0, bottom: 0 }}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis type="category" dataKey="name" stroke="#36415a" tick={{ fill: '#b6bdcc', fontSize: 11 }} tickFormatter={(v: string) => v.toUpperCase()} width={90} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.03)' }} contentStyle={{ background: 'rgba(10,13,20,0.95)', border: '1px solid #252e42', borderRadius: 12, fontSize: 12 }} />
                  <Bar dataKey="count" name="strategies" radius={[0, 6, 6, 0]} barSize={14}>
                    {d.indicator_usage.map((_, i) => <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="px-1 py-6 text-sm text-ink-400">No data yet.</p>
            )}
          </div>
        </Card>

        <Card className="xl:col-span-7">
          <CardHeader title="Recent experiments" icon={<FlaskConical className="h-4 w-4" />} subtitle="Every playground run is logged" />
          {d && d.recent_experiments.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wider text-ink-400">
                  <tr className="border-b border-ink-700/70">
                    <th className="px-5 py-2 font-medium">Strategy</th>
                    <th className="px-3 py-2 font-medium">Data</th>
                    <th className="px-3 py-2 text-right font-medium">Entry</th>
                    <th className="px-3 py-2 text-right font-medium">Exit</th>
                    <th className="px-5 py-2 text-right font-medium">When</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recent_experiments.map((e) => (
                    <tr key={e.id} className="border-b border-ink-700/40 last:border-0">
                      <td className="max-w-[180px] truncate px-5 py-2.5 text-ink-100">{e.strategy_name}</td>
                      <td className="max-w-[240px] truncate px-3 py-2.5 text-xs text-ink-400">{e.data_label}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-mint-300">{e.entry_signals}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-rose-q">{e.exit_signals}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right text-xs text-ink-500">{timeAgo(e.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon={<FlaskConical className="h-5 w-5" />} title="No experiments yet" action={<Button size="sm" onClick={() => navigate('/playground')}>Run a test</Button>}>
              Test a strategy in the playground and it will appear here.
            </EmptyState>
          )}
        </Card>

        <Card className="xl:col-span-5">
          <CardHeader title="How the compiler works" icon={<Binary className="h-4 w-4" />} />
          <ol className="space-y-3 p-5">
            {PIPELINE.map((p, i) => (
              <li key={p.title} className="flex gap-3">
                <div className="relative">
                  <div className="grid h-8 w-8 place-items-center rounded-lg bg-ink-800 text-mint-400 ring-1 ring-ink-600"><p.icon className="h-4 w-4" /></div>
                  {i < PIPELINE.length - 1 && <div className="absolute left-1/2 top-8 h-3 w-px bg-ink-600" />}
                </div>
                <div>
                  <div className="text-sm font-medium text-ink-50">{p.title}</div>
                  <div className="text-xs text-ink-400">{p.text}</div>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <p className="pb-2 text-center text-xs text-ink-500">
        Quant Strategy Compiler is an educational tool. It does not provide investment advice, trading signals or live market data.
      </p>
    </div>
  )
}
