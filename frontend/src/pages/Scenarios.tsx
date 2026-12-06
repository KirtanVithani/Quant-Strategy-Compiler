import clsx from 'clsx'
import { CheckCircle2, CircleSlash, Hourglass, Layers, SearchCode, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/client'
import type { ScenarioExample, ScenarioId, Section } from '../api/types'
import { DataSourcePanel } from '../components/DataSourcePanel'
import { ExplainTree } from '../components/explain/ExplainTree'
import { PageHeader } from '../components/layout/Layout'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, Spinner, Tabs } from '../components/ui'
import { useWorkspace } from '../context/Workspace'

type Kind = 'true' | 'false' | 'insufficient'
const KIND_META: Record<Kind, { title: string; icon: typeof CheckCircle2; tone: string; blurb: string }> = {
  true: { title: 'Condition TRUE', icon: CheckCircle2, tone: 'text-mint-400', blurb: 'Bars where the whole rule is satisfied.' },
  false: { title: 'Condition FALSE', icon: XCircle, tone: 'text-rose-q', blurb: 'Bars where it fails — near misses first (most sub-conditions true).' },
  insufficient: { title: 'Insufficient data', icon: Hourglass, tone: 'text-amber-q', blurb: 'Bars where indicators are still warming up, so the rule cannot be decided.' },
}

const SWEEP: { id: ScenarioId; label: string }[] = [
  { id: 'bullish', label: 'Bullish' },
  { id: 'bearish', label: 'Bearish' },
  { id: 'sideways', label: 'Sideways' },
  { id: 'volatile', label: 'Volatile' },
  { id: 'regime', label: 'Mixed' },
]

