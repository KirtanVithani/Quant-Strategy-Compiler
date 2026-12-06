import type { CompareOp, ConditionNode, IndicatorInfo, Operand, RuleNode, Section, StrategyAST } from '../api/types'

export const OP_SYMBOL: Record<CompareOp, string> = { '>': '>', '<': '<', '>=': '≥', '<=': '≤', '==': '=', '!=': '≠' }
export const OP_WORDS: Record<CompareOp, string> = {
  '>': 'is above',
  '<': 'is below',
  '>=': 'is at or above',
  '<=': 'is at or below',
  '==': 'equals',
  '!=': 'is not equal to',
}

const FIELD_LABEL: Record<string, string> = { open: 'Open', high: 'High', low: 'Low', close: 'Close', volume: 'Volume' }

export function operandLabel(op: Operand, catalog: IndicatorInfo[] = []): string {
  if (op.kind === 'number') return op.display ?? String(op.value)
  const off = op.offset ?? 0
  let base: string
  if (op.kind === 'field') base = FIELD_LABEL[op.field]
  else {
    const spec = catalog.find((c) => c.name === op.name)
    if (!spec) base = `${op.name.toUpperCase()}(${Object.values(op.params).join(', ')})`
    else {
      const args = spec.params
        .filter((p) => p.kind !== 'source' || op.params[p.name] !== p.default)
        .map((p) => op.params[p.name] ?? p.default)
      base = `${spec.label}(${args.join(', ')})`
    }
  }
  return off ? `${base}[${off} ago]` : base
}

export function conditionText(n: ConditionNode, catalog: IndicatorInfo[] = []) {
  const l = operandLabel(n.left, catalog)
  const r = operandLabel(n.right, catalog)
  return n.type === 'cross' ? `${l} crosses ${n.direction} ${r}` : `${l} ${OP_WORDS[n.op]} ${r}`
}

let tmp = 0
export const tempId = () => `tmp${Date.now().toString(36)}${(tmp++).toString(36)}`

export function mapNode(node: RuleNode, id: string, fn: (n: RuleNode) => RuleNode | null): RuleNode | null {
  if (node.id === id) return fn(node)
  if (node.type === 'logic') {
    const children = node.children.map((c) => mapNode(c, id, fn)).filter((c): c is RuleNode => c !== null)
    if (children.length === 0) return null
    if (children.length === 1 && node.children.length > 1) return children[0]
    return { ...node, children }
  }
  if (node.type === 'not') {
    const child = mapNode(node.child, id, fn)
    return child ? { ...node, child } : null
  }
  return node
}

export function updateStrategy(ast: StrategyAST, id: string, fn: (n: RuleNode) => RuleNode | null): StrategyAST {
  return {
    entry: ast.entry ? mapNode(ast.entry, id, fn) : null,
    exit: ast.exit ? mapNode(ast.exit, id, fn) : null,
  }
}

export function findNode(ast: StrategyAST, id: string): { node: RuleNode; section: Section } | null {
  for (const section of ['entry', 'exit'] as Section[]) {
    const root = ast[section]
    if (!root) continue
    const stack: RuleNode[] = [root]
    while (stack.length) {
      const n = stack.pop()!
      if (n.id === id) return { node: n, section }
      if (n.type === 'logic') stack.push(...n.children)
      if (n.type === 'not') stack.push(n.child)
    }
  }
  return null
}

export function defaultCondition(): ConditionNode {
  return {
    id: tempId(),
    type: 'compare',
    op: '>',
    left: { kind: 'field', field: 'close', offset: 0 },
    right: { kind: 'indicator', name: 'sma', params: { period: 20, source: 'close' }, offset: 0 },
  }
}

export function defaultOperandFor(kind: Operand['kind'], catalog: IndicatorInfo[], name = 'sma'): Operand {
  if (kind === 'number') return { kind: 'number', value: 30, display: '30' }
  if (kind === 'field') return { kind: 'field', field: 'close', offset: 0 }
  const spec = catalog.find((c) => c.name === name)
  const params: Record<string, number | string> = {}
  spec?.params.forEach((p) => (params[p.name] = p.default))
  return { kind: 'indicator', name, params, offset: 0 }
}

export function countConditions(n: RuleNode | null): number {
  if (!n) return 0
  if (n.type === 'logic') return n.children.reduce((a, c) => a + countConditions(c), 0)
  if (n.type === 'not') return countConditions(n.child)
  return 1
}

export function operandUnit(op: Operand, catalog: IndicatorInfo[]): string {
  if (op.kind === 'number') return 'number'
  if (op.kind === 'field') return op.field === 'volume' ? 'volume' : 'price'
  if ((op.name === 'sma' || op.name === 'ema') && op.params.source === 'volume') return 'volume'
  return catalog.find((c) => c.name === op.name)?.unit ?? 'price'
}
