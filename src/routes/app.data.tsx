import { createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileUp,
  Lock,
  ScanSearch,
  Sigma,
  TrendingUp,
  Waves,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { EnvironmentAssistant } from '@/components/app/environment-assistant'
import { PageHeader, SampleTag, StatusPill } from '@/components/app/status'
import { TrendChart } from '@/components/data/trend-chart'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { getEnvironment } from '@/config/environments'
import { SAMPLE_DATASET_CSV, SAMPLE_DATASET_NAME } from '@/fixtures'
import { logActivity } from '@/lib/activity'
import {
  deriveFindings,
  downloadText,
  isMissing,
  parseCsv,
  profileTable,
  toCsv,
  toNumber,
  type Finding,
  type ParsedTable,
} from '@/lib/dataset'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app/data')({
  validateSearch: (search: Record<string, unknown>): { sample?: boolean } => ({
    sample:
      search.sample === true || search.sample === 'true' ? true : undefined,
  }),
  head: () => ({ meta: [{ title: 'Data Intelligence | MINEIQ' }] }),
  component: DataPage,
})

const MAX_BYTES = 10 * 1024 * 1024

const DATA_STARTERS = [
  {
    label: 'Reconcile availability and tonnes',
    prompt:
      'Hoisted tonnes dropped 14% over 30 days while LHD availability declined from 87% to 75%. Build a structured investigation table separating mechanical, operational and data-quality causes.',
  },
  {
    label: 'Grade and recovery variance',
    prompt:
      'Plant feed grade shows high shift-to-shift variability and three statistical outliers while recovery slipped 2.5 percentage points. Outline the sampling, reconciliation and metallurgical checks needed.',
  },
  {
    label: 'Shift KPI monitoring framework',
    prompt:
      'Recommend a concise daily shift KPI table covering mine-to-mill tonnage, dilution, equipment utilisation and data-quality checks for an underground gold operation.',
  },
] as const

function sampleDataset(): LoadedDataset {
  return {
    name: SAMPLE_DATASET_NAME,
    sizeBytes: SAMPLE_DATASET_CSV.length,
    sample: true,
    table: parseCsv(SAMPLE_DATASET_CSV),
  }
}

function logDataset(name: string, table: ParsedTable, isSample: boolean) {
  logActivity({
    kind: 'dataset',
    title: isSample
      ? 'Sample production log profiled'
      : `Dataset profiled: ${name}`,
    detail: `${table.rows.length.toLocaleString()} rows · ${table.headers.length} columns`,
    to: '/app/data',
  })
}

interface LoadedDataset {
  name: string
  sizeBytes: number
  sample: boolean
  table: ParsedTable
}

type LoadState =
  | { status: 'idle' }
  | { status: 'loading'; name: string }
  | { status: 'error'; message: string }

function DataPage() {
  const env = getEnvironment('data')
  const { sample } = Route.useSearch()
  const [dataset, setDataset] = useState<LoadedDataset | null>(() =>
    sample ? sampleDataset() : null,
  )
  const [load, setLoad] = useState<LoadState>({ status: 'idle' })

  const accept = useCallback(
    (name: string, text: string, sizeBytes: number, isSample: boolean) => {
      const table = parseCsv(text)
      if (table.headers.length === 0 || table.rows.length === 0) {
        setLoad({
          status: 'error',
          message: `“${name}” has no data rows. The first row must contain column headers.`,
        })
        return
      }
      setDataset({ name, sizeBytes, sample: isSample, table })
      setLoad({ status: 'idle' })
      logDataset(name, table, isSample)
    },
    [],
  )

  const loadSample = useCallback(() => {
    accept(
      SAMPLE_DATASET_NAME,
      SAMPLE_DATASET_CSV,
      SAMPLE_DATASET_CSV.length,
      true,
    )
  }, [accept])

  // Opened via ?sample=true: the dataset is set in the initial state; record it once.
  useEffect(() => {
    if (sample)
      logDataset(SAMPLE_DATASET_NAME, parseCsv(SAMPLE_DATASET_CSV), true)
  }, [sample])

  const onFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (['xlsx', 'xls', 'pdf', 'docx', 'json'].includes(ext)) {
      setLoad({
        status: 'error',
        message: `.${ext} files are not supported in this release. Export the sheet as CSV and open it here — Excel, PDF and DOCX extraction is on the roadmap.`,
      })
      return
    }
    if (!['csv', 'txt', 'tsv'].includes(ext)) {
      setLoad({
        status: 'error',
        message: 'Choose a .csv, .tsv or .txt file with a header row.',
      })
      return
    }
    if (file.size > MAX_BYTES) {
      setLoad({
        status: 'error',
        message:
          'This file is larger than 10 MB. Split it or filter it before analysing in the browser.',
      })
      return
    }
    setLoad({ status: 'loading', name: file.name })
    try {
      const text = await file.text()
      accept(file.name, text, file.size, false)
    } catch {
      setLoad({
        status: 'error',
        message:
          'The file could not be read. Check that it is a plain-text CSV.',
      })
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`${env.code} · ${env.purpose}`}
        title="MINEIQ Data Intelligence"
        description="Open a CSV of production, grade, equipment, cost or safety records. MINEIQ profiles every column, flags data-quality problems, and explains trends and outliers — with each finding traceable to a computed value."
        actions={<StatusPill status={env.status} />}
      />

      {dataset ? (
        <DatasetView dataset={dataset} onClose={() => setDataset(null)} />
      ) : (
        <Dropzone
          load={load}
          onFile={onFile}
          onSample={loadSample}
          onDismiss={() => setLoad({ status: 'idle' })}
        />
      )}

      <EnvironmentAssistant
        environmentId="data"
        environmentName="MINEIQ Data Intelligence"
        routeTo="/app/data"
        specialist="Mining Data Analytics and Operational Reconciliation"
        title="Operational Data Interpretation and KPI Synthesis"
        description="Translate column profiles, trend shifts, missing-data flags and outlier spikes into structured reconciliation checks and operational investigation plans."
        placeholder="Describe a trend, outlier pattern or reconciliation gap from your dataset to receive a structured diagnostic and KPI review..."
        starterPrompts={DATA_STARTERS}
        contextNote={
          dataset
            ? `${dataset.name} (${dataset.table.rows.length.toLocaleString()} rows, ${dataset.table.headers.length} columns: ${dataset.table.headers.slice(0, 6).join(', ')})`
            : undefined
        }
      />
    </div>
  )
}

