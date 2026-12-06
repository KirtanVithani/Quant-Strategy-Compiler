import type {
  CompileResult,
  Dashboard,
  DataSource,
  Dataset,
  Engine,
  EvalResult,
  ExplainResult,
  Experiment,
  IndicatorInfo,
  LLMSettings,
  LLMTest,
  Scenario,
  Strategy,
  StrategyAST,
} from './types'

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''

export class ApiError extends Error {
  status: number
  details: string[]
  constructor(status: number, message: string, details: string[] = []) {
    super(message)
    this.status = status
    this.details = details
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: init?.body instanceof FormData ? init.headers : { 'Content-Type': 'application/json', ...init?.headers },
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the API server. Is the backend running on port 8000?')
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  const body = text ? safeJson(text) : null
  if (!res.ok) {
    const detail = body?.detail
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
      throw new ApiError(res.status, detail.message ?? 'Request failed', detail.errors ?? [])
    }
    if (Array.isArray(detail)) {
      throw new ApiError(res.status, 'Invalid request', detail.map((d: { loc?: string[]; msg: string }) => `${(d.loc ?? []).slice(1).join('.')}: ${d.msg}`))
    }
    throw new ApiError(res.status, typeof detail === 'string' ? detail : `Request failed (${res.status})`)
  }
  return body as T
}

function safeJson(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return { detail: text }
  }
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) })

export const api = {
  health: () => request<{ status: string }>('/api/health'),
  indicators: () => request<IndicatorInfo[]>('/api/indicators'),
  scenarios: () => request<Scenario[]>('/api/scenarios'),
  compile: (text: string, engine: Engine = 'auto') => post<CompileResult>('/api/compile', { text, engine }),
  llmSettings: () => request<LLMSettings>('/api/settings/llm'),
  saveLlmSettings: (s: { provider: string; base_url: string; model: string; api_key: string | null; timeout: number }) =>
    request<LLMSettings>('/api/settings/llm', { method: 'PUT', body: JSON.stringify(s) }),
  testLlm: () => post<LLMTest>('/api/settings/llm/test', {}),
  llmModels: () => request<{ models: string[] }>('/api/settings/llm/models'),
  recompile: (strategy: StrategyAST, source_text = '') =>
    post<CompileResult & { ok: boolean }>('/api/compile/ast', { strategy, source_text }),
  evaluate: (strategy: StrategyAST, data: DataSource, meta?: { strategy_id?: number | null; strategy_name?: string; record?: boolean }) =>
    post<EvalResult>('/api/evaluate', { strategy, data, ...meta }),
  explain: (strategy: StrategyAST, data: DataSource, index: number) => post<ExplainResult>('/api/explain', { strategy, data, index }),

  strategies: (q = '') => request<Strategy[]>(`/api/strategies${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  strategy: (id: number) => request<Strategy>(`/api/strategies/${id}`),
  createStrategy: (s: { name: string; description: string; tags?: string[]; notes?: string; compiled?: CompileResult }) =>
    post<Strategy>('/api/strategies', s),
  updateStrategy: (id: number, s: Partial<Pick<Strategy, 'name' | 'description' | 'tags' | 'notes' | 'compiled'>>) =>
    request<Strategy>(`/api/strategies/${id}`, { method: 'PATCH', body: JSON.stringify(s) }),
  duplicateStrategy: (id: number) => post<Strategy>(`/api/strategies/${id}/duplicate`, {}),
  deleteStrategy: (id: number) => request<void>(`/api/strategies/${id}`, { method: 'DELETE' }),

  datasets: () => request<Dataset[]>('/api/datasets'),
  datasetData: (id: number) => request<Dataset & { data: EvalResult['bars'] }>(`/api/datasets/${id}`),
  uploadDataset: (file: File, name: string) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('name', name)
    return request<Dataset>('/api/datasets', { method: 'POST', body: fd })
  },
  deleteDataset: (id: number) => request<void>(`/api/datasets/${id}`, { method: 'DELETE' }),
  sampleCsvUrl: `${BASE}/api/data/sample.csv`,

  experiments: (limit = 20) => request<Experiment[]>(`/api/experiments?limit=${limit}`),
  dashboard: () => request<Dashboard>('/api/dashboard'),
}
