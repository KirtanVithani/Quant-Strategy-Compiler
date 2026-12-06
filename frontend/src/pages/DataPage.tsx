import clsx from 'clsx'
import { AlertTriangle, CheckCircle2, Database, Download, FileUp, FlaskConical, Trash2, UploadCloud } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, ApiError } from '../api/client'
import type { Dataset } from '../api/types'
import { PageHeader } from '../components/layout/Layout'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorBox, Field, Modal, Spinner } from '../components/ui'
import { useWorkspace } from '../context/Workspace'

export default function DataPage() {
  const ws = useWorkspace()
  const navigate = useNavigate()
  const [datasets, setDatasets] = useState<Dataset[] | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<{ message: string; details: string[] } | null>(null)
  const [result, setResult] = useState<Dataset | null>(null)
  const [drag, setDrag] = useState(false)
  const [preview, setPreview] = useState<{ id: number; rows: { date: string; close: number }[] } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Dataset | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(() => api.datasets().then(setDatasets).catch(() => setDatasets([])), [])
  useEffect(() => {
    load()
  }, [load])

  const pick = (f: File | undefined) => {
    if (!f) return
    setFile(f)
    setName(f.name.replace(/\.[^.]+$/, ''))
    setError(null)
    setResult(null)
  }

  const upload = async () => {
    if (!file) return
    setUploading(true)
    setError(null)
    try {
      const d = await api.uploadDataset(file, name)
      setResult(d)
      setFile(null)
      ws.toast(`Imported ${d.rows} bars from ${d.filename}`, 'success')
      load()
      showPreview(d.id)
    } catch (e) {
      const err = e as ApiError
      setError({ message: err.message, details: err.details ?? [] })
    } finally {
      setUploading(false)
    }
  }

  const showPreview = async (id: number) => {
    try {
      const d = await api.datasetData(id)
      setPreview({ id, rows: d.data.date.map((date, i) => ({ date, close: d.data.close[i] })) })
    } catch {
      setPreview(null)
    }
  }

  const remove = async (d: Dataset) => {
    await api.deleteDataset(d.id)
    if (ws.dataSource.source === 'dataset' && ws.dataSource.dataset_id === d.id)
      ws.setDataSource({ source: 'synthetic', scenario: 'regime', bars: 400, seed: 42, start_price: 100 })
    if (preview?.id === d.id) setPreview(null)
    ws.toast(`Deleted “${d.name}”`, 'info')
    setConfirmDelete(null)
    load()
  }

  return (
    <div>
      <PageHeader
        eyebrow="Bring your own data"
        title="CSV Data Import"
        subtitle="Upload daily or intraday OHLCV data exported from any charting tool. Files are validated, cleaned and stored locally — nothing is sent anywhere else."
        actions={
          <a href={api.sampleCsvUrl} download>
            <Button icon={<Download className="h-4 w-4" />}>Sample CSV</Button>
          </a>
        }
      />
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader title="Upload" icon={<FileUp className="h-4 w-4" />} />
            <div className="space-y-4 p-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDrag(true)
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDrag(false)
                  pick(e.dataTransfer.files[0])
                }}
                onClick={() => inputRef.current?.click()}
                className={clsx(
                  'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition',
                  drag ? 'border-mint-400 bg-mint-400/5' : 'border-ink-600 hover:border-ink-500 hover:bg-ink-800/40',
                )}
              >
                <UploadCloud className="h-8 w-8 text-ink-300" />
                <p className="text-sm text-ink-100">{file ? file.name : 'Drop a CSV file here or click to browse'}</p>
                <p className="text-xs text-ink-400">{file ? `${(file.size / 1024).toFixed(1)} KB` : 'Up to 10 MB · max 5,000 most recent bars are kept'}</p>
                <input ref={inputRef} type="file" accept=".csv,text/csv,.txt" hidden onChange={(e) => pick(e.target.files?.[0])} />
              </div>
              {file && (
                <>
                  <Field label="Dataset name">
                    <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                  </Field>
                  <Button variant="primary" className="w-full" onClick={upload} loading={uploading} icon={<UploadCloud className="h-4 w-4" />}>
                    Validate & import
                  </Button>
                </>
              )}
              {error && <ErrorBox message={error.message} details={error.details} />}
              {result && (
                <div className="space-y-2 rounded-xl border border-mint-400/30 bg-mint-400/[0.05] p-4 text-sm">
                  <div className="flex items-center gap-2 font-medium text-mint-300">
                    <CheckCircle2 className="h-4 w-4" /> Imported “{result.name}”
                  </div>
                  <p className="text-xs text-ink-300">
                    {result.report.rows_used} of {result.report.rows_in_file} rows used · {result.start} → {result.end}
                  </p>
                  <p className="font-mono text-[11px] text-ink-400">
                    {Object.entries(result.report.column_mapping).map(([k, v]) => `${k}←"${v}"`).join('  ')}
                  </p>
                  {result.report.warnings.map((w, i) => (
                    <p key={i} className="flex gap-2 text-xs text-amber-q">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {w}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </Card>
          <Card>
            <CardHeader title="Expected format" />
            <div className="space-y-3 p-5 text-sm text-ink-300">
              <pre className="overflow-x-auto rounded-xl bg-ink-950 p-3 font-mono text-[12px] text-ink-100">
{`date,open,high,low,close,volume
2024-01-02,101.2,103.5,100.8,102.9,1250000
2024-01-03,102.9,104.1,102.0,103.6,1180000`}
              </pre>
              <ul className="list-disc space-y-1 pl-5 text-xs">
                <li>Column names are matched flexibly (e.g. <span className="font-mono">Date, Open, Close Price, Adj Close, Vol</span>). Volume is optional.</li>
                <li>Comma, semicolon or tab separated. Thousands separators are removed.</li>
                <li>Rows are sorted by date; duplicates, blank and non-positive prices are dropped.</li>
                <li>High/low are widened if they don't contain open and close. At least 30 valid bars are required.</li>
              </ul>
            </div>
          </Card>
        </div>

        <div className="space-y-6 xl:col-span-7">
          <Card>
            <CardHeader title="Your datasets" icon={<Database className="h-4 w-4" />} actions={datasets && <Badge>{datasets.length}</Badge>} />
            {datasets === null ? (
              <div className="grid h-40 place-items-center"><Spinner /></div>
            ) : datasets.length === 0 ? (
              <EmptyState icon={<Database className="h-5 w-5" />} title="No datasets yet">
                Upload a CSV, or download the sample file to see the expected structure.
              </EmptyState>
            ) : (
              <div className="divide-y divide-ink-700/70">
                {datasets.map((d) => (
                  <div key={d.id} className={clsx('flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between', preview?.id === d.id && 'bg-ink-800/40')}>
                    <button className="min-w-0 text-left" onClick={() => showPreview(d.id)}>
                      <div className="truncate text-sm font-medium text-ink-50">{d.name}</div>
                      <div className="font-mono text-[11px] text-ink-400">
                        {d.rows} bars · {d.start} → {d.end}
                        {d.report.warnings.length > 0 && <span className="ml-2 text-amber-q">{d.report.warnings.length} note(s)</span>}
                      </div>
                    </button>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<FlaskConical className="h-3.5 w-3.5" />}
                        onClick={() => {
                          ws.setDataSource({ source: 'dataset', dataset_id: d.id })
                          navigate('/playground')
                        }}
                      >
                        Test on this
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(d)} aria-label="Delete dataset" icon={<Trash2 className="h-3.5 w-3.5" />} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          {preview && (
            <Card>
              <CardHeader title={`Preview · ${datasets?.find((d) => d.id === preview.id)?.name ?? ''}`} subtitle="Closing price" />
              <div className="p-4">
                <ResponsiveContainer width="100%" height={240}>
                  <AreaChart data={preview.rows} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="pv" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38e1b0" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#38e1b0" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="date" stroke="#36415a" tick={{ fill: '#5b6781' }} minTickGap={60} tickLine={false} />
                    <YAxis stroke="#36415a" tick={{ fill: '#5b6781' }} domain={['auto', 'auto']} orientation="right" tickLine={false} axisLine={false} width={60} />
                    <Tooltip contentStyle={{ background: 'rgba(10,13,20,0.95)', border: '1px solid #252e42', borderRadius: 12, fontSize: 12 }} />
                    <Area type="monotone" dataKey="close" stroke="#38e1b0" strokeWidth={1.5} fill="url(#pv)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
        </div>
      </div>
      <Modal
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title="Delete dataset?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => confirmDelete && remove(confirmDelete)} icon={<Trash2 className="h-4 w-4" />}>Delete</Button>
          </>
        }
      >
        <p className="text-sm text-ink-300">“{confirmDelete?.name}” will be permanently removed from the local database.</p>
      </Modal>
    </div>
  )
}
