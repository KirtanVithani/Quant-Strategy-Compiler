import { GraduationCap, Search } from 'lucide-react'
import { useState } from 'react'
import { PageHeader } from '../components/layout/Layout'
import { Badge, Card, Spinner } from '../components/ui'
import { useWorkspace } from '../context/Workspace'

const CONCEPTS = [
  { t: 'Comparison vs. crossover', d: '“A is above B” is a state — it can stay true for many bars. “A crosses above B” is an event — true only on the single bar where A moves from at-or-below B to above it.' },
  { t: 'Warm-up / insufficient data', d: 'A 50-period average needs 50 bars before it has a value. Until then, any condition using it is “insufficient data”, not false.' },
  { t: 'AND / OR / NOT', d: 'AND needs every part true. OR needs at least one. NOT flips true↔false. AND binds tighter than OR, so “A and B or C” means “(A and B) or C”.' },
  { t: 'Percent vs. fraction', d: 'Volatility and rate-of-change are fractions: 0.02 = 2%. Writing “below 2%” is converted to 0.02 automatically.' },
  { t: 'Bars ago (lag)', d: '“Previous close” or “close 3 bars ago” uses a value shifted back in time. “Rising” means today’s value is above yesterday’s.' },
]

export default function Learn() {
  const { catalog } = useWorkspace()
  const [q, setQ] = useState('')
  const list = catalog.filter((c) => `${c.label} ${c.full_name} ${c.description}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div>
      <PageHeader eyebrow="Reference" title="Indicator Guide" subtitle="Every indicator the compiler understands, with its exact formula, default parameters and a plain-language explanation." />
      <div className="mb-6 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {CONCEPTS.map((c) => (
          <Card key={c.t} className="p-4">
            <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink-50"><GraduationCap className="h-4 w-4 text-mint-400" />{c.t}</div>
            <p className="text-xs leading-relaxed text-ink-300">{c.d}</p>
          </Card>
        ))}
      </div>
      <div className="relative mb-5 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        <input className="input pl-9" placeholder="Search indicators…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {catalog.length === 0 ? (
        <div className="grid h-40 place-items-center"><Spinner /></div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {list.map((c) => (
            <Card key={c.name} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-mono text-base font-semibold text-ink-50">{c.label}</h3>
                  <p className="text-xs text-ink-400">{c.full_name}</p>
                </div>
                <div className="flex gap-1.5">
                  <Badge tone="slate">{c.unit}</Badge>
                  {c.overlay && <Badge tone="iris">price overlay</Badge>}
                </div>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-ink-200">{c.description}</p>
              <div className="mt-3 overflow-x-auto rounded-xl bg-ink-950 px-3 py-2.5 font-mono text-[12px] whitespace-nowrap text-mint-300 ring-1 ring-ink-700">{c.formula}</div>
              <p className="mt-2 text-xs leading-relaxed text-ink-400">{c.formula_explained}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {c.params.map((p) => (
                  <span key={p.name} className="rounded-md bg-ink-800 px-2 py-0.5 font-mono text-[11px] text-ink-300 ring-1 ring-ink-700">
                    {p.label}: <span className="text-ink-100">{String(p.default)}</span>
                  </span>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
