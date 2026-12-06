import { Braces, Code2, Copy, Eye, FlaskConical, LayoutList, Library as LibIcon, Pencil, Plus, Search, Sigma, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import type { Strategy } from '../api/types'
import { CodeBlock } from '../components/CodeBlock'
import { PageHeader } from '../components/layout/Layout'
import { MathPanel, Overview } from '../components/StrategyViews'
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Modal, Spinner, Tabs } from '../components/ui'
import { useWorkspace } from '../context/Workspace'

export function timeAgo(iso: string) {
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z')
  const s = (Date.now() - d.getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`
  return d.toLocaleDateString()
}

export default function Library() {
  const ws = useWorkspace()
  const navigate = useNavigate()
  const [items, setItems] = useState<Strategy[] | null>(null)
  const [q, setQ] = useState('')
  const [view, setView] = useState<Strategy | null>(null)
  const [edit, setEdit] = useState<Strategy | null>(null)
  const [del, setDel] = useState<Strategy | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(() => {
    api.strategies(q).then(setItems).catch((e) => setErr((e as Error).message))
  }, [q])
  useEffect(() => {
    const t = setTimeout(load, 200)
    return () => clearTimeout(t)
  }, [load])

  const open = (s: Strategy, to: string) => {
    ws.loadStrategy(s)
    navigate(to)
  }
  const duplicate = async (s: Strategy) => {
    const c = await api.duplicateStrategy(s.id)
    ws.toast(`Created “${c.name}”`, 'success')
    load()
  }
  const remove = async (s: Strategy) => {
    await api.deleteStrategy(s.id)
    ws.toast(`Deleted “${s.name}”`, 'info')
    setDel(null)
    load()
  }

  return (
    <div>
      <PageHeader
        eyebrow="Saved work"
        title="Strategy Library"
        subtitle="Every strategy you save keeps its description and all generated logic — structure, formulas and Python."
        actions={
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              ws.newStrategy()
              navigate('/editor')
            }}
          >
            New strategy
          </Button>
        }
      />
      <div className="relative mb-5 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
        <input className="input pl-9" placeholder="Search by name or description…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <ErrorBox message={err} />}
      {items === null ? (
        <div className="grid h-48 place-items-center"><Spinner className="h-6 w-6" /></div>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState icon={<LibIcon className="h-5 w-5" />} title={q ? 'No matches' : 'Your library is empty'}>
            {q ? 'Try a different search term.' : 'Compile a strategy in the editor and press “Save to library”.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {items.map((s) => (
            <Card key={s.id} className="flex flex-col">
              <div className="flex-1 space-y-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-[15px] font-semibold text-ink-50">{s.name}</h3>
                    <p className="text-xs text-ink-400">Updated {timeAgo(s.updated_at)} · {s.compiled?.conditions?.length ?? 0} conditions</p>
                  </div>
                  {ws.strategyId === s.id && <Badge tone="mint">open</Badge>}
                </div>
                <p className="line-clamp-3 text-sm leading-relaxed text-ink-300">{s.description || <em>No description</em>}</p>
                <div className="space-y-1.5 rounded-xl bg-ink-900/60 p-3 text-xs ring-1 ring-ink-700">
                  <div className="flex gap-2"><span className="w-9 shrink-0 font-semibold text-mint-400">ENTRY</span><span className="line-clamp-2 text-ink-200">{s.compiled?.summary?.entry ?? '—'}</span></div>
                  <div className="flex gap-2"><span className="w-9 shrink-0 font-semibold text-rose-q">EXIT</span><span className="line-clamp-2 text-ink-200">{s.compiled?.summary?.exit ?? '—'}</span></div>
                </div>
                {s.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {s.tags.map((t) => <Badge key={t} tone="iris">#{t}</Badge>)}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1 border-t border-ink-700/70 px-3 py-2">
                <Button size="sm" variant="ghost" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setView(s)}>View logic</Button>
                <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => open(s, '/editor')}>Open</Button>
                <Button size="sm" variant="ghost" icon={<FlaskConical className="h-3.5 w-3.5" />} onClick={() => open(s, '/playground')}>Test</Button>
                <div className="ml-auto flex">
                  <Button size="sm" variant="ghost" title="Rename / tags" onClick={() => setEdit(s)} icon={<Pencil className="h-3.5 w-3.5 text-ink-400" />} aria-label="Edit details" />
                  <Button size="sm" variant="ghost" title="Duplicate" onClick={() => duplicate(s)} icon={<Copy className="h-3.5 w-3.5" />} aria-label="Duplicate" />
                  <Button size="sm" variant="ghost" title="Delete" onClick={() => setDel(s)} icon={<Trash2 className="h-3.5 w-3.5" />} aria-label="Delete" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ViewModal strategy={view} onClose={() => setView(null)} />
      <EditModal strategy={edit} onClose={() => setEdit(null)} onSaved={load} />
      <Modal
        open={!!del}
        onClose={() => setDel(null)}
        title="Delete strategy?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDel(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => del && remove(del)} icon={<Trash2 className="h-4 w-4" />}>Delete</Button>
          </>
        }
      >
        <p className="text-sm text-ink-300">“{del?.name}” will be permanently deleted. Past experiment records are kept.</p>
      </Modal>
    </div>
  )
}

type VTab = 'overview' | 'math' | 'python' | 'json'
function ViewModal({ strategy, onClose }: { strategy: Strategy | null; onClose: () => void }) {
  const [tab, setTab] = useState<VTab>('overview')
  if (!strategy) return null
  const c = strategy.compiled
  return (
    <Modal open onClose={onClose} title={strategy.name} wide>
      <div className="space-y-4">
        <p className="rounded-xl bg-ink-900/60 p-3 font-mono text-xs leading-relaxed text-ink-200 ring-1 ring-ink-700">{strategy.description}</p>
        <Tabs<VTab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: 'Structure', icon: <LayoutList className="h-3.5 w-3.5" /> },
            { id: 'math', label: 'Mathematics', icon: <Sigma className="h-3.5 w-3.5" /> },
            { id: 'python', label: 'Python', icon: <Code2 className="h-3.5 w-3.5" /> },
            { id: 'json', label: 'JSON', icon: <Braces className="h-3.5 w-3.5" /> },
          ]}
        />
        {tab === 'overview' && <Overview compiled={c} />}
        {tab === 'math' && <MathPanel compiled={c} />}
        {tab === 'python' && <CodeBlock code={c.python} />}
        {tab === 'json' && <CodeBlock language="json" code={JSON.stringify(c.strategy, null, 2)} />}
        {strategy.notes && <p className="text-xs text-ink-400">Notes: {strategy.notes}</p>}
      </div>
    </Modal>
  )
}

function EditModal({ strategy, onClose, onSaved }: { strategy: Strategy | null; onClose: () => void; onSaved: () => void }) {
  const ws = useWorkspace()
  const [name, setName] = useState('')
  const [tags, setTags] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (strategy) {
      setName(strategy.name)
      setTags(strategy.tags.join(', '))
      setNotes(strategy.notes)
    }
  }, [strategy])
  if (!strategy) return null
  const save = async () => {
    setBusy(true)
    try {
      const s = await api.updateStrategy(strategy.id, { name: name.trim() || strategy.name, tags: tags.split(',').map((t) => t.trim()).filter(Boolean), notes })
      if (ws.strategyId === s.id) ws.setStrategyName(s.name)
      ws.toast('Saved', 'success')
      onSaved()
      onClose()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open onClose={onClose} title="Edit details" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save} loading={busy}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Tags" hint="Comma separated"><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
        <Field label="Notes"><textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <p className="text-xs text-ink-400">To change the rules themselves, open the strategy in the editor.</p>
      </div>
    </Modal>
  )
}
