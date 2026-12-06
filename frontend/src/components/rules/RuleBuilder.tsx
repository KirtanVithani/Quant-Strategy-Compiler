import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import clsx from 'clsx'
import { ArrowLeftRight, Copy, GitBranch, MousePointerClick, Plus, Trash2, Undo2 } from 'lucide-react'
import { memo, useMemo, useState } from 'react'
import type { CompareOp, ConditionNode, IndicatorInfo, Operand, RuleNode, Section, StrategyAST } from '../../api/types'
import { useWorkspace } from '../../context/Workspace'
import { OP_SYMBOL, defaultCondition, findNode, operandLabel, operandUnit, tempId, updateStrategy } from '../../lib/ast'
import { Badge, Button, Segmented } from '../ui'
import { OperandEditor } from './OperandEditor'

/* ------------------------------------------------------------------ layout */
type FlowData = Record<string, unknown> & {
  label?: string
  op?: string
  section?: Section
  node?: RuleNode
  selected?: boolean
  catalog?: IndicatorInfo[]
  trueCount?: number | null
  empty?: boolean
}

const COL = 150
const ROW = 104

function layoutTree(root: RuleNode | null, section: Section, yOffset: number, catalog: IndicatorInfo[], counts: Record<string, number>) {
  const nodes: Node<FlowData>[] = []
  const edges: Edge[] = []
  let leafRow = 0
  const color = section === 'entry' ? '#38e1b0' : '#f2707a'

  const place = (n: RuleNode, depth: number, parent: string): number => {
    let y: number
    if (n.type === 'logic') {
      const ys = n.children.map((c) => place(c, depth + 1, n.id))
      y = (Math.min(...ys) + Math.max(...ys)) / 2
    } else if (n.type === 'not') {
      y = place(n.child, depth + 1, n.id)
    } else {
      y = leafRow * ROW
      leafRow++
    }
    const type = n.type === 'logic' ? 'logic' : n.type === 'not' ? 'not' : 'condition'
    const h = type === 'condition' ? 76 : 36
    nodes.push({
      id: n.id,
      type,
      position: { x: 140 + depth * COL, y: yOffset + y + (76 - h) / 2 },
      data: { node: n, catalog, trueCount: counts[n.id] ?? null, op: n.type === 'logic' ? n.op : undefined },
    })
    edges.push({
      id: `${parent}->${n.id}`,
      source: parent,
      target: n.id,
      type: 'smoothstep',
      style: { stroke: '#36415a', strokeWidth: 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: '#36415a', width: 14, height: 14 },
    })
    return y
  }

  const rootId = `section-${section}`
  let y = 0
  if (root) y = place(root, 0, rootId)
  nodes.push({
    id: rootId,
    type: 'section',
    position: { x: 0, y: yOffset + y + 20 },
    data: { section, label: section === 'entry' ? 'ENTRY' : 'EXIT', empty: !root },
  })
  edges.forEach((e) => {
    if (e.source === rootId) e.style = { stroke: color, strokeWidth: 1.8 }
  })
  return { nodes, edges, height: Math.max(leafRow, 1) * ROW }
}

/* ------------------------------------------------------------------ nodes */
const SectionNode = memo(({ data, selected }: NodeProps<Node<FlowData>>) => (
  <div
    className={clsx(
      'rounded-xl px-4 py-2 font-mono text-xs font-bold tracking-[0.15em] ring-1 transition',
      data.section === 'entry' ? 'bg-mint-400/12 text-mint-300 ring-mint-400/40' : 'bg-rose-q/12 text-rose-q ring-rose-q/40',
      selected && 'ring-2',
    )}
  >
    {data.label}
    {data.empty && <div className="mt-0.5 font-sans text-[10px] font-normal tracking-normal text-ink-400">no rule · click</div>}
    <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-ink-500" />
  </div>
))

const LogicNode = memo(({ data, selected }: NodeProps<Node<FlowData>>) => (
  <div
    className={clsx(
      'rounded-full px-4 py-2 font-mono text-xs font-bold tracking-wider ring-1 transition',
      data.op === 'and' ? 'bg-iris-500/15 text-iris-300 ring-iris-400/40' : 'bg-sky-q/12 text-sky-q ring-sky-q/40',
      selected && 'ring-2 ring-offset-2 ring-offset-ink-900',
    )}
    title={data.op === 'and' ? 'AND — every branch must be true' : 'OR — at least one branch must be true'}
  >
    <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-ink-500" />
    {String(data.op).toUpperCase()}
    <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-ink-500" />
  </div>
))

