import { useMemo } from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { EvalResult } from '../../api/types'

export const SERIES_COLORS = ['#8e9bff', '#f5b94a', '#5cc8ff', '#f2707a', '#c18bff', '#7ff0cd', '#ffd36e', '#ff9fb2']

export type Row = Record<string, number | string | null | [number, number]> & { i: number; date: string }

export function buildRows(ev: EvalResult, start: number, end: number): Row[] {
  const rows: Row[] = []
  const entry = ev.summary.entry ? ev.results[ev.summary.entry.root_id] : null
  const exit = ev.summary.exit ? ev.results[ev.summary.exit.root_id] : null
  for (let i = start; i < end; i++) {
    const o = ev.bars.open[i], h = ev.bars.high[i], l = ev.bars.low[i], c = ev.bars.close[i]
    const r: Row = { i, date: ev.bars.date[i], open: o, high: h, low: l, close: c, volume: ev.bars.volume[i], range: [l, h] }
    for (const col of ev.columns) r[col.key] = ev.indicators[col.key][i]
    r.entryMark = entry?.[i] ? l * 0.985 : null
    r.exitMark = exit?.[i] ? h * 1.015 : null
    rows.push(r)
  }
  return rows
}

type CandleProps = { x?: number; y?: number; width?: number; height?: number; payload?: Row }

function Candle(props: CandleProps) {
  const { x = 0, y = 0, width = 0, height = 0, payload } = props
  if (!payload) return null
  const o = payload.open as number, c = payload.close as number, h = payload.high as number, l = payload.low as number
  const up = c >= o
  const span = h - l || 1
  const yOf = (v: number) => y + ((h - v) / span) * height
  const bodyTop = yOf(Math.max(o, c))
  const bodyH = Math.max(1, Math.abs(yOf(o) - yOf(c)))
  const cx = x + width / 2
  const color = up ? '#38e1b0' : '#f2707a'
  const bw = Math.max(1, width * 0.7)
  return (
    <g>
      <line x1={cx} x2={cx} y1={y} y2={y + height} stroke={color} strokeWidth={1} opacity={0.85} />
      <rect x={cx - bw / 2} y={bodyTop} width={bw} height={bodyH} fill={up ? color : color} fillOpacity={up ? 0.85 : 0.9} rx={0.5} />
    </g>
  )
}

const Tri = ({ cx, cy, up }: { cx?: number; cy?: number; up: boolean }) =>
  cx == null || cy == null || Number.isNaN(cy) ? <g /> : (
    <path
      d={up ? `M${cx},${cy - 6} L${cx + 5.5},${cy + 4} L${cx - 5.5},${cy + 4} Z` : `M${cx},${cy + 6} L${cx + 5.5},${cy - 4} L${cx - 5.5},${cy - 4} Z`}
      fill={up ? '#38e1b0' : '#f2707a'}
      stroke="#06080d"
      strokeWidth={1}
    />
  )

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : v.toFixed(2))

function ChartTooltip({ active, payload, ev, overlayKeys }: { active?: boolean; payload?: { payload: Row }[]; ev: EvalResult; overlayKeys: string[] }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  const entry = ev.summary.entry ? ev.results[ev.summary.entry.root_id][r.i] : undefined
  const exit = ev.summary.exit ? ev.results[ev.summary.exit.root_id][r.i] : undefined
  return (
    <div className="rounded-xl border border-ink-600 bg-ink-900/95 px-3 py-2 text-[11px] shadow-xl backdrop-blur">
      <div className="mb-1 font-mono text-ink-300">
        #{r.i} · {r.date}
      </div>
      <div className="grid grid-cols-4 gap-x-3 font-mono text-ink-100">
        {(['open', 'high', 'low', 'close'] as const).map((k) => (
          <div key={k}>
            <span className="text-ink-400">{k[0].toUpperCase()}</span> {fmt(r[k] as number)}
          </div>
        ))}
      </div>
      {overlayKeys.map((k) => (
        <div key={k} className="mt-0.5 font-mono text-ink-200">
          <span className="text-ink-400">{ev.columns.find((c) => c.key === k)?.label}</span> {r[k] == null ? 'n/a' : fmt(r[k] as number)}
        </div>
      ))}
      <div className="mt-1.5 flex gap-3 font-mono">
        <span>entry: <TriText v={entry} /></span>
        <span>exit: <TriText v={exit} /></span>
      </div>
      <div className="mt-1 text-[10px] text-ink-500">click to inspect this bar</div>
    </div>
  )
}

