import clsx from 'clsx'
import type { ExplainNode } from '../../api/types'
import { ResultBadge } from '../ui'

export function ExplainTree({ node, depth = 0 }: { node: ExplainNode; depth?: number }) {
  const isLogic = node.type === 'logic' || node.type === 'not'
  const accent = node.result === true ? 'border-l-mint-400' : node.result === false ? 'border-l-rose-q' : 'border-l-amber-q'
  return (
    <div className={clsx('rounded-xl border border-ink-700 border-l-2 bg-ink-900/50', accent, depth > 0 && 'mt-2')}>
      <div className="flex items-start gap-3 px-3 py-2.5">
        <ResultBadge value={node.result} size="sm" />
        <div className="min-w-0 flex-1">
          <div className={clsx('text-[13px] text-ink-50', isLogic && 'font-mono text-xs font-semibold uppercase tracking-wider text-ink-300')}>
            {isLogic ? (node.type === 'not' ? 'NOT' : `${(node.op ?? '').toUpperCase()} · ${node.children?.length ?? 0} parts`) : node.label}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-300">{node.explanation}</p>
          {node.values && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {node.values.map((v, i) => (
                <span key={i} className="rounded-md bg-ink-800 px-1.5 py-0.5 font-mono text-[11px] text-ink-200 ring-1 ring-ink-700">
                  {v.label !== v.display && <span className="text-ink-400">{v.label} </span>}{v.display}
                </span>
              ))}
            </div>
          )}
          {node.children && (
            <div className="mt-1">
              {node.children.map((c) => (
                <ExplainTree key={c.id} node={c} depth={depth + 1} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