const NotNode = memo(({ selected }: NodeProps<Node<FlowData>>) => (
  <div className={clsx('rounded-full bg-amber-q/12 px-4 py-2 font-mono text-xs font-bold tracking-wider text-amber-q ring-1 ring-amber-q/40', selected && 'ring-2')}>
    <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-ink-500" />
    NOT
    <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-0 !bg-ink-500" />
  </div>
))

function Chip({ op, catalog }: { op: Operand; catalog: IndicatorInfo[] }) {
  return (
    <span
      className={clsx(
        'max-w-[130px] truncate rounded-md px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-inset',
        op.kind === 'number' ? 'bg-ink-700/60 text-ink-100 ring-ink-500/40' : op.kind === 'field' ? 'bg-sky-q/10 text-sky-q ring-sky-q/25' : 'bg-iris-500/10 text-iris-300 ring-iris-400/25',
      )}
      title={operandLabel(op, catalog)}
    >
      {operandLabel(op, catalog)}
    </span>
  )
}

const CondNode = memo(({ data, selected }: NodeProps<Node<FlowData>>) => {
  const n = data.node as ConditionNode
  const catalog = data.catalog ?? []
  return (
    <div
      className={clsx(
        'w-[290px] rounded-xl border bg-ink-850 px-3 py-2.5 shadow-lg transition',
        selected ? 'border-mint-400/70 shadow-mint-400/10' : 'border-ink-600 hover:border-ink-500',
      )}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-0 !bg-ink-500" />
      <div className="mb-1.5 flex items-center justify-between">
        <span className={clsx('font-mono text-[9px] font-semibold uppercase tracking-[0.16em]', n.type === 'cross' ? 'text-amber-q' : 'text-ink-400')}>
          {n.type === 'cross' ? `crossover · ${n.direction}` : 'comparison'}
        </span>
        {data.trueCount !== null && data.trueCount !== undefined && (
          <span className="font-mono text-[10px] text-mint-400" title="Bars where this condition was true in the last test run">
            ✓ {data.trueCount}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <Chip op={n.left} catalog={catalog} />
        <span className={clsx('shrink-0 font-mono text-sm font-bold', n.type === 'cross' ? 'text-amber-q' : 'text-ink-50')}>
          {n.type === 'cross' ? (n.direction === 'above' ? '↗' : '↘') : OP_SYMBOL[n.op]}
        </span>
        <Chip op={n.right} catalog={catalog} />
      </div>
    </div>
  )
})

const nodeTypes = { section: SectionNode, logic: LogicNode, not: NotNode, condition: CondNode }

/* ------------------------------------------------------------------ editing helpers */
function addCondition(ast: StrategyAST, targetId: string, newNode: RuleNode = defaultCondition()): StrategyAST {
  if (targetId.startsWith('section-')) {
    const section = targetId.replace('section-', '') as Section
    const root = ast[section]
    if (!root) return { ...ast, [section]: newNode }
    if (root.type === 'logic' && root.op === 'and') return { ...ast, [section]: { ...root, children: [...root.children, newNode] } }
    return { ...ast, [section]: { id: tempId(), type: 'logic', op: 'and', children: [root, newNode] } }
  }
  return updateStrategy(ast, targetId, (n) =>
    n.type === 'logic' ? { ...n, children: [...n.children, newNode] } : { id: tempId(), type: 'logic', op: 'and', children: [n, newNode] },
  )
}

/* ------------------------------------------------------------------ inspector */
function Inspector({ ast, selected, onChange, onSelect }: { ast: StrategyAST; selected: string | null; onChange: (a: StrategyAST) => void; onSelect: (id: string | null) => void }) {
  const { catalog } = useWorkspace()
  if (!selected) {
    return (
      <div className="space-y-4 p-4 text-sm text-ink-300">
        <div className="flex items-start gap-3">
          <MousePointerClick className="mt-0.5 h-4 w-4 shrink-0 text-mint-400" />
          <p>Click any box in the diagram to edit it. Change indicators, periods, comparison operators, switch AND/OR, or add new conditions.</p>
        </div>
        <div className="space-y-2 rounded-xl bg-ink-900/60 p-3 text-xs text-ink-400 ring-1 ring-ink-700">
          <div className="flex items-center gap-2"><Badge tone="iris">AND</Badge> every branch must be true</div>
          <div className="flex items-center gap-2"><Badge tone="sky">OR</Badge> at least one branch is true</div>
          <div className="flex items-center gap-2"><Badge tone="amber">NOT</Badge> flips the result of its branch</div>
          <div className="flex items-center gap-2"><Badge tone="amber">↗ ↘</Badge> crossover: a one-bar event</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['entry', 'exit'] as Section[]).map((s) => (
            <Button key={s} size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => onChange(addCondition(ast, `section-${s}`))}>
              Add {s} condition
            </Button>
          ))}
        </div>
      </div>
    )
  }

  if (selected.startsWith('section-')) {
    const section = selected.replace('section-', '') as Section
    return (
      <div className="space-y-3 p-4">
        <h3 className="text-sm font-semibold text-ink-50">{section === 'entry' ? 'Entry rule' : 'Exit rule'}</h3>
        <p className="text-xs text-ink-400">{ast[section] ? 'Add more conditions to this rule (they are combined with AND).' : 'This rule is empty.'}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => onChange(addCondition(ast, selected))}>
            Add condition
          </Button>
          <Button
            size="sm"
            icon={<GitBranch className="h-3.5 w-3.5" />}
            onClick={() => onChange(addCondition(ast, selected, { id: tempId(), type: 'logic', op: 'or', children: [defaultCondition(), defaultCondition()] }))}
          >
            Add OR group
          </Button>
          {ast[section] && (
            <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => { onChange({ ...ast, [section]: null }); onSelect(null) }}>
              Clear rule
            </Button>
          )}
        </div>
      </div>
    )
  }

  const found = findNode(ast, selected)
  if (!found) return <div className="p-4 text-sm text-ink-400">Selection no longer exists.</div>
  const { node } = found
  const replace = (fn: (n: RuleNode) => RuleNode | null) => onChange(updateStrategy(ast, node.id, fn))
  const remove = () => {
    replace(() => null)
    onSelect(null)
  }
  const wrapNot = () => replace((n) => ({ id: tempId(), type: 'not', child: n }))

  if (node.type === 'logic') {
    return (
      <div className="space-y-4 p-4">
        <h3 className="text-sm font-semibold text-ink-50">Logic group</h3>
        <Segmented
          value={node.op}
          onChange={(op) => replace((n) => ({ ...(n as typeof node), op }))}
          options={[
            { value: 'and', label: 'AND — all true' },
            { value: 'or', label: 'OR — any true' },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => onChange(addCondition(ast, node.id))}>
            Add condition
          </Button>
          <Button
            size="sm"
            icon={<GitBranch className="h-3.5 w-3.5" />}
            onClick={() => onChange(addCondition(ast, node.id, { id: tempId(), type: 'logic', op: node.op === 'and' ? 'or' : 'and', children: [defaultCondition(), defaultCondition()] }))}
          >
            Add {node.op === 'and' ? 'OR' : 'AND'} sub-group
          </Button>
          <Button size="sm" onClick={wrapNot}>Wrap in NOT</Button>
          <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={remove}>Delete group</Button>
        </div>
      </div>
    )
  }

  if (node.type === 'not') {
    return (
      <div className="space-y-4 p-4">
        <h3 className="text-sm font-semibold text-ink-50">NOT</h3>
        <p className="text-xs text-ink-400">Turns true into false and false into true. Insufficient data stays insufficient.</p>
        <div className="flex gap-2">
          <Button size="sm" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => replace((n) => (n as typeof node).child)}>Remove NOT</Button>
          <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={remove}>Delete</Button>
        </div>
      </div>
    )
  }

  const cond = node as ConditionNode
  const setCond = (patch: Partial<ConditionNode> | ((c: ConditionNode) => ConditionNode)) =>
    replace((n) => (typeof patch === 'function' ? patch(n as ConditionNode) : ({ ...(n as ConditionNode), ...patch } as ConditionNode)))
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink-50">Condition</h3>
        <span className="font-mono text-[10px] text-ink-500">{cond.id}</span>
      </div>
      <Segmented
        value={cond.type}
        onChange={(t) =>
          setCond((c) =>
            t === 'cross'
              ? { id: c.id, type: 'cross', direction: c.type === 'compare' && c.op.startsWith('<') ? 'below' : 'above', left: c.left, right: c.right }
              : { id: c.id, type: 'compare', op: c.type === 'cross' && c.direction === 'below' ? '<' : '>', left: c.left, right: c.right },
          )
        }
        options={[
          { value: 'compare', label: 'Comparison', hint: 'True on every bar where the relation holds' },
          { value: 'cross', label: 'Crossover', hint: 'True only on the bar where the relation starts' },
        ]}
      />
      <OperandEditor label="Left side" operand={cond.left} catalog={catalog} otherUnit={operandUnit(cond.right, catalog)} onChange={(left) => setCond({ left })} />
      <div className="flex items-center gap-2">
        {cond.type === 'compare' ? (
          <select className="input font-mono" value={cond.op} onChange={(e) => setCond({ op: e.target.value as CompareOp })}>
            {(['>', '<', '>=', '<=', '==', '!='] as CompareOp[]).map((o) => (
              <option key={o} value={o}>
                {OP_SYMBOL[o]} {{ '>': 'greater than', '<': 'less than', '>=': 'greater or equal', '<=': 'less or equal', '==': 'equal to', '!=': 'not equal to' }[o]}
              </option>
            ))}
          </select>
        ) : (
          <select className="input" value={cond.direction} onChange={(e) => setCond({ direction: e.target.value as 'above' | 'below' })}>
            <option value="above">↗ crosses above</option>
            <option value="below">↘ crosses below</option>
          </select>
        )}
        <Button
          size="sm"
          variant="subtle"
          title="Swap left and right"
          onClick={() =>
            setCond((c) => {
              const flip: Record<CompareOp, CompareOp> = { '>': '<', '<': '>', '>=': '<=', '<=': '>=', '==': '==', '!=': '!=' }
              return c.type === 'compare'
                ? { ...c, left: c.right, right: c.left, op: flip[c.op] }
                : { ...c, left: c.right, right: c.left, direction: c.direction === 'above' ? 'below' : 'above' }
            })
          }
          icon={<ArrowLeftRight className="h-3.5 w-3.5" />}
        />
      </div>
      <OperandEditor label="Right side" operand={cond.right} catalog={catalog} otherUnit={operandUnit(cond.left, catalog)} onChange={(right) => setCond({ right })} />
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="sm" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => onChange(addCondition(ast, cond.id, { ...structuredClone(cond), id: tempId() }))}>
          Duplicate
        </Button>
        <Button size="sm" onClick={wrapNot}>Wrap in NOT</Button>
        <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={remove}>Delete</Button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ main */
