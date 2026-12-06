import { Bot, Braces, CheckCircle2, Code2, Cpu, FilePlus2, FlaskConical, GitCompare, LayoutList, Network, Save, Settings2, Sigma, Sparkles, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import { CodeBlock } from '../components/CodeBlock'
import { PageHeader } from '../components/layout/Layout'
import { RuleBuilder } from '../components/rules/RuleBuilder'
import { Clarifications, MathPanel, Overview } from '../components/StrategyViews'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, Field, Modal, Segmented, Spinner, Tabs } from '../components/ui'
import { useWorkspace } from '../context/Workspace'

const EXAMPLES = [
  { label: 'MA crossover + low volatility', text: 'Enter when the 20-period moving average crosses above the 50-period moving average and volatility is below 2%.\nExit when the 20-period moving average crosses below the 50-period moving average.' },
  { label: 'RSI oversold in uptrend', text: 'Buy when RSI(14) is below 30 and the close is above the 200-day SMA.\nSell when RSI crosses above 55.' },
  { label: 'Breakout with volume', text: 'Buy when price breaks above the 20-day high and volume is above its 20-day average.\nExit when the close falls below the 10-day low.' },
  { label: 'MACD momentum', text: 'Enter when the MACD line crosses above the signal line and RSI is between 40 and 65.\nExit when MACD crosses below the signal line or RSI is above 75.' },
  { label: 'Bollinger mean reversion', text: 'Buy when the close is below the lower bollinger band and RSI is oversold.\nExit when price crosses above the middle band.' },
  { label: 'Golden cross', text: 'Enter on a golden cross unless ATR(14) is above 5.\nExit on a death cross.' },
]

