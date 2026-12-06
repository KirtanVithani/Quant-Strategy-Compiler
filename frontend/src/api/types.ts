export type Section = 'entry' | 'exit'

export type NumberOperand = { kind: 'number'; value: number; display?: string; percent?: boolean }
export type FieldOperand = { kind: 'field'; field: PriceField; offset?: number }
export type IndicatorOperand = {
  kind: 'indicator'
  name: string
  params: Record<string, number | string>
  offset?: number
}
export type Operand = NumberOperand | FieldOperand | IndicatorOperand
export type PriceField = 'open' | 'high' | 'low' | 'close' | 'volume'

export type CompareOp = '>' | '<' | '>=' | '<=' | '==' | '!='

export type LogicNode = { id: string; type: 'logic'; op: 'and' | 'or'; children: RuleNode[] }
export type NotNode = { id: string; type: 'not'; child: RuleNode }
export type CompareNode = { id: string; type: 'compare'; op: CompareOp; left: Operand; right: Operand }
export type CrossNode = { id: string; type: 'cross'; direction: 'above' | 'below'; left: Operand; right: Operand }
export type ConditionNode = CompareNode | CrossNode
export type RuleNode = LogicNode | NotNode | CompareNode | CrossNode

export type StrategyAST = { entry: RuleNode | null; exit: RuleNode | null }

export type Severity = 'question' | 'assumption' | 'warning' | 'error'
export type Clarification = {
  severity: Severity
  message: string
  section: Section | 'general'
  span: string | null
  options: { label: string; replacement: string }[]
  code: string
}

export type Definition = {
  key: string
  label: string
  symbol: string
  formula: string
  general_formula?: string
  explanation: string
  description?: string
  unit: string
  warmup: number
}

export type MathCondition = {
  id: string
  label: string
  section: Section
  text: string
  expression: string
  explanation: string
}

export type MathView = {
  definitions: Definition[]
  conditions: MathCondition[]
  entry: { compact: string; expanded: string; warmup: number } | null
  exit: { compact: string; expanded: string; warmup: number } | null
  notes: string[]
}

export type CompileResult = {
  schema_version: string
  source_text: string
  strategy: StrategyAST
  summary: { entry: string | null; exit: string | null }
  indicators: { key: string; label: string; operand: Operand }[]
  conditions: { id: string; section: Section; type: string; text: string }[]
  clarifications: Clarification[]
  canonical: { entry?: string[]; exit?: string[] }
  math: MathView
  python: string
  ok: boolean
  engine?: {
    used: 'rules' | 'llm'
    label: string
    provider?: string
    model?: string
    latency_ms?: number
    cached?: boolean
    attempts?: number
    fallback_reason?: string
  }
  cross_check?: { agrees: boolean | null; rules_summary: { entry: string | null; exit: string | null } }
}

export type Engine = 'auto' | 'llm' | 'rules'

export type LLMProvider = 'none' | 'ollama' | 'openai' | 'anthropic'
export type LLMSettings = {
  provider: LLMProvider
  base_url: string
  effective_base_url: string
  model: string
  timeout: number
  api_key_set: boolean
  api_key_hint: string
  enabled: boolean
  label: string
  providers: { id: LLMProvider; label: string; base_url: string; needs_key: boolean }[]
}
export type LLMTest = { ok: boolean; message: string; latency_ms?: number; summary?: { entry: string | null; exit: string | null }; agrees_with_rules?: boolean | null }

export type ParamInfo = { name: string; default: number | string; kind: 'int' | 'float' | 'source'; label: string; min: number; max: number }
export type IndicatorInfo = {
  name: string
  label: string
  full_name: string
  unit: string
  overlay: boolean
  description: string
  formula: string
  formula_explained: string
  params: ParamInfo[]
}

export type ScenarioId = 'bullish' | 'bearish' | 'sideways' | 'volatile' | 'regime'
export type DataSource =
  | { source: 'synthetic'; scenario: ScenarioId; bars: number; seed: number; start_price: number }
  | { source: 'dataset'; dataset_id: number }

export type ExplainValue = { label: string; value: number | null; display: string; key: string | null }
export type ExplainNode = {
  id: string
  type: RuleNode['type']
  op?: 'and' | 'or'
  label: string
  result: boolean | null
  explanation: string
  values?: ExplainValue[]
  children?: ExplainNode[]
}

export type ScenarioExample = { index: number; date: string; explanation: ExplainNode }

export type EvalResult = {
  bars: { date: string[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] }
  columns: { key: string; label: string; overlay: boolean; unit: string }[]
  indicators: Record<string, (number | null)[]>
  results: Record<string, (boolean | null)[]>
  conditions: { id: string; section: Section; text: string; counts: Counts }[]
  summary: Record<Section, { root_id: string; counts: Counts; first_valid_index: number | null; signal_indices: number[] } | null>
  scenarios?: Partial<Record<Section, Record<'true' | 'false' | 'insufficient', ScenarioExample[]>>>
  data_label: string
  experiment_id?: number
}
export type Counts = { true: number; false: number; insufficient: number }

export type ExplainResult = { index: number; date: string; entry: ExplainNode | null; exit: ExplainNode | null }

export type Strategy = {
  id: number
  name: string
  description: string
  notes: string
  tags: string[]
  compiled: CompileResult
  created_at: string
  updated_at: string
}

export type Dataset = {
  id: number
  name: string
  filename: string
  rows: number
  start: string
  end: string
  report: { rows_in_file: number; rows_used: number; column_mapping: Record<string, string>; warnings: string[] }
  created_at: string
}

export type Experiment = {
  id: number
  strategy_id: number | null
  strategy_name: string
  data_label: string
  bars: number
  entry_signals: number
  exit_signals: number
  created_at: string
}

export type Dashboard = {
  counts: { strategies: number; datasets: number; experiments: number; conditions: number }
  indicator_usage: { name: string; count: number }[]
  recent_strategies: Strategy[]
  recent_experiments: Experiment[]
}

export type Scenario = { id: ScenarioId; label: string; description: string }