function Dropzone({
  load,
  onFile,
  onSample,
  onDismiss,
}: {
  load: LoadState
  onFile: (f: File) => void
  onSample: () => void
  onDismiss: () => void
}) {
  const [drag, setDrag] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  if (load.status === 'loading') {
    return (
      <div
        className="space-y-4"
        aria-busy="true"
        aria-label={`Reading ${load.name}`}
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-lg bg-muted motion-reduce:animate-none"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
      </div>
    )
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
      <div className="space-y-3">
        {load.status === 'error' ? (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
          >
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <p className="flex-1 text-foreground/85">{load.message}</p>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss error"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : null}
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            const f = e.dataTransfer.files[0]
            if (f) onFile(f)
          }}
          className={cn(
            'flex flex-col items-center justify-center rounded-xl border-2 border-dashed bg-card px-6 py-16 text-center transition-colors',
            drag ? 'border-gold bg-gold-soft/50' : 'border-border',
          )}
        >
          <span className="flex size-12 items-center justify-center rounded-lg bg-graphite text-gold">
            <FileUp className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-4 font-display text-xl">Drop a CSV file here</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Comma, semicolon or tab separated · header row required · up to 10
            MB
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button onClick={() => inputRef.current?.click()}>
              <FileSpreadsheet /> Choose file
            </Button>
            <Button variant="outline" onClick={onSample}>
              Use sample production log
            </Button>
          </div>
          <Label htmlFor="csv-file" className="sr-only">
            Choose a CSV file
          </Label>
          <input
            ref={inputRef}
            id="csv-file"
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onFile(f)
              e.target.value = ''
            }}
          />
          <p className="mt-6 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5" aria-hidden="true" /> Analysed in your
            browser. The file is not uploaded.
          </p>
        </div>
      </div>
      <aside className="rounded-xl border border-border bg-card p-6">
        <p className="eyebrow text-gold-strong">Works well with</p>
        <ul className="mt-3 grid grid-cols-1 gap-1.5 text-sm text-muted-foreground sm:grid-cols-2 lg:grid-cols-1">
          {[
            'Daily production and shift reports',
            'Mill feed, grade and recovery',
            'Equipment availability and utilisation',
            'Drilling, blasting and development metres',
            'Fuel, water and power consumption',
            'Ventilation and environmental monitoring',
          ].map((t) => (
            <li key={t} className="flex gap-2">
              <span
                aria-hidden="true"
                className="mt-2 size-1 shrink-0 rounded-full bg-gold"
              />
              {t}
            </li>
          ))}
        </ul>
        <div className="mt-6 border-t border-border pt-5 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">How analysis works</p>
          <p className="mt-1.5 leading-relaxed">
            Columns are typed automatically. Statistics, trends (least squares)
            and outliers (1.5 × IQR) are computed deterministically; each
            sentence in the findings quotes the number it came from.
          </p>
        </div>
      </aside>
    </div>
  )
}

const LEVEL_META: Record<
  Finding['level'],
  { label: string; icon: typeof AlertTriangle; tone: string }
