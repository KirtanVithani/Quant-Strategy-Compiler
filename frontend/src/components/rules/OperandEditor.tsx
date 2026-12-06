import { useEffect, useState } from 'react'
import type { IndicatorInfo, IndicatorOperand, Operand, PriceField } from '../../api/types'
import { defaultOperandFor } from '../../lib/ast'
import { Segmented } from '../ui'

export function NumberInput({
  value,
  onCommit,
  step = 1,
  min,
  max,
  className,
}: {
  value: number
  onCommit: (v: number) => void
  step?: number
  min?: number
  max?: number
  className?: string
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const v = Number(draft)
    if (draft.trim() === '' || Number.isNaN(v)) return setDraft(String(value))
    let c = v
    if (min !== undefined) c = Math.max(min, c)
    if (max !== undefined) c = Math.min(max, c)
    if (c !== value) onCommit(c)
    setDraft(String(c))
  }
  return (
    <input
      type="number"
      inputMode="decimal"
      className={className ?? 'input font-mono'}
      value={draft}
      step={step}
      min={min}
      max={max}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  )
}

const FIELDS: PriceField[] = ['close', 'open', 'high', 'low', 'volume']

export function OperandEditor({
  label,
  operand,
  onChange,
  catalog,
  otherUnit,
}: {
  label: string
  operand: Operand
  onChange: (o: Operand) => void
  catalog: IndicatorInfo[]
  otherUnit: string
}) {
  const ratio = otherUnit === 'ratio'
  return (
    <div className="space-y-3 rounded-xl border border-ink-700 bg-ink-900/60 p-3">
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
      </div>
      <Segmented
        value={operand.kind}
        onChange={(k) => k !== operand.kind && onChange(defaultOperandFor(k, catalog))}
        options={[
          { value: 'indicator', label: 'Indicator' },
          { value: 'field', label: 'Price' },
          { value: 'number', label: 'Number' },
        ]}
      />
      {operand.kind === 'indicator' && (
        <div className="space-y-2.5">
          <select
            className="input"
            value={operand.name}
            onChange={(e) => onChange({ ...(defaultOperandFor('indicator', catalog, e.target.value) as IndicatorOperand), offset: operand.offset ?? 0 })}
          >
            {catalog.map((c) => (
              <option key={c.name} value={c.name}>
                {c.label} — {c.full_name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            {catalog
              .find((c) => c.name === operand.name)
              ?.params.map((p) => (
                <label key={p.name} className="space-y-1">
                  <span className="text-[11px] text-ink-400">{p.label}</span>
                  {p.kind === 'source' ? (
                    <select
                      className="input"
                      value={String(operand.params[p.name] ?? p.default)}
                      onChange={(e) => onChange({ ...operand, params: { ...operand.params, [p.name]: e.target.value } })}
                    >
                      {FIELDS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <NumberInput
                      value={Number(operand.params[p.name] ?? p.default)}
                      step={p.kind === 'float' ? 0.1 : 1}
                      min={p.min}
                      max={p.max}
                      onCommit={(v) => onChange({ ...operand, params: { ...operand.params, [p.name]: p.kind === 'int' ? Math.round(v) : v } })}
                    />
                  )}
                </label>
              ))}
            <label className="space-y-1">
              <span className="text-[11px] text-ink-400">Bars ago</span>
              <NumberInput value={operand.offset ?? 0} min={0} max={500} onCommit={(v) => onChange({ ...operand, offset: Math.round(v) })} />
            </label>
          </div>
        </div>
      )}
      {operand.kind === 'field' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[11px] text-ink-400">Field</span>
            <select className="input" value={operand.field} onChange={(e) => onChange({ ...operand, field: e.target.value as PriceField })}>
              {FIELDS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] text-ink-400">Bars ago</span>
            <NumberInput value={operand.offset ?? 0} min={0} max={500} onCommit={(v) => onChange({ ...operand, offset: Math.round(v) })} />
          </label>
        </div>
      )}
      {operand.kind === 'number' && (
        <label className="block space-y-1">
          <span className="text-[11px] text-ink-400">{ratio ? 'Value in % (the other side is a fraction)' : 'Value'}</span>
          <NumberInput
            value={ratio ? +(operand.value * 100).toPrecision(10) : operand.value}
            step={ratio ? 0.1 : 1}
            onCommit={(v) =>
              onChange(
                ratio
                  ? { kind: 'number', value: v / 100, display: `${v}%`, percent: true }
                  : { kind: 'number', value: v, display: String(v), percent: false },
              )
            }
          />
        </label>
      )}
    </div>
  )
}
