import { Check, Copy, Download } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { Button } from './ui'

const PY_KEYWORDS = new Set(['import', 'from', 'def', 'return', 'if', 'else', 'for', 'in', 'and', 'or', 'not', 'None', 'True', 'False', 'as', 'lambda'])

function highlightPython(line: string) {
  const idx = findComment(line)
  const code = idx >= 0 ? line.slice(0, idx) : line
  const comment = idx >= 0 ? line.slice(idx) : ''
  const parts = code.split(/(\b\w+\b|'[^']*'|"[^"]*"|\d+\.?\d*)/g)
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null
        if (/^['"]/.test(p)) return <span key={i} className="text-amber-q">{p}</span>
        if (/^\d/.test(p)) return <span key={i} className="text-sky-q">{p}</span>
        if (PY_KEYWORDS.has(p)) return <span key={i} className="text-iris-300">{p}</span>
        if (/^(sma|ema|rsi|atr|macd|rolling|mean|std|shift|pct_change|ewm|max|min|clip|diff|concat|abs)$/.test(p))
          return <span key={i} className="text-mint-300">{p}</span>
        return <Fragment key={i}>{p}</Fragment>
      })}
      {comment && <span className="text-ink-400 italic">{comment}</span>}
    </>
  )
}

function findComment(line: string) {
  let q: string | null = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === q) q = null
    } else if (c === '"' || c === "'") q = c
    else if (c === '#') return i
  }
  return -1
}

export function CodeBlock({ code, language = 'python', filename }: { code: string; language?: 'python' | 'json' | 'text'; filename?: string }) {
  const [copied, setCopied] = useState(false)
  const lines = useMemo(() => code.split('\n'), [code])
  const docFlags = useMemo(() => {
    let inDoc = false
    return lines.map((ln) => {
      const n = (ln.match(/"""/g) ?? []).length
      const flag = inDoc || n > 0
      if (n % 2 === 1) inDoc = !inDoc
      return flag
    })
  }, [lines])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  const download = () => {
    const blob = new Blob([code], { type: 'text/plain' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = filename ?? (language === 'json' ? 'strategy.json' : 'strategy.py')
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <div className="relative overflow-hidden rounded-xl border border-ink-700 bg-ink-950">
      <div className="flex items-center justify-between border-b border-ink-700/70 px-3 py-2">
        <span className="font-mono text-[11px] text-ink-400">{filename ?? language}</span>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={copy} icon={copied ? <Check className="h-3.5 w-3.5 text-mint-400" /> : <Copy className="h-3.5 w-3.5" />}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button size="sm" variant="ghost" onClick={download} icon={<Download className="h-3.5 w-3.5" />}>
            Download
          </Button>
        </div>
      </div>
      <pre className="max-h-[640px] overflow-auto py-3 font-mono text-[12px] leading-[1.65]">
        {lines.map((ln, i) => {
          const docLine = docFlags[i]
          return (
            <div key={i} className="flex hover:bg-ink-900/60">
              <span className="w-10 shrink-0 select-none pr-3 text-right text-ink-600">{i + 1}</span>
              <code className="whitespace-pre pr-4 text-ink-100">
                {language === 'python' ? (docLine ? <span className="text-ink-400">{ln}</span> : highlightPython(ln)) : ln}
              </code>
            </div>
          )
        })}
      </pre>
    </div>
  )
}