export default function Scenarios() {
  const ws = useWorkspace()
  const { evaluation: ev, compiled, evaluating, evalError } = ws
  const [section, setSection] = useState<Section>('entry')
  const hasRules = !!compiled && (!!compiled.strategy.entry || !!compiled.strategy.exit)

  useEffect(() => {
    if (hasRules && (!ev || ws.evaluationStale) && !evaluating) ws.runEvaluation()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (compiled && !compiled.strategy[section]) setSection(compiled.strategy.entry ? 'entry' : 'exit')
  }, [compiled, section])

  const sc = ev?.scenarios?.[section]

  return (
    <div>
      <PageHeader
        eyebrow="Why true? why false?"
        title="Scenario Explorer"
        subtitle="Concrete examples from the data where your rule is true, false, or cannot be evaluated yet — each with a step-by-step explanation."
      />
      {!hasRules ? (
        <Card>
          <EmptyState icon={<SearchCode className="h-5 w-5" />} title="No strategy loaded" action={<Link to="/editor"><Button variant="primary">Open the editor</Button></Link>}>
            Compile a strategy to explore its scenarios.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-12">
          <div className="space-y-6 xl:col-span-3">
            <DataSourcePanel onRun={() => ws.runEvaluation()} runLabel="Find examples" />
          </div>
          <div className="min-w-0 space-y-6 xl:col-span-9">
            {evalError && <ErrorBox message={evalError} />}
            {ws.evaluationStale && <div className="rounded-xl border border-amber-q/30 bg-amber-q/[0.06] px-4 py-2.5 text-sm text-amber-q">Settings changed — press “Find examples” to refresh.</div>}
            {!ev ? (
              <Card><div className="grid h-72 place-items-center">{evaluating ? <Spinner className="h-6 w-6" /> : <p className="text-sm text-ink-400">Run to find examples.</p>}</div></Card>
            ) : (
              <>
                <Card>
                  <div className="flex flex-col gap-3 border-b border-ink-700/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <Tabs<Section>
                      value={section}
                      onChange={setSection}
                      tabs={(['entry', 'exit'] as Section[]).filter((s) => compiled!.strategy[s]).map((s) => ({ id: s, label: s === 'entry' ? 'Entry rule' : 'Exit rule' }))}
                    />
                    <span className="truncate text-xs text-ink-400">{ev.data_label}</span>
                  </div>
                  <div className="p-5">
                    <p className="mb-4 text-sm text-ink-200">{compiled!.summary[section]}</p>
                    <ConditionStats section={section} />
                  </div>
                </Card>
                {sc &&
                  (['true', 'false', 'insufficient'] as Kind[]).map((k) => (
                    <ExampleGroup key={k} kind={k} examples={sc[k]} />
                  ))}
                <ScenarioSweep />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function ConditionStats({ section }: { section: Section }) {
  const { evaluation: ev } = useWorkspace()
  if (!ev) return null
  const items = ev.conditions.filter((c) => c.section === section)
  const n = ev.bars.close.length
  return (
    <div className="space-y-2.5">
      {items.map((c, i) => (
        <div key={c.id}>
          <div className="mb-1 flex items-center justify-between gap-3 text-xs">
            <span className="truncate text-ink-200"><span className="mr-2 font-mono text-ink-400">C{i + 1}</span>{c.text}</span>
            <span className="shrink-0 font-mono text-ink-400">
              <span className="text-mint-300">{c.counts.true}</span> / <span className="text-ink-300">{c.counts.false}</span> / <span className="text-amber-q">{c.counts.insufficient}</span>
            </span>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-ink-800">
            <div className="bg-mint-400" style={{ width: `${(c.counts.true / n) * 100}%` }} />
            <div className="bg-ink-600" style={{ width: `${(c.counts.false / n) * 100}%` }} />
            <div className="bg-amber-q/60" style={{ width: `${(c.counts.insufficient / n) * 100}%` }} />
          </div>
        </div>
      ))}
      <div className="flex gap-4 pt-1 text-[11px] text-ink-400">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-mint-400" />true</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-ink-600" />false</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-q/60" />insufficient</span>
      </div>
    </div>
  )
}

function ExampleGroup({ kind, examples }: { kind: Kind; examples: ScenarioExample[] }) {
  const meta = KIND_META[kind]
  const Icon = meta.icon
  return (
    <Card>
      <CardHeader title={meta.title} icon={<Icon className={clsx('h-4 w-4', meta.tone)} />} subtitle={meta.blurb} actions={<Badge>{examples.length} example{examples.length === 1 ? '' : 's'}</Badge>} />
      {examples.length === 0 ? (
        <div className="flex items-center gap-2 px-5 py-6 text-sm text-ink-400">
          <CircleSlash className="h-4 w-4" />
          {kind === 'true'
            ? 'The rule is never satisfied on this data. Try another scenario, more bars, or loosen a threshold.'
            : kind === 'false'
              ? 'The rule is never false on this data.'
              : 'Every bar has enough history — no warm-up period.'}
        </div>
      ) : (
        <div className="grid gap-4 p-5 2xl:grid-cols-2">
          {examples.map((ex) => (
            <div key={ex.index}>
              <div className="mb-2 font-mono text-xs text-ink-400">
                Bar #{ex.index} · {ex.date}
              </div>
              <ExplainTree node={ex.explanation} />
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function ScenarioSweep() {
  const { compiled, dataSource } = useWorkspace()
  const [data, setData] = useState<{ scenario: string; entry: number; exit: number; insufficient: number }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const run = async () => {
    if (!compiled) return
    setBusy(true)
    setErr(null)
    const base = dataSource.source === 'synthetic' ? dataSource : { source: 'synthetic' as const, scenario: 'regime' as ScenarioId, bars: 400, seed: 42, start_price: 100 }
    try {
      const out = await Promise.all(
        SWEEP.map(async (s) => {
          const r = await api.evaluate(compiled.strategy, { ...base, scenario: s.id }, { record: false })
          return {
            scenario: s.label,
            entry: r.summary.entry?.counts.true ?? 0,
            exit: r.summary.exit?.counts.true ?? 0,
            insufficient: r.summary.entry?.counts.insufficient ?? 0,
          }
        }),
      )
      setData(out)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader
        title="Market-regime sweep"
        icon={<Layers className="h-4 w-4" />}
        subtitle="How often does the rule fire in each type of synthetic market (same seed & length)?"
        actions={<Button size="sm" onClick={run} loading={busy}>Run sweep</Button>}
      />
      <div className="p-5">
        {err && <ErrorBox message={err} />}
        {data ? (
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#1b2232" vertical={false} />
              <XAxis dataKey="scenario" stroke="#36415a" tick={{ fill: '#8892a8', fontSize: 11 }} tickLine={false} />
              <YAxis stroke="#36415a" tick={{ fill: '#5b6781' }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} contentStyle={{ background: 'rgba(10,13,20,0.95)', border: '1px solid #252e42', borderRadius: 12, fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="entry" name="Entry true (bars)" fill="#38e1b0" radius={[4, 4, 0, 0]} />
              <Bar dataKey="exit" name="Exit true (bars)" fill="#f2707a" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p className="text-sm text-ink-400">Compare bullish, bearish, sideways, volatile and mixed markets in one click. Results are not saved as experiments.</p>
        )}
      </div>
    </Card>
  )
}
