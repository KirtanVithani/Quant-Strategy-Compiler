import clsx from 'clsx'
import { BarChart3, CandlestickChart, ChevronLeft, ChevronRight, Crosshair, FlaskConical, LineChart, PenLine, RefreshCw, Rows3 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { ExplainResult } from '../api/types'
import { buildRows, ConditionTimeline, IndicatorPanel, PriceChart, SERIES_COLORS } from '../components/charts/Charts'
import { DataSourcePanel } from '../components/DataSourcePanel'
import { ExplainTree } from '../components/explain/ExplainTree'
import { PageHeader } from '../components/layout/Layout'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, ResultBadge, Segmented, Spinner, Stat } from '../components/ui'
import { useWorkspace } from '../context/Workspace'

const UNIT_LABEL: Record<string, string> = { index: 'Oscillators (0–100)', ratio: 'Ratios (% values)', price: 'Price-unit indicators', volume: 'Volume' }

export default function Playground() {
  const ws = useWorkspace()
  const { evaluation: ev, evaluating, evalError, runEvaluation, compiled } = ws
  const [windowSize, setWindowSize] = useState<number>(250)
  const [endPos, setEndPos] = useState<number | null>(null)
  const [candles, setCandles] = useState(true)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<number | null>(null)
  const [explain, setExplain] = useState<ExplainResult | null>(null)
  const [explaining, setExplaining] = useState(false)

  const hasRules = !!compiled && (!!compiled.strategy.entry || !!compiled.strategy.exit)

  useEffect(() => {
    if (hasRules && (!ev || ws.evaluationStale) && !evaluating) runEvaluation()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const n = ev?.bars.close.length ?? 0
  const size = windowSize === 0 ? n : Math.min(windowSize, n)
  const end = Math.min(n, endPos ?? n)
  const start = Math.max(0, end - size)

  useEffect(() => {
    setEndPos(null)
    if (!ev) return
    const sig = ev.summary.entry?.signal_indices
    setSelected(sig?.length ? sig[sig.length - 1] : n - 1)
  }, [ev, n])

  useEffect(() => {
    if (!ev || selected === null || !compiled) return
    let alive = true
    setExplaining(true)
    api
      .explain(compiled.strategy, ws.dataSource, selected)
      .then((r) => alive && setExplain(r))
      .catch(() => alive && setExplain(null))
      .finally(() => alive && setExplaining(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, ev])

  const rows = useMemo(() => (ev ? buildRows(ev, start, end) : []), [ev, start, end])
  const panels = useMemo(() => {
    if (!ev) return []
    const groups = new Map<string, string[]>()
    ev.columns.filter((c) => !c.overlay).forEach((c) => groups.set(c.unit, [...(groups.get(c.unit) ?? []), c.key]))
    return [...groups.entries()]
  }, [ev])

  const jump = (dir: 1 | -1) => {
    if (!ev || selected === null) return
    const sig = ev.summary.entry?.signal_indices ?? []
    const next = dir === 1 ? sig.find((i) => i > selected) : [...sig].reverse().find((i) => i < selected)
    if (next !== undefined) {
      setSelected(next)
      if (next < start || next >= end) setEndPos(Math.min(n, next + Math.floor(size / 2)))
    }
  }

  const counts = ev?.summary.entry?.counts
  const exitCounts = ev?.summary.exit?.counts

  return (
    <div>
      <PageHeader
        eyebrow="Evaluate conditions bar by bar"
        title="Strategy Testing Playground"
        subtitle="Run the compiled rules on synthetic or uploaded OHLCV data. See every indicator value and whether each condition is true, false or lacks data — on every bar."
        actions={
          <>
            <Badge tone="iris" className="max-w-[260px] truncate">{ws.strategyName}</Badge>
            <Link to="/editor">
              <Button variant="ghost" icon={<PenLine className="h-4 w-4" />}>Edit rules</Button>
            </Link>
          </>
        }
      />

      {!hasRules ? (
        <Card>
          <EmptyState icon={<FlaskConical className="h-5 w-5" />} title="No strategy to test" action={<Link to="/editor"><Button variant="primary">Open the editor</Button></Link>}>
            Write and compile a strategy first, or open one from the library.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-12">
          <div className="space-y-6 xl:col-span-3">
            <DataSourcePanel onRun={() => runEvaluation()} />
            <Card>
              <CardHeader title="Rules under test" />
              <div className="space-y-3 p-5 text-sm">
                <div>
                  <div className="label mb-1 text-mint-400">Entry</div>
                  <p className="text-ink-100">{compiled!.summary.entry ?? '—'}</p>
                </div>
                <div>
                  <div className="label mb-1 text-rose-q">Exit</div>
                  <p className="text-ink-100">{compiled!.summary.exit ?? '—'}</p>
                </div>
              </div>
            </Card>
          </div>

          <div className="min-w-0 space-y-6 xl:col-span-9">
            {evalError && <ErrorBox message={evalError} />}
            {ws.evaluationStale && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-q/30 bg-amber-q/[0.06] px-4 py-2.5 text-sm text-amber-q">
                The rules or data settings changed since the last run.
                <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => runEvaluation()} loading={evaluating}>Re-run</Button>
              </div>
            )}
            {!ev ? (
              <Card>
                <div className="grid h-80 place-items-center">{evaluating ? <Spinner className="h-6 w-6" /> : <p className="text-sm text-ink-400">Press “Run test” to evaluate.</p>}</div>
              </Card>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Stat label="Bars evaluated" value={n.toLocaleString()} hint={<span className="truncate">{ev.data_label}</span>} icon={<Rows3 className="h-4 w-4" />} />
                  <Stat label="Entry true" tone="mint" value={counts?.true ?? '–'} hint={counts ? `${pct(counts.true, n)} of bars` : 'no entry rule'} />
                  <Stat label="Exit true" tone="rose" value={exitCounts?.true ?? '–'} hint={exitCounts ? `${pct(exitCounts.true, n)} of bars` : 'no exit rule'} />
                  <Stat label="Insufficient data" tone="amber" value={counts?.insufficient ?? '–'} hint="warm-up bars (entry)" />
                </div>

                <Card>
                  <div className="flex flex-col gap-3 border-b border-ink-700/70 px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-mint-400" />
                      <h2 className="card-title">Price & signals</h2>
                      <span className="hidden text-xs text-ink-400 sm:inline">▲ entry true · ▼ exit true</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Segmented
                        value={windowSize}
                        onChange={(v) => {
                          setWindowSize(v)
                          setEndPos(null)
                        }}
                        options={[
                          { value: 100, label: '100' },
                          { value: 250, label: '250' },
                          { value: 500, label: '500' },
                          { value: 0, label: 'All' },
                        ]}
                      />
                      <Button size="sm" variant="subtle" onClick={() => setCandles(!candles)} icon={candles ? <LineChart className="h-3.5 w-3.5" /> : <CandlestickChart className="h-3.5 w-3.5" />}>
                        {candles ? 'Line' : 'Candles'}
                      </Button>
                    </div>
                  </div>
                  <div className="px-2 pt-3 sm:px-4">
                    <div className="mb-2 flex flex-wrap gap-1.5 px-2">
                      {ev.columns.filter((c) => c.overlay).map((c) => (
                        <button
                          key={c.key}
                          onClick={() => {
                            const h = new Set(hidden)
                            if (h.has(c.key)) h.delete(c.key)
                            else h.add(c.key)
                            setHidden(h)
                          }}
                          className={clsx('flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] ring-1 ring-ink-700 transition', hidden.has(c.key) ? 'text-ink-500' : 'text-ink-100')}
                        >
                          <span className="h-0.5 w-3 rounded" style={{ background: hidden.has(c.key) ? '#36415a' : SERIES_COLORS[ev.columns.indexOf(c) % SERIES_COLORS.length] }} />
                          {c.label}
                        </button>
                      ))}
                    </div>
                    <PriceChart ev={ev} rows={rows} candles={candles && size <= 500} selected={selected} onSelect={setSelected} hidden={hidden} />
                    {panels.map(([unit, keys]) => (
                      <div key={unit} className="mt-1 border-t border-ink-700/50 pt-2">
                        <div className="flex flex-wrap items-center gap-3 px-2 text-[11px] text-ink-400">
                          <span className="label">{UNIT_LABEL[unit] ?? unit}</span>
                          {keys.map((k) => (
                            <span key={k} className="flex items-center gap-1 font-mono">
                              <span className="h-0.5 w-3 rounded" style={{ background: SERIES_COLORS[ev.columns.findIndex((c) => c.key === k) % SERIES_COLORS.length] }} />
                              {ev.columns.find((c) => c.key === k)?.label}
                            </span>
                          ))}
                        </div>
                        <IndicatorPanel ev={ev} rows={rows} unit={unit} keys={keys} selected={selected} onSelect={setSelected} />
                      </div>
                    ))}
                    {size < n && (
                      <div className="flex items-center gap-3 px-2 py-3">
                        <span className="label shrink-0">Scroll</span>
                        <input type="range" className="w-full" min={size} max={n} value={end} onChange={(e) => setEndPos(Number(e.target.value))} aria-label="Chart window position" />
                        <span className="shrink-0 font-mono text-[11px] text-ink-400">{start}–{end - 1}</span>
                      </div>
                    )}
                  </div>
                </Card>

                <Card>
                  <CardHeader title="Condition timeline" icon={<Rows3 className="h-4 w-4" />} subtitle="Green = true · dark = false · brown = insufficient data. Click to inspect a bar." />
                  <div className="overflow-x-auto p-5">
                    <ConditionTimeline ev={ev} start={start} end={end} selected={selected} onSelect={setSelected} />
                  </div>
                </Card>

                <Card>
                  <CardHeader
                    title={selected !== null ? `Bar #${selected} · ${ev.bars.date[selected]}` : 'Bar inspector'}
                    icon={<Crosshair className="h-4 w-4" />}
                    subtitle="Why each condition is true or false on this bar"
                    actions={
                      <>
                        {explaining && <Spinner />}
                        <Button size="sm" variant="subtle" onClick={() => jump(-1)} icon={<ChevronLeft className="h-3.5 w-3.5" />}>Prev signal</Button>
                        <Button size="sm" variant="subtle" onClick={() => jump(1)}>Next signal <ChevronRight className="h-3.5 w-3.5" /></Button>
                      </>
                    }
                  />
                  {selected !== null && (
                    <div className="grid gap-5 p-5 lg:grid-cols-[260px_minmax(0,1fr)]">
                      <div className="space-y-3">
                        <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3 font-mono text-xs">
                          {(['open', 'high', 'low', 'close', 'volume'] as const).map((k) => (
                            <div key={k} className="flex justify-between py-0.5">
                              <span className="text-ink-400">{k}</span>
                              <span className="text-ink-100">{ev.bars[k][selected]?.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span>
                            </div>
                          ))}
                        </div>
                        <div className="rounded-xl border border-ink-700 bg-ink-900/50 p-3 font-mono text-xs">
                          <div className="label mb-1">Indicator values</div>
                          {ev.columns.map((c) => {
                            const v = ev.indicators[c.key][selected]
                            return (
                              <div key={c.key} className="flex justify-between gap-2 py-0.5">
                                <span className="truncate text-ink-400">{c.label}</span>
                                <span className={v == null ? 'text-amber-q' : 'text-ink-100'}>
                                  {v == null ? 'n/a' : c.unit === 'ratio' ? `${(v * 100).toFixed(3)}%` : v.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                      <div className="space-y-4">
                        {explain && explain.index === selected ? (
                          (['entry', 'exit'] as const).map(
                            (s) =>
                              explain[s] && (
                                <div key={s}>
                                  <div className="mb-2 flex items-center gap-2">
                                    <span className={clsx('label', s === 'entry' ? 'text-mint-400' : 'text-rose-q')}>{s} rule</span>
                                    <ResultBadge value={explain[s]!.result} />
                                  </div>
                                  <ExplainTree node={explain[s]!} />
                                </div>
                              ),
                          )
                        ) : (
                          <div className="grid h-40 place-items-center">
                            <Spinner />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </Card>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function pct(a: number, b: number) {
  return b ? `${((a / b) * 100).toFixed(1)}%` : '–'
}
