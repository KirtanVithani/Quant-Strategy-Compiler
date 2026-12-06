import clsx from 'clsx'
import { Bot, CheckCircle2, Cloud, Cpu, KeyRound, ListRestart, Plug, Save, ShieldCheck, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { LLMProvider, LLMTest } from '../api/types'
import { PageHeader } from '../components/layout/Layout'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, Spinner } from '../components/ui'
import { useWorkspace } from '../context/Workspace'

const OPENAI_PRESETS = [
  { label: 'OpenAI', url: 'https://api.openai.com/v1', hint: 'Paid · API key from platform.openai.com' },
  { label: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', hint: 'Free tier · key from aistudio.google.com' },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1', hint: 'Free tier · key from console.groq.com' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', hint: 'Many models, some free · openrouter.ai' },
  { label: 'LM Studio (local)', url: 'http://localhost:1234/v1', hint: 'Free · runs on your Mac, no key' },
]

const PROVIDER_CARDS: { id: LLMProvider; title: string; text: string; icon: typeof Bot; badge?: string }[] = [
  { id: 'none', title: 'Off', text: 'Use only the built-in rule compiler. Instant and offline.', icon: Cpu },
  { id: 'ollama', title: 'Ollama', text: 'Runs open models on your own computer. Free and private.', icon: ShieldCheck, badge: 'Free · local' },
  { id: 'openai', title: 'OpenAI-compatible', text: 'OpenAI, Google Gemini, Groq, OpenRouter, LM Studio and more.', icon: Cloud },
  { id: 'anthropic', title: 'Anthropic', text: 'Claude models through the Anthropic API.', icon: Bot },
]

export default function Settings() {
  const ws = useWorkspace()
  const [provider, setProvider] = useState<LLMProvider>('none')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [keyTouched, setKeyTouched] = useState(false)
  const [timeout, setTimeoutS] = useState(60)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<LLMTest | null>(null)
  const [models, setModels] = useState<string[]>([])
  const [modelsErr, setModelsErr] = useState<string | null>(null)
  const [loadingModels, setLoadingModels] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const s = ws.llm

  useEffect(() => {
    if (!s) return
    setProvider(s.provider)
    setBaseUrl(s.base_url)
    setModel(s.model)
    setTimeoutS(s.timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.provider, s?.base_url, s?.model, s?.timeout])

  const providerInfo = s?.providers.find((p) => p.id === provider)
  const dirty = !!s && (provider !== s.provider || baseUrl !== s.base_url || model !== s.model || timeout !== s.timeout || keyTouched)

  const save = async () => {
    setSaving(true)
    setErr(null)
    try {
      await api.saveLlmSettings({ provider, base_url: baseUrl, model, timeout, api_key: keyTouched ? apiKey : null })
      setApiKey('')
      setKeyTouched(false)
      setTest(null)
      ws.refreshLlm()
      ws.toast('AI settings saved', 'success')
      return true
    } catch (e) {
      setErr((e as Error).message)
      return false
    } finally {
      setSaving(false)
    }
  }

  const runTest = async () => {
    if (dirty && !(await save())) return
    setTesting(true)
    setTest(null)
    try {
      setTest(await api.testLlm())
    } catch (e) {
      setTest({ ok: false, message: (e as Error).message })
    } finally {
      setTesting(false)
    }
  }

  const loadModels = async () => {
    if (dirty && !(await save())) return
    setLoadingModels(true)
    setModelsErr(null)
    try {
      const r = await api.llmModels()
      setModels(r.models)
      if (!r.models.length) setModelsErr('No models found. For Ollama, run e.g. “ollama pull qwen2.5:7b” first.')
    } catch (e) {
      setModelsErr((e as Error).message)
    } finally {
      setLoadingModels(false)
    }
  }

  if (!s) {
    return <div className="grid h-64 place-items-center"><Spinner className="h-6 w-6" /></div>
  }

  return (
    <div>
      <PageHeader
        eyebrow="Optional"
        title="AI Settings"
        subtitle="Connect an AI model to read strategy descriptions. The model only turns your English into the rule tree; formulas, Python and test results are still calculated by the app's exact math engine."
        actions={<Badge tone={s.enabled ? 'mint' : 'slate'}>{s.enabled ? `Active · ${s.model}` : 'AI off — built-in rules'}</Badge>}
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-7">
          <Card>
            <CardHeader title="1 · Choose a provider" icon={<Plug className="h-4 w-4" />} />
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              {PROVIDER_CARDS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setProvider(p.id)
                    setBaseUrl('')
                    setModels([])
                    if (p.id === 'ollama' && !model) setModel('qwen2.5:7b')
                  }}
                  className={clsx(
                    'rounded-xl border p-4 text-left transition',
                    provider === p.id ? 'border-mint-400/60 bg-mint-400/[0.07]' : 'border-ink-700 bg-ink-900/50 hover:border-ink-500',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-ink-50">
                      <p.icon className={clsx('h-4 w-4', provider === p.id ? 'text-mint-400' : 'text-ink-400')} />
                      {p.title}
                    </span>
                    {p.badge && <Badge tone="mint">{p.badge}</Badge>}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-400">{p.text}</p>
                </button>
              ))}
            </div>
          </Card>

          {provider !== 'none' && (
            <Card>
              <CardHeader title="2 · Connection" icon={<KeyRound className="h-4 w-4" />} />
              <div className="space-y-4 p-5">
                {err && <ErrorBox message={err} />}
                {provider === 'openai' && (
                  <div>
                    <span className="label">Quick presets</span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {OPENAI_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          title={p.hint}
                          onClick={() => setBaseUrl(p.url)}
                          className={clsx(
                            'rounded-lg border px-2.5 py-1 text-xs transition',
                            (baseUrl || providerInfo?.base_url) === p.url ? 'border-mint-400/50 text-mint-300' : 'border-ink-600 text-ink-200 hover:border-ink-500',
                          )}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <Field label="Base URL" hint={`Leave empty for the default${provider === s.provider ? `: ${s.effective_base_url}` : providerInfo?.base_url ? `: ${providerInfo.base_url}` : ''}.`}>
                  <input className="input font-mono" value={baseUrl} placeholder={provider === s.provider ? s.effective_base_url : providerInfo?.base_url} onChange={(e) => setBaseUrl(e.target.value)} />
                </Field>
                <Field label="Model" hint={modelsErr ?? (provider === 'ollama' ? 'Good free choices: qwen2.5:7b, llama3.1:8b, mistral-nemo. Bigger models read more reliably.' : 'Use the exact model id from your provider.')}>
                  <div className="flex gap-2">
                    <input className="input font-mono" list="llm-models" value={model} placeholder={provider === 'ollama' ? 'qwen2.5:7b' : 'model id'} onChange={(e) => setModel(e.target.value)} />
                    <datalist id="llm-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
                    <Button onClick={loadModels} loading={loadingModels} icon={<ListRestart className="h-4 w-4" />} title="Load the list of models from the provider">List</Button>
                  </div>
                  {models.length > 0 && (
                    <div className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                      {models.slice(0, 40).map((m) => (
                        <button key={m} onClick={() => setModel(m)} className={clsx('rounded-md px-2 py-0.5 font-mono text-[11px] ring-1', m === model ? 'text-mint-300 ring-mint-400/40' : 'text-ink-300 ring-ink-600 hover:text-ink-50')}>
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </Field>
                {provider !== 'ollama' && (
                  <Field
                    label="API key"
                    hint={s.api_key_set && !keyTouched ? `A key is saved (${s.api_key_hint}). Type a new one to replace it, or clear the field and save to remove it.` : 'Stored only in this app\'s local database and never shown again.'}
                  >
                    <input
                      className="input font-mono"
                      type="password"
                      autoComplete="off"
                      value={apiKey}
                      placeholder={s.api_key_set && !keyTouched ? '••••••••••••' : 'paste your key'}
                      onChange={(e) => {
                        setApiKey(e.target.value)
                        setKeyTouched(true)
                      }}
                    />
                  </Field>
                )}
                <Field label="Timeout (seconds)" hint="Local models can take 10–60 s on a laptop the first time.">
                  <input className="input w-32 font-mono" type="number" min={5} max={600} value={timeout} onChange={(e) => setTimeoutS(Number(e.target.value) || 60)} />
                </Field>
              </div>
            </Card>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={<Save className="h-4 w-4" />} onClick={save} loading={saving} disabled={!dirty}>Save settings</Button>
            {provider !== 'none' && <Button icon={<Plug className="h-4 w-4" />} onClick={runTest} loading={testing}>Save & test</Button>}
          </div>

          {test && (
            <div className={clsx('rounded-xl border p-4 text-sm', test.ok ? 'border-mint-400/30 bg-mint-400/[0.05]' : 'border-rose-q/30 bg-rose-q/[0.06]')}>
              <div className={clsx('flex items-center gap-2 font-medium', test.ok ? 'text-mint-300' : 'text-rose-q')}>
                {test.ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                {test.ok ? 'Connected' : 'Test failed'}
                {test.latency_ms !== undefined && <span className="font-mono text-xs text-ink-400">{(test.latency_ms / 1000).toFixed(1)} s</span>}
              </div>
              <p className="mt-1 text-ink-200">{test.message}</p>
              {test.summary && (
                <div className="mt-2 space-y-1 rounded-lg bg-ink-950/70 p-2.5 text-xs text-ink-200">
                  <div><span className="font-semibold text-mint-400">Entry:</span> {test.summary.entry}</div>
                  <div><span className="font-semibold text-rose-q">Exit:</span> {test.summary.exit}</div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader title="How the AI is used" icon={<Bot className="h-4 w-4" />} />
            <ol className="space-y-3 p-5 text-sm text-ink-300">
              <li><b className="text-ink-100">1. The AI reads your English</b> — including phrasing the built-in rules miss (“RSI tops 70”, “price is trading under the 50-day line”) — and returns the strategy as a structured rule tree.</li>
              <li><b className="text-ink-100">2. The app checks it</b> — unknown indicators or broken structure are rejected; the AI gets one chance to fix them, otherwise the built-in compiler is used.</li>
              <li><b className="text-ink-100">3. The math engine writes the formulas</b>, Python and test results from that tree. The AI never writes formulas itself, so they are always mathematically exact.</li>
              <li><b className="text-ink-100">4. A second opinion</b> — the built-in compiler reads the same text; if the two readings differ, the editor shows both so you can choose.</li>
            </ol>
          </Card>
          <Card>
            <CardHeader title="Free setup with Ollama (Mac)" icon={<ShieldCheck className="h-4 w-4" />} />
            <div className="space-y-3 p-5 text-sm text-ink-300">
              <p>Runs entirely on your computer — no account, no API key, nothing leaves your machine.</p>
              <ol className="list-decimal space-y-2 pl-5">
                <li>Install from <span className="font-mono text-ink-100">ollama.com</span> (or <span className="font-mono text-ink-100">brew install ollama</span>) and open it.</li>
                <li>In Terminal: <span className="font-mono text-mint-300">ollama pull qwen2.5:7b</span> (≈ 4.7 GB, once).</li>
                <li>Here: choose <b className="text-ink-100">Ollama</b>, model <span className="font-mono text-ink-100">qwen2.5:7b</span>, then <b className="text-ink-100">Save &amp; test</b>.</li>
              </ol>
              <p className="text-xs text-ink-400">Running the app with Docker? Leave the base URL empty — the container already points to Ollama on your Mac.</p>
            </div>
          </Card>
          <p className="px-1 text-xs text-ink-500">Strategy text is sent to the provider you choose. Cloud providers may log requests — prefer Ollama for private ideas. AI output is used only to interpret text, never as trading advice.</p>
        </div>
      </div>
    </div>
  )
}