> = {
  quality: { label: 'Data quality', icon: ScanSearch, tone: 'text-chart-3' },
  trend: { label: 'Trend', icon: TrendingUp, tone: 'text-gold-strong' },
  anomaly: { label: 'Anomaly', icon: AlertTriangle, tone: 'text-destructive' },
  variability: {
    label: 'Variability',
    icon: Waves,
    tone: 'text-muted-foreground',
  },
}

/** ISO dates lose the year on the axis; other formats are shown as written. */
const shortDate = (v: string) =>
  /^\d{4}-\d{1,2}-\d{1,2}/.test(v) ? v.slice(5, 10) : v

const nf = (v: number | undefined, d = 2) =>
  v === undefined || !Number.isFinite(v)
    ? '—'
    : v.toLocaleString('en-GB', { maximumFractionDigits: d })

function DatasetView({
  dataset,
  onClose,
}: {
  dataset: LoadedDataset
  onClose: () => void
}) {
  const { table } = dataset
  const profiles = useMemo(() => profileTable(table), [table])
  const findings = useMemo(
    () => deriveFindings(table, profiles),
    [table, profiles],
  )
  const numericCols = profiles.filter((p) => p.stats)
  const dateCol = profiles.find((p) => p.type === 'date')
  const [chartCol, setChartCol] = useState(numericCols[0]?.index ?? -1)
  const chartProfile = profiles.find((p) => p.index === chartCol)
  const totalMissing = profiles.reduce((a, p) => a + p.missing, 0)
  const cells = table.rows.length * table.headers.length

  const points = useMemo(
    () =>
      table.rows.map((r, i) => ({
        i,
        value: chartCol >= 0 ? toNumber(r[chartCol] ?? '') : null,
        label: dateCol
          ? shortDate(r[dateCol.index] ?? '') || String(i + 1)
          : String(i + 1),
      })),
    [table, chartCol, dateCol],
  )

  const exportProfile = () => {
    const rows: (string | number)[][] = [
      ['MINEIQ dataset profile'],
      ['Source file', dataset.name],
      ['Generated', new Date().toISOString()],
      ['Rows', table.rows.length],
      [],
      [
        'Column',
        'Type',
        'Count',
        'Missing',
        'Non-numeric',
        'Min',
        'Mean',
        'Median',
        'Max',
        'Std dev',
        'CV %',
        'Outliers',
        'Change first→last fifth %',
      ],
      ...profiles.map((p) => [
        p.name,
        p.type,
        p.count,
        p.missing,
        p.invalid,
        p.stats ? +p.stats.min.toFixed(4) : '',
        p.stats ? +p.stats.mean.toFixed(4) : '',
        p.stats ? +p.stats.median.toFixed(4) : '',
        p.stats ? +p.stats.max.toFixed(4) : '',
        p.stats ? +p.stats.std.toFixed(4) : '',
        p.stats ? +(p.stats.cv * 100).toFixed(2) : '',
        p.stats ? p.stats.outliers.length : '',
        p.stats?.trend.changePct != null
          ? +p.stats.trend.changePct.toFixed(2)
          : '',
      ]),
      [],
      ['Findings'],
      ...findings.map((f) => [LEVEL_META[f.level].label, f.text]),
      [],
      [
        'Notice',
        'Statistics describe the file as supplied. Whether values are measured or estimated must be confirmed against the data source.',
      ],
    ]
    downloadText(
      `mineiq-profile-${dataset.name.replace(/\.[^.]+$/, '')}.csv`,
      toCsv(rows),
    )
    toast.success('Profile exported')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-graphite text-gold">
          <FileSpreadsheet className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-data text-sm font-medium">
              {dataset.name}
            </p>
            {dataset.sample ? (
              <SampleTag label="Illustrative sample data" />
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            {(dataset.sizeBytes / 1024).toFixed(1)} KB · processed locally
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportProfile}>
            <Download /> Export profile
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X /> Close
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { k: 'Records', v: table.rows.length.toLocaleString() },
          { k: 'Columns', v: `${table.headers.length}` },
          { k: 'Numeric columns', v: `${numericCols.length}` },
          { k: 'Missing cells', v: `${nf((totalMissing / cells) * 100, 1)}%` },
        ].map((s) => (
          <div
            key={s.k}
            className="rounded-lg border border-border bg-card p-4"
          >
            <dt className="text-xs text-muted-foreground">{s.k}</dt>
            <dd className="mt-1 font-data text-2xl font-medium tabular">
              {s.v}
            </dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section
          aria-labelledby="chart-h"
          className="rounded-lg border border-border bg-card p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2
              id="chart-h"
              className="font-sans text-base font-semibold tracking-normal"
            >
              Trend
            </h2>
            {numericCols.length > 0 ? (
              <div className="flex items-center gap-2">
                <Label
                  htmlFor="chart-col"
                  className="text-xs text-muted-foreground"
                >
                  Column
                </Label>
                <select
                  id="chart-col"
                  value={chartCol}
                  onChange={(e) => setChartCol(Number(e.target.value))}
                  className="h-8 rounded-md border border-input bg-background px-2 font-data text-xs"
                >
                  {numericCols.map((p) => (
                    <option key={p.index} value={p.index}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
          <div className="mt-4">
            {chartProfile?.stats ? (
              <TrendChart
                points={points}
                stats={chartProfile.stats}
                unitLabel={chartProfile.name}
              />
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">
                No numeric column with at least two values to chart.
              </p>
            )}
          </div>
        </section>

        <section
          aria-labelledby="find-h"
          className="rounded-lg border border-border bg-card p-5"
        >
          <h2
            id="find-h"
            className="font-sans text-base font-semibold tracking-normal"
          >
            What the data indicates
          </h2>
          <ul className="mt-4 space-y-3">
            {findings.map((f, i) => {
              const meta = LEVEL_META[f.level]
              return (
                <li key={i} className="flex gap-3 text-sm">
                  <meta.icon
                    className={cn('mt-0.5 size-4 shrink-0', meta.tone)}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="eyebrow text-muted-foreground">
                      {meta.label}
                    </p>
                    <p className="mt-0.5 leading-relaxed text-foreground/85">
                      {f.text}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="mt-5 rounded-md bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
            A CSV does not say whether a value was measured, estimated or
            back-calculated. Confirm the source of each column before using
            these findings in a decision.
          </p>
        </section>
      </div>

      <section
        aria-labelledby="prof-h"
        className="rounded-lg border border-border bg-card"
      >
        <div className="flex items-center gap-2 border-b border-border p-5">
          <Sigma className="size-4 text-gold-strong" aria-hidden="true" />
          <h2
            id="prof-h"
            className="font-sans text-base font-semibold tracking-normal"
          >
            Column profile
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                {[
                  'Column',
                  'Type',
                  'Missing',
                  'Min',
                  'Mean',
                  'Median',
                  'Max',
                  'Std dev',
                  'CV',
                  'Outliers',
                ].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-data text-[0.8rem] tabular">
              {profiles.map((p) => (
                <tr
                  key={p.index}
                  className="border-b border-border last:border-0"
                >
                  <th scope="row" className="px-4 py-2.5 text-left font-medium">
                    {p.name}
                  </th>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {p.type}
                  </td>
                  <td
                    className={cn(
                      'px-4 py-2.5',
                      p.missing > 0 && 'text-destructive',
                    )}
                  >
                    {p.missing}
                    {p.invalid ? ` (+${p.invalid} invalid)` : ''}
                  </td>
                  <td className="px-4 py-2.5">{nf(p.stats?.min)}</td>
                  <td className="px-4 py-2.5">{nf(p.stats?.mean)}</td>
                  <td className="px-4 py-2.5">{nf(p.stats?.median)}</td>
                  <td className="px-4 py-2.5">{nf(p.stats?.max)}</td>
                  <td className="px-4 py-2.5">{nf(p.stats?.std)}</td>
                  <td className="px-4 py-2.5">
                    {p.stats ? `${nf(p.stats.cv * 100, 1)}%` : '—'}
                  </td>
                  <td
                    className={cn(
                      'px-4 py-2.5',
                      (p.stats?.outliers.length ?? 0) > 0 && 'text-destructive',
                    )}
                  >
                    {p.stats ? p.stats.outliers.length : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        aria-labelledby="prev-h"
        className="rounded-lg border border-border bg-card"
      >
        <div className="flex items-center justify-between border-b border-border p-5">
          <h2
            id="prev-h"
            className="font-sans text-base font-semibold tracking-normal"
          >
            Preview
          </h2>
          <p className="text-xs text-muted-foreground">
            First {Math.min(12, table.rows.length)} of{' '}
            {table.rows.length.toLocaleString()} rows · missing cells
            highlighted
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="px-4 py-2 font-medium">
                  #
                </th>
                {table.headers.map((h) => (
                  <th
                    key={h}
                    scope="col"
                    className="px-4 py-2 font-medium whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-data text-[0.78rem] tabular">
              {table.rows.slice(0, 12).map((r, i) => (
                <tr key={i} className="border-b border-border last:border-0">
                  <td className="px-4 py-2 text-muted-foreground">{i + 1}</td>
                  {r.map((c, j) => (
                    <td
                      key={j}
                      className={cn(
                        'px-4 py-2 whitespace-nowrap',
                        isMissing(c) && 'bg-destructive/8 text-destructive',
                      )}
                    >
                      {isMissing(c) ? c || 'empty' : c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
