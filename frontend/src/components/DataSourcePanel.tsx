import { Dice5, FileSpreadsheet, Play, Waves } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { Dataset, ScenarioId } from '../api/types'
import { useWorkspace } from '../context/Workspace'
import { NumberInput } from './rules/OperandEditor'
import { Button, Card, CardHeader, Segmented } from './ui'

const SCEN: { id: ScenarioId; label: string; hint: string }[] = [
  { id: 'bullish', label: 'Bullish', hint: 'Steady upward drift' },
  { id: 'bearish', label: 'Bearish', hint: 'Persistent downward drift' },
  { id: 'sideways', label: 'Sideways', hint: 'Mean-reverting range' },
  { id: 'volatile', label: 'Volatile', hint: 'Large swings, volatility clustering' },
  { id: 'regime', label: 'Mixed', hint: 'Rally → range → sell-off → volatile recovery' },
]

export function DataSourcePanel({ onRun, runLabel = 'Run test' }: { onRun: () => void; runLabel?: string }) {
  const { dataSource, setDataSource, evaluating, compiled } = useWorkspace()
  const [datasets, setDatasets] = useState<Dataset[]>([])
  useEffect(() => {
    api.datasets().then(setDatasets).catch(() => undefined)
  }, [])
  const synth = dataSource.source === 'synthetic' ? dataSource : null
  const hasRules = !!compiled && (!!compiled.strategy.entry || !!compiled.strategy.exit)

  return (
    <Card>
      <CardHeader title="Market data" icon={<Waves className="h-4 w-4" />} subtitle="Synthetic scenarios or your own CSV" />
      <div className="space-y-4 p-5">
        <Segmented
          value={dataSource.source}
          onChange={(v) => {
            if (v === 'synthetic') setDataSource({ source: 'synthetic', scenario: 'regime', bars: 400, seed: 42, start_price: 100 })
            else if (datasets[0]) setDataSource({ source: 'dataset', dataset_id: datasets[0].id })
          }}
          options={[
            { value: 'synthetic', label: 'Synthetic' },
            { value: 'dataset', label: `Uploaded CSV${datasets.length ? ` (${datasets.length})` : ''}` },
          ]}
        />
        {synth ? (
          <>
            <div className="space-y-1.5">
              <span className="label">Market scenario</span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-2 2xl:grid-cols-3">
                {SCEN.map((s) => (
                  <button
                    key={s.id}
                    title={s.hint}
                    onClick={() => setDataSource({ ...synth, scenario: s.id })}
                    className={`rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                      synth.scenario === s.id ? 'border-mint-400/50 bg-mint-400/10 text-mint-300' : 'border-ink-700 bg-ink-900/50 text-ink-200 hover:border-ink-500'
                    }`}
                  >
                    <div className="font-medium">{s.label}</div>
                    <div className="mt-0.5 truncate text-[10px] text-ink-400">{s.hint}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="label">Bars</span>
                <NumberInput value={synth.bars} min={30} max={5000} onCommit={(v) => setDataSource({ ...synth, bars: Math.round(v) })} />
              </label>
              <label className="space-y-1">
                <span className="label">Seed</span>
                <div className="flex gap-1">
                  <NumberInput value={synth.seed} min={0} max={2147483647} onCommit={(v) => setDataSource({ ...synth, seed: Math.round(v) })} />
                </div>
              </label>
              <label className="space-y-1">
                <span className="label">Start</span>
                <NumberInput value={synth.start_price} min={0.01} step={1} onCommit={(v) => setDataSource({ ...synth, start_price: v })} />
              </label>
            </div>
            <Button size="sm" variant="subtle" icon={<Dice5 className="h-3.5 w-3.5" />} onClick={() => setDataSource({ ...synth, seed: Math.floor(Math.random() * 100000) })}>
              New random path
            </Button>
          </>
        ) : datasets.length ? (
          <label className="block space-y-1.5">
            <span className="label">Dataset</span>
            <select
              className="input"
              value={dataSource.source === 'dataset' ? dataSource.dataset_id : ''}
              onChange={(e) => setDataSource({ source: 'dataset', dataset_id: Number(e.target.value) })}
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.rows} bars · {d.start} → {d.end}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="rounded-xl border border-dashed border-ink-600 p-4 text-center text-sm text-ink-300">
            <FileSpreadsheet className="mx-auto mb-2 h-5 w-5 text-ink-400" />
            No datasets yet. <Link to="/data" className="text-mint-400 hover:underline">Import a CSV</Link>
          </div>
        )}
        <Button variant="primary" className="w-full" icon={<Play className="h-4 w-4" />} onClick={onRun} loading={evaluating} disabled={!hasRules}>
          {runLabel}
        </Button>
        {!hasRules && <p className="text-center text-xs text-ink-400">Compile a strategy in the editor first.</p>}
      </div>
    </Card>
  )
}
