import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import type { CompileResult, DataSource, Engine, EvalResult, IndicatorInfo, LLMSettings, Strategy, StrategyAST } from '../api/types'

type Toast = { id: number; kind: 'success' | 'error' | 'info'; message: string }

type Workspace = {
  text: string
  setText: (t: string) => void
  compiled: CompileResult | null
  compiling: boolean
  compileError: string | null
  compile: (text?: string, engine?: Engine) => Promise<CompileResult | null>
  engine: Engine
  setEngine: (e: Engine) => void
  llm: LLMSettings | null
  refreshLlm: () => void
  applyAst: (ast: StrategyAST) => Promise<void>
  visuallyEdited: boolean

  strategyId: number | null
  strategyName: string
  setStrategyName: (n: string) => void
  loadStrategy: (s: Strategy) => void
  newStrategy: () => void
  markSaved: (s: Strategy) => void

  dataSource: DataSource
  setDataSource: (d: DataSource) => void
  evaluation: EvalResult | null
  evaluating: boolean
  evalError: string | null
  runEvaluation: (opts?: { record?: boolean }) => Promise<EvalResult | null>
  evaluationStale: boolean

  catalog: IndicatorInfo[]
  toasts: Toast[]
  toast: (message: string, kind?: Toast['kind']) => void
  dismissToast: (id: number) => void
}

const Ctx = createContext<Workspace | null>(null)
const KEY = 'qsc.workspace.v1'

const DEFAULT_TEXT =
  'Enter when the 20-period moving average crosses above the 50-period moving average and volatility is below 2%.\nExit when the 20-period moving average crosses below the 50-period moving average.'

type Persisted = {
  text: string
  compiled: CompileResult | null
  strategyId: number | null
  strategyName: string
  dataSource: DataSource
  visuallyEdited: boolean
  engine: Engine
}

function loadPersisted(): Partial<Persisted> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    return {}
  }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const saved = useMemo(loadPersisted, [])
  const [text, setText] = useState<string>(saved.text ?? DEFAULT_TEXT)
  const [compiled, setCompiled] = useState<CompileResult | null>(saved.compiled ?? null)
  const [compiling, setCompiling] = useState(false)
  const [compileError, setCompileError] = useState<string | null>(null)
  const [visuallyEdited, setVisuallyEdited] = useState(saved.visuallyEdited ?? false)
  const [strategyId, setStrategyId] = useState<number | null>(saved.strategyId ?? null)
  const [strategyName, setStrategyName] = useState(saved.strategyName ?? 'Untitled strategy')
  const [dataSource, setDataSource] = useState<DataSource>(
    saved.dataSource ?? { source: 'synthetic', scenario: 'regime', bars: 400, seed: 42, start_price: 100 },
  )
  const [evaluation, setEvaluation] = useState<EvalResult | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const [evalError, setEvalError] = useState<string | null>(null)
  const [evalKey, setEvalKey] = useState('')
  const [catalog, setCatalog] = useState<IndicatorInfo[]>([])
  const [engine, setEngine] = useState<Engine>(saved.engine ?? 'auto')
  const [llm, setLlm] = useState<LLMSettings | null>(null)
  const refreshLlm = useCallback(() => {
    api.llmSettings().then(setLlm).catch(() => undefined)
  }, [])
  useEffect(() => refreshLlm(), [refreshLlm])
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastId = useRef(0)
  const compileSeq = useRef(0)

  useEffect(() => {
    const p: Persisted = { text, compiled, strategyId, strategyName, dataSource, visuallyEdited, engine }
    try {
      localStorage.setItem(KEY, JSON.stringify(p))
    } catch {
      /* storage full or unavailable – ignore */
    }
  }, [text, compiled, strategyId, strategyName, dataSource, visuallyEdited, engine])

  useEffect(() => {
    api.indicators().then(setCatalog).catch(() => undefined)
  }, [])

  const toast = useCallback((message: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current
    setToasts((t) => [...t, { id, kind, message }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  const compile = useCallback(
    async (t?: string, eng?: Engine) => {
      const src = t ?? text
      const seq = ++compileSeq.current
      setCompiling(true)
      setCompileError(null)
      try {
        const r = await api.compile(src, eng ?? engine)
        if (seq === compileSeq.current) {
          setCompiled(r)
          setVisuallyEdited(false)
        }
        return r
      } catch (e) {
        if (seq === compileSeq.current) setCompileError((e as Error).message)
        return null
      } finally {
        if (seq === compileSeq.current) setCompiling(false)
      }
    },
    [text, engine],
  )

  const applyAst = useCallback(
    async (ast: StrategyAST) => {
      const seq = ++compileSeq.current
      setCompiled((c) => (c ? { ...c, strategy: ast } : c))
      setCompiling(true)
      try {
        const r = await api.recompile(ast, text)
        if (seq !== compileSeq.current) return
        if (r.ok === false && !r.math) {
          setCompileError(r.clarifications?.map((c) => c.message).join(' ') ?? 'Invalid rule')
        } else {
          setCompileError(null)
          setCompiled((prev) => ({ ...r, clarifications: prev?.clarifications.filter((c) => c.code === 'no_exit' && !ast.exit) ?? [] }))
          setVisuallyEdited(true)
        }
      } catch (e) {
        if (seq === compileSeq.current) setCompileError((e as Error).message)
      } finally {
        if (seq === compileSeq.current) setCompiling(false)
      }
    },
    [text],
  )

  const loadStrategy = useCallback((s: Strategy) => {
    setText(s.description)
    setCompiled(s.compiled)
    setStrategyId(s.id)
    setStrategyName(s.name)
    setVisuallyEdited(false)
    setEvaluation(null)
  }, [])

  const newStrategy = useCallback(() => {
    setText('')
    setCompiled(null)
    setStrategyId(null)
    setStrategyName('Untitled strategy')
    setVisuallyEdited(false)
    setEvaluation(null)
  }, [])

  const markSaved = useCallback((s: Strategy) => {
    setStrategyId(s.id)
    setStrategyName(s.name)
  }, [])

  const currentKey = JSON.stringify([compiled?.strategy, dataSource])
  const runEvaluation = useCallback(
    async (opts?: { record?: boolean }) => {
      if (!compiled?.strategy || (!compiled.strategy.entry && !compiled.strategy.exit)) {
        setEvalError('Compile a strategy first.')
        return null
      }
      setEvaluating(true)
      setEvalError(null)
      try {
        const r = await api.evaluate(compiled.strategy, dataSource, {
          strategy_id: strategyId,
          strategy_name: strategyName,
          record: opts?.record ?? true,
        })
        setEvaluation(r)
        setEvalKey(JSON.stringify([compiled.strategy, dataSource]))
        return r
      } catch (e) {
        const err = e as Error & { details?: string[] }
        setEvalError([err.message, ...(err.details ?? [])].join(' — '))
        return null
      } finally {
        setEvaluating(false)
      }
    },
    [compiled, dataSource, strategyId, strategyName],
  )

  const value: Workspace = {
    text,
    setText,
    compiled,
    compiling,
    compileError,
    compile,
    engine,
    setEngine,
    llm,
    refreshLlm,
    applyAst,
    visuallyEdited,
    strategyId,
    strategyName,
    setStrategyName,
    loadStrategy,
    newStrategy,
    markSaved,
    dataSource,
    setDataSource,
    evaluation,
    evaluating,
    evalError,
    runEvaluation,
    evaluationStale: !!evaluation && evalKey !== currentKey,
    catalog,
    toasts,
    toast,
    dismissToast,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useWorkspace() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWorkspace must be used inside WorkspaceProvider')
  return v
}