type Tab = 'overview' | 'visual' | 'math' | 'python' | 'json'

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export default function Editor() {
  const ws = useWorkspace()
  const { text, setText, compiled, compiling, compileError, compile } = ws
  const [tab, setTab] = useState<Tab>('overview')
  const [auto, setAuto] = useState(true)
  const [saveOpen, setSaveOpen] = useState(false)
  const navigate = useNavigate()
  const first = useRef(true)
  const aiReady = !!ws.llm?.enabled
  const aiActive = ws.engine !== 'rules' && aiReady

  // initial compile if nothing compiled yet
  useEffect(() => {
    if (!compiled && text.trim()) compile()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // debounced auto-compile while typing
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (!auto || aiActive || !text.trim()) return
    const t = setTimeout(() => compile(text), 700)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, auto, aiActive])

  const applyOption = useCallback(
    (span: string, replacement: string) => {
      const re = new RegExp(escapeRegExp(span), 'gi')
      if (!text.match(re)) {
        ws.toast(`Couldn't find “${span}” in the description.`, 'error')
        return
      }
      const next = text.replace(re, replacement)
      setText(next)
      compile(next)
    },
    [text, setText, compile, ws],
  )

  const nQuestions = compiled?.clarifications.filter((c) => c.severity === 'question' || c.severity === 'error').length ?? 0
  const hasRules = !!compiled && (!!compiled.strategy.entry || !!compiled.strategy.exit)

  return (
    <div>
      <PageHeader
        eyebrow="Natural language → logic"
        title="Strategy Editor"
        subtitle="Describe your idea in plain English. The compiler identifies indicators, thresholds and logic, asks about anything ambiguous, and generates a diagram, formulas and Python."
        actions={
          <>
            <Button variant="ghost" icon={<FilePlus2 className="h-4 w-4" />} onClick={() => ws.newStrategy()}>
              New
            </Button>
            <Button icon={<Save className="h-4 w-4" />} onClick={() => setSaveOpen(true)} disabled={!hasRules}>
              {ws.strategyId ? 'Save' : 'Save to library'}
            </Button>
            <Button
              variant="primary"
              icon={<FlaskConical className="h-4 w-4" />}
              disabled={!hasRules}
              onClick={() => navigate('/playground')}
            >
              Test strategy
            </Button>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader
            title={
              <input
                value={ws.strategyName}
                onChange={(e) => ws.setStrategyName(e.target.value)}
                className="w-full min-w-0 bg-transparent text-sm font-semibold text-ink-50 outline-none focus:text-mint-300"
                aria-label="Strategy name"
              />
            }
            icon={<Sparkles className="h-4 w-4" />}
            subtitle={ws.strategyId ? `Library #${ws.strategyId}` : 'Not saved yet'}
            actions={compiling && <Spinner />}
          />
          <div className="space-y-4 p-5">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  compile()
                }
              }}
              rows={7}
              spellCheck={false}
              placeholder="e.g. Enter when the 20-period EMA crosses above the 50-period EMA and RSI is below 70. Exit when the close drops below the 20-period EMA."
              className="input min-h-[170px] resize-y font-mono text-[13px] leading-relaxed"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-700 bg-ink-900/50 px-3 py-2.5">
              <div className="flex items-center gap-2 text-xs text-ink-300">
                <span className="label">Reader</span>
                <Segmented
                  value={ws.engine === 'rules' ? 'rules' : 'auto'}
                  onChange={(v) => ws.setEngine(v)}
                  options={[
                    { value: 'auto', label: <span className="flex items-center gap-1.5"><Bot className="h-3.5 w-3.5" />AI model</span>, hint: 'An AI model reads the text; the math engine writes the formulas' },
                    { value: 'rules', label: <span className="flex items-center gap-1.5"><Cpu className="h-3.5 w-3.5" />Built-in rules</span>, hint: 'Instant, offline, no AI' },
                  ]}
                />
              </div>
              <span className="min-w-0 truncate text-xs text-ink-400">
                {ws.engine === 'rules' ? (
                  'Instant · offline'
                ) : aiReady ? (
                  <span className="text-iris-300">{ws.llm!.label}</span>
                ) : (
                  <Link to="/settings" className="text-amber-q hover:underline">No AI model set up — configure</Link>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Button variant="primary" icon={aiActive ? <Bot className="h-4 w-4" /> : <Wand2 className="h-4 w-4" />} onClick={() => compile()} loading={compiling}>
                  {aiActive ? (compiling ? 'AI is reading…' : 'Compile with AI') : 'Compile'}
                </Button>
                <span className="hidden text-xs text-ink-400 sm:inline">
                  <span className="kbd">Ctrl</span> + <span className="kbd">Enter</span>
                </span>
              </div>
              {aiActive ? (
                <span className="text-xs text-ink-400">AI mode compiles when you press the button</span>
              ) : (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-300">
                  <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="accent-mint-400" />
                  Compile as I type
                </label>
              )}
            </div>
            <div>
              <div className="label mb-2">Try an example</div>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    onClick={() => {
                      setText(ex.text)
                      compile(ex.text)
                    }}
                    className="rounded-full border border-ink-600 bg-ink-800/60 px-3 py-1 text-xs text-ink-200 transition hover:border-mint-400/50 hover:text-mint-300"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            </div>
            <details className="group rounded-xl border border-ink-700 bg-ink-900/40 px-4 py-2.5 text-xs text-ink-300">
              <summary className="cursor-pointer select-none text-ink-200">What can I write?</summary>
              <div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                <p><b className="text-ink-100">Indicators:</b> SMA, EMA, “moving average”, RSI, ATR, volatility, ROC/momentum, MACD & signal line, Bollinger bands, N-day high/low, volume & average volume.</p>
                <p><b className="text-ink-100">Comparisons:</b> above, below, at least, at most, between X and Y, crosses above/below, breaks above, is rising/falling.</p>
                <p><b className="text-ink-100">Logic:</b> and, or, not, unless, brackets ( ) to group.</p>
                <p><b className="text-ink-100">Rules:</b> start with “Enter/Buy when …” and “Exit/Sell when …”. Use % for volatility & ROC.</p>
              </div>
            </details>
          </div>
        </Card>

        <Card className="xl:col-span-5">
          <CardHeader
            title="Compiler feedback"
            icon={<Sparkles className="h-4 w-4" />}
            actions={
              compiled && (
                <Badge tone={compiled.ok ? (nQuestions ? 'amber' : 'mint') : 'rose'}>
                  {compiled.ok ? (nQuestions ? `${nQuestions} to review` : 'Compiled') : 'Incomplete'}
                </Badge>
              )
            }
          />
          <div className="max-h-[520px] space-y-3 overflow-y-auto p-5">
            {compileError && <ErrorBox message={compileError} />}
            {compiled?.engine && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-400">
                {compiled.engine.used === 'llm' ? <Bot className="h-3.5 w-3.5 text-iris-300" /> : <Cpu className="h-3.5 w-3.5 text-ink-300" />}
                <span>
                  Read by <span className="text-ink-200">{compiled.engine.label}</span>
                  {compiled.engine.used === 'llm' && (compiled.engine.cached ? ' · cached' : compiled.engine.latency_ms ? ` · ${(compiled.engine.latency_ms / 1000).toFixed(1)} s` : '')}
                </span>
                <Link to="/settings" className="ml-auto text-ink-500 hover:text-ink-200" title="AI settings"><Settings2 className="h-3.5 w-3.5" /></Link>
              </div>
            )}
            {compiled?.engine?.used === 'llm' && compiled.cross_check && compiled.cross_check.agrees !== null && (
              compiled.cross_check.agrees ? (
                <div className="flex items-center gap-2 rounded-xl border border-mint-400/25 bg-mint-400/[0.05] px-3.5 py-2 text-xs text-mint-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" /> The built-in rule compiler reads it the same way — a good sign the AI understood you.
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-iris-400/30 bg-iris-500/[0.06] px-3.5 py-3 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-iris-300"><GitCompare className="h-4 w-4" /> Two readings differ — please check</div>
                  <p className="text-ink-300">The built-in rule compiler understood your text as:</p>
                  <div className="space-y-1 rounded-lg bg-ink-950/70 p-2.5 text-ink-200">
                    <div><span className="font-semibold text-mint-400">Entry:</span> {compiled.cross_check.rules_summary.entry ?? '—'}</div>
                    <div><span className="font-semibold text-rose-q">Exit:</span> {compiled.cross_check.rules_summary.exit ?? '—'}</div>
                  </div>
                  <p className="text-ink-400">The AI's reading is shown in the Structure tab. Keep it, or switch to the built-in reading.</p>
                  <Button size="sm" icon={<Cpu className="h-3.5 w-3.5" />} onClick={() => compile(text, 'rules')}>Use built-in reading</Button>
                </div>
              )
            )}
            {ws.visuallyEdited && (
              <div className="rounded-xl border border-iris-400/30 bg-iris-500/[0.07] px-3.5 py-2.5 text-xs text-iris-300">
                The rules were edited in the visual builder, so they may no longer match the text. Compiling the text again will replace the visual edits.
              </div>
            )}
            {compiled ? (
              compiled.clarifications.length ? (
                <Clarifications items={compiled.clarifications} onApply={applyOption} />
              ) : (
                <p className="text-sm text-ink-300">No ambiguities found — every phrase was understood.</p>
              )
            ) : (
              <p className="text-sm text-ink-400">Compile a description to see questions, assumptions and warnings here.</p>
            )}
            {compiled && (compiled.canonical.entry?.length || compiled.canonical.exit?.length) ? (
              <details className="rounded-xl border border-ink-700 bg-ink-950 px-3.5 py-2.5">
                <summary className="cursor-pointer text-xs text-ink-300">Intermediate compiled form (DSL parsed by the Lark grammar)</summary>
                <div className="mt-2 space-y-1 font-mono text-[11px] text-ink-300">
                  {compiled.canonical.entry?.[0] && <div><span className="text-mint-400">entry:</span> {compiled.canonical.entry[0]}</div>}
                  {compiled.canonical.exit?.[0] && <div><span className="text-rose-q">exit:</span> {compiled.canonical.exit[0]}</div>}
                </div>
              </details>
            ) : null}
          </div>
        </Card>

        <Card className="xl:col-span-12">
          <div className="flex flex-col gap-3 border-b border-ink-700/70 px-5 py-3 md:flex-row md:items-center md:justify-between">
            <Tabs<Tab>
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'overview', label: 'Structure', icon: <LayoutList className="h-3.5 w-3.5" /> },
                { id: 'visual', label: 'Visual rule builder', icon: <Network className="h-3.5 w-3.5" /> },
                { id: 'math', label: 'Mathematics', icon: <Sigma className="h-3.5 w-3.5" /> },
                { id: 'python', label: 'Python', icon: <Code2 className="h-3.5 w-3.5" /> },
                { id: 'json', label: 'JSON', icon: <Braces className="h-3.5 w-3.5" /> },
              ]}
            />
            {compiled?.indicators.length ? <span className="text-xs text-ink-400">{compiled.conditions.length} conditions · {compiled.indicators.length} series</span> : null}
          </div>
          {!compiled || !hasRules ? (
            <EmptyState icon={<Network className="h-5 w-5" />} title="Nothing compiled yet">
              Describe a strategy above and press Compile. If the description is incomplete, the feedback panel explains what is missing.
            </EmptyState>
          ) : tab === 'visual' ? (
            <RuleBuilder ast={compiled.strategy} />
          ) : (
            <div className="p-5">
              {tab === 'overview' && <Overview compiled={compiled} />}
              {tab === 'math' && <MathPanel compiled={compiled} />}
              {tab === 'python' && <CodeBlock code={compiled.python} filename={`${slug(ws.strategyName)}.py`} />}
              {tab === 'json' && (
                <CodeBlock
                  language="json"
                  filename={`${slug(ws.strategyName)}.json`}
                  code={JSON.stringify(
                    { schema_version: compiled.schema_version, name: ws.strategyName, description: compiled.source_text, strategy: compiled.strategy, indicators: compiled.indicators.map((i) => i.operand) },
                    null,
                    2,
                  )}
                />
              )}
            </div>
          )}
        </Card>
      </div>

      <SaveModal open={saveOpen} onClose={() => setSaveOpen(false)} />
    </div>
  )
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'strategy'
}

function SaveModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ws = useWorkspace()
  const [name, setName] = useState(ws.strategyName)
  const [tags, setTags] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName(ws.strategyName)
    setErr(null)
    if (ws.strategyId)
      api.strategy(ws.strategyId).then((s) => {
        setTags(s.tags.join(', '))
        setNotes(s.notes)
      }).catch(() => undefined)
    else {
      setTags('')
      setNotes('')
    }
  }, [open, ws.strategyId, ws.strategyName])

  const save = async (asNew: boolean) => {
    if (!ws.compiled) return
    setBusy(true)
    setErr(null)
    const body = {
      name: name.trim() || 'Untitled strategy',
      description: ws.text,
      tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      notes,
      compiled: ws.compiled,
    }
    try {
      const s = ws.strategyId && !asNew ? await api.updateStrategy(ws.strategyId, body) : await api.createStrategy(body)
      ws.markSaved(s)
      ws.toast(`Saved “${s.name}” to the library`, 'success')
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ws.strategyId ? 'Save strategy' : 'Save to library'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {ws.strategyId && <Button onClick={() => save(true)} loading={busy}>Save as new</Button>}
          <Button variant="primary" onClick={() => save(false)} loading={busy} icon={<Save className="h-4 w-4" />}>
            {ws.strategyId ? 'Update' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {err && <ErrorBox message={err} />}
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Tags" hint="Comma separated, e.g. trend, crossover">
          <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}