function TriText({ v }: { v: boolean | null | undefined }) {
  if (v === undefined) return <span className="text-ink-500">–</span>
  return v === true ? <span className="text-mint-300">TRUE</span> : v === false ? <span className="text-rose-q">false</span> : <span className="text-amber-q">n/a</span>
}

function clickIndex(state: unknown): number | null {
  const s = state as { activeLabel?: number | string; activeTooltipIndex?: number | string } | null
  if (!s) return null
  if (s.activeLabel !== undefined && s.activeLabel !== null && !Number.isNaN(Number(s.activeLabel))) return Number(s.activeLabel)
  return null
}

export function PriceChart({
  ev,
  rows,
  candles,
  selected,
  onSelect,
  hidden,
}: {
  ev: EvalResult
  rows: Row[]
  candles: boolean
  selected: number | null
  onSelect: (i: number) => void
  hidden: Set<string>
}) {
  const overlays = ev.columns.filter((c) => c.overlay && !hidden.has(c.key))
  const domain = useMemo(() => {
    let lo = Infinity, hi = -Infinity
    for (const r of rows) {
      lo = Math.min(lo, r.low as number)
      hi = Math.max(hi, r.high as number)
      for (const o of overlays) {
        const v = r[o.key] as number | null
        if (v != null) {
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
        }
      }
    }
    const pad = (hi - lo) * 0.06 || 1
    return [lo - pad, hi + pad] as [number, number]
  }, [rows, overlays])

  return (
    <ResponsiveContainer width="100%" height={380}>
      <ComposedChart data={rows} margin={{ top: 10, right: 12, bottom: 0, left: 0 }} onClick={(s) => { const i = clickIndex(s); if (i !== null) onSelect(i) }} syncId="qsc">
        <CartesianGrid stroke="#1b2232" strokeDasharray="0" vertical={false} />
        <XAxis dataKey="i" tickFormatter={(i) => ev.bars.date[i]?.slice(0, 10) ?? ''} stroke="#36415a" tick={{ fill: '#5b6781' }} minTickGap={50} tickLine={false} />
        <YAxis domain={domain} stroke="#36415a" tick={{ fill: '#5b6781' }} tickFormatter={(v) => fmt(v)} width={62} tickLine={false} axisLine={false} orientation="right" />
        <Tooltip content={<ChartTooltip ev={ev} overlayKeys={overlays.map((o) => o.key)} />} cursor={{ stroke: '#5b6781', strokeDasharray: '3 3' }} isAnimationActive={false} />
        {candles ? (
          <Bar dataKey="range" shape={(p: unknown) => <Candle {...(p as CandleProps)} />} isAnimationActive={false} />
        ) : (
          <Line type="linear" dataKey="close" stroke="#dde2eb" strokeWidth={1.4} dot={false} isAnimationActive={false} />
        )}
        {overlays.map((o) => (
          <Line key={o.key} type="monotone" dataKey={o.key} name={o.label} stroke={SERIES_COLORS[ev.columns.indexOf(o) % SERIES_COLORS.length]} strokeWidth={1.4} dot={false} connectNulls={false} isAnimationActive={false} />
        ))}
        <Line dataKey="entryMark" stroke="none" legendType="none" activeDot={false} isAnimationActive={false} dot={(p: { cx?: number; cy?: number | null; index?: number }) => <Tri key={`e${p.index}`} cx={p.cx} cy={p.cy ?? undefined} up />} />
        <Line dataKey="exitMark" stroke="none" legendType="none" activeDot={false} isAnimationActive={false} dot={(p: { cx?: number; cy?: number | null; index?: number }) => <Tri key={`x${p.index}`} cx={p.cx} cy={p.cy ?? undefined} up={false} />} />
        {selected !== null && <ReferenceLine x={selected} stroke="#38e1b0" strokeDasharray="4 3" />}
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function IndicatorPanel({
  ev,
  rows,
  unit,
  keys,
  selected,
  onSelect,
}: {
  ev: EvalResult
  rows: Row[]
  unit: string
  keys: string[]
  selected: number | null
  onSelect: (i: number) => void
}) {
  const isRatio = unit === 'ratio'
  const tf = (v: number) => (isRatio ? `${(v * 100).toFixed(1)}%` : unit === 'volume' ? `${(v / 1e6).toFixed(1)}M` : fmt(v))
  const showVolumeBars = unit === 'volume'
  return (
    <ResponsiveContainer width="100%" height={150}>
      <ComposedChart data={rows} margin={{ top: 6, right: 12, bottom: 0, left: 0 }} syncId="qsc" onClick={(s) => { const i = clickIndex(s); if (i !== null) onSelect(i) }}>
        <CartesianGrid stroke="#1b2232" vertical={false} />
        <XAxis dataKey="i" hide />
        <YAxis stroke="#36415a" tick={{ fill: '#5b6781' }} tickFormatter={tf} width={62} tickLine={false} axisLine={false} orientation="right" domain={unit === 'index' ? [0, 100] : ['auto', 'auto']} />
        <Tooltip
          isAnimationActive={false}
          cursor={{ stroke: '#5b6781', strokeDasharray: '3 3' }}
          contentStyle={{ background: 'rgba(10,13,20,0.95)', border: '1px solid #252e42', borderRadius: 12, fontSize: 11, fontFamily: 'JetBrains Mono Variable' }}
          labelFormatter={(i) => `#${i} · ${ev.bars.date[Number(i)] ?? ''}`}
          formatter={(v) => (v == null ? 'n/a' : tf(Number(v)))}
        />
        {unit === 'index' && <ReferenceLine y={70} stroke="#f2707a" strokeOpacity={0.4} strokeDasharray="3 3" />}
        {unit === 'index' && <ReferenceLine y={30} stroke="#38e1b0" strokeOpacity={0.4} strokeDasharray="3 3" />}
        {(isRatio || keys.some((k) => k.startsWith('macd'))) && <ReferenceLine y={0} stroke="#36415a" />}
        {showVolumeBars && <Bar dataKey="volume" name="Volume" fill="#36415a" isAnimationActive={false} />}
        {keys.map((k) => (
          <Line key={k} dataKey={k} name={ev.columns.find((c) => c.key === k)?.label} stroke={SERIES_COLORS[ev.columns.findIndex((c) => c.key === k) % SERIES_COLORS.length]} strokeWidth={1.4} dot={false} isAnimationActive={false} />
        ))}
        {selected !== null && <ReferenceLine x={selected} stroke="#38e1b0" strokeDasharray="4 3" />}
      </ComposedChart>
    </ResponsiveContainer>
  )
}

export function ConditionTimeline({
  ev,
  start,
  end,
  selected,
  onSelect,
}: {
  ev: EvalResult
  start: number
  end: number
  selected: number | null
  onSelect: (i: number) => void
}) {
  const rows = useMemo(() => {
    const out: { id: string; label: string; strong?: boolean; section: string }[] = []
    for (const s of ['entry', 'exit'] as const) {
      const sm = ev.summary[s]
      if (!sm) continue
      out.push({ id: sm.root_id, label: s === 'entry' ? 'ENTRY signal' : 'EXIT signal', strong: true, section: s })
      ev.conditions.filter((c) => c.section === s).forEach((c, k) => out.push({ id: c.id, label: `${s === 'entry' ? 'E' : 'X'}${k + 1} · ${c.text}`, section: s }))
    }
    return out
  }, [ev])
  const n = end - start
  const cellW = 1000 / n
  const rowH = 18
  return (
    <div className="flex gap-3">
      <div className="w-44 shrink-0 space-y-0 sm:w-64">
        {rows.map((r) => (
          <div key={`${r.id}-${r.strong ? "root" : "c"}`} title={r.label} className={`flex h-[18px] items-center truncate text-[11px] ${r.strong ? (r.section === 'entry' ? 'font-semibold text-mint-300' : 'font-semibold text-rose-q') : 'text-ink-300'}`}>
            {r.label}
          </div>
        ))}
      </div>
      <svg
        viewBox={`0 0 1000 ${rows.length * rowH}`}
        preserveAspectRatio="none"
        className="h-auto w-full cursor-crosshair"
        style={{ height: rows.length * rowH }}
        onClick={(e) => {
          const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
          const i = start + Math.floor(((e.clientX - rect.left) / rect.width) * n)
          onSelect(Math.min(end - 1, Math.max(start, i)))
        }}
      >
        {rows.map((r, ri) => {
          const res = ev.results[r.id]
          const cells = []
          for (let i = start; i < end; i++) {
            const v = res[i]
            const fill = v === true ? (r.strong ? '#38e1b0' : '#1fc495') : v === false ? '#151b29' : '#3a3220'
            cells.push(<rect key={i} x={(i - start) * cellW} y={ri * rowH + 2} width={cellW + 0.3} height={rowH - 4} fill={fill} />)
          }
          return <g key={`${r.id}-${r.strong ? "root" : "c"}`}>{cells}</g>
        })}
        {selected !== null && selected >= start && selected < end && (
          <rect x={(selected - start) * cellW} y={0} width={Math.max(cellW, 2)} height={rows.length * rowH} fill="none" stroke="#dde2eb" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        )}
      </svg>
    </div>
  )
}