export function RuleBuilder({ ast }: { ast: StrategyAST }) {
  const { catalog, applyAst, evaluation, evaluationStale } = useWorkspace()
  const [selected, setSelected] = useState<string | null>(null)

  const counts = useMemo(() => {
    const out: Record<string, number> = {}
    if (evaluation && !evaluationStale) for (const c of evaluation.conditions) out[c.id] = c.counts.true
    return out
  }, [evaluation, evaluationStale])

  const { nodes, edges, height } = useMemo(() => {
    const a = layoutTree(ast.entry, 'entry', 0, catalog, counts)
    const b = layoutTree(ast.exit, 'exit', a.height + 70, catalog, counts)
    const nodes = [...a.nodes, ...b.nodes].map((n) => ({ ...n, selected: n.id === selected }))
    return { nodes, edges: [...a.edges, ...b.edges], height: a.height + b.height + 70 }
  }, [ast, catalog, counts, selected])

  const flowHeight = Math.min(Math.max(height + 80, 360), 720)

  return (
    <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid-bg relative border-b border-ink-700/70 lg:border-b-0 lg:border-r" style={{ height: flowHeight }}>
        <ReactFlow
          key={`${nodes.length}-${edges.length}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1.05 }}
          nodesDraggable={false}
          nodesConnectable={false}
          onNodeClick={(_, n) => setSelected(n.id)}
          onPaneClick={() => setSelected(null)}
          minZoom={0.3}
          maxZoom={1.6}
        >
          <Background gap={22} size={1} color="#1b2232" />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>
      <div className="max-h-[720px] overflow-y-auto">
        <Inspector ast={ast} selected={selected} onSelect={setSelected} onChange={(a) => applyAst(a)} />
      </div>
    </div>
  )
}
