/**
 * Browser-side CSV parsing and dataset profiling for Data Intelligence.
 *
 * Deterministic statistics only. Narrative findings are generated from the
 * computed numbers by fixed rules, so every sentence can be traced to a value.
 */

export interface ParsedTable {
  headers: string[]
  rows: string[][]
}

/** RFC 4180-style parser: quoted fields, escaped quotes, CRLF/LF, auto delimiter. */
export function parseCsv(text: string): ParsedTable {
  const clean = text.replace(/^\uFEFF/, '')
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = [',', ';', '\t'].reduce((best, d) =>
    firstLine.split(d).length > firstLine.split(best).length ? d : best,
  )

  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
      continue
    }
    if (ch === '"') inQuotes = true
    else if (ch === delimiter) {
      record.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      record.push(field)
      records.push(record)
      record = []
      field = ''
    } else field += ch
  }
  if (field !== '' || record.length) {
    record.push(field)
    records.push(record)
  }

  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ''))
  if (nonEmpty.length === 0) return { headers: [], rows: [] }
  const headers = nonEmpty[0].map((h, i) => h.trim() || `Column ${i + 1}`)
  const rows = nonEmpty
    .slice(1)
    .map((r) => headers.map((_, i) => (r[i] ?? '').trim()))
  return { headers, rows }
}

const MISSING = new Set([
  '',
  'na',
  'n/a',
  'null',
  'nan',
  '-',
  '--',
  'none',
  '#n/a',
])

export function isMissing(v: string) {
  return MISSING.has(v.trim().toLowerCase())
}

export function toNumber(v: string): number | null {
  if (isMissing(v)) return null
  const n = Number(v.replace(/[\s,](?=\d{3}(\D|$))/g, '').replace(/%$/, ''))
  return Number.isFinite(n) ? n : null
}

export type ColumnType = 'numeric' | 'date' | 'text'

export interface ColumnProfile {
  name: string
  index: number
  type: ColumnType
  count: number
  missing: number
  invalid: number
  unique: number
  stats?: NumericStats
}

export interface NumericStats {
  mean: number
  median: number
  min: number
  max: number
  std: number
  cv: number
  q1: number
  q3: number
  outliers: { row: number; value: number }[]
  trend: { slope: number; r2: number; changePct: number | null }
}

const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function numericStats(values: { row: number; value: number }[]): NumericStats {
  const xs = values.map((v) => v.value)
  const n = xs.length
  const sorted = [...xs].sort((a, b) => a - b)
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const variance =
    n > 1 ? xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0
  const std = Math.sqrt(variance)
  const q1 = quantile(sorted, 0.25)
  const q3 = quantile(sorted, 0.75)
  const iqr = q3 - q1
  const lo = q1 - 1.5 * iqr
  const hi = q3 + 1.5 * iqr
  const outliers =
    iqr > 0 ? values.filter((v) => v.value < lo || v.value > hi) : []

  // Least-squares trend against observation order.
  const idx = xs.map((_, i) => i)
  const mx = (n - 1) / 2
  const sxy = idx.reduce((a, i) => a + (i - mx) * (xs[i] - mean), 0)
  const sxx = idx.reduce((a, i) => a + (i - mx) ** 2, 0)
  const slope = sxx > 0 ? sxy / sxx : 0
  const ssTot = xs.reduce((a, x) => a + (x - mean) ** 2, 0)
  const ssRes = xs.reduce(
    (a, x, i) => a + (x - (mean + slope * (i - mx))) ** 2,
    0,
  )
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0

  // Compare the mean of the first and last fifth of observations.
  const k = Math.max(1, Math.floor(n / 5))
  const head = xs.slice(0, k).reduce((a, b) => a + b, 0) / k
  const tail = xs.slice(-k).reduce((a, b) => a + b, 0) / k
  const changePct =
    n >= 6 && head !== 0 ? ((tail - head) / Math.abs(head)) * 100 : null

  return {
    mean,
    median: quantile(sorted, 0.5),
    min: sorted[0],
    max: sorted[n - 1],
    std,
    cv: mean !== 0 ? std / Math.abs(mean) : 0,
    q1,
    q3,
    outliers,
    trend: { slope, r2, changePct },
  }
}

const DATE_RE =
  /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})([ T]\d{1,2}:\d{2}.*)?$/

export function profileTable(table: ParsedTable): ColumnProfile[] {
  return table.headers.map((name, index) => {
    const cells = table.rows.map((r) => r[index] ?? '')
    const present = cells.filter((c) => !isMissing(c))
    const missing = cells.length - present.length
    const unique = new Set(present).size
    const numeric = cells
      .map((c, row) => ({ row, value: toNumber(c) }))
      .filter((v): v is { row: number; value: number } => v.value !== null)
    const dateCount = present.filter((c) => DATE_RE.test(c)).length

    let type: ColumnType = 'text'
    if (present.length > 0 && dateCount / present.length >= 0.8) type = 'date'
    else if (present.length > 0 && numeric.length / present.length >= 0.8)
      type = 'numeric'

    const invalid = type === 'numeric' ? present.length - numeric.length : 0
    return {
      name,
      index,
      type,
      count: cells.length,
      missing,
      invalid,
      unique,
      stats:
        type === 'numeric' && numeric.length >= 2
          ? numericStats(numeric)
          : undefined,
    }
  })
}

export type FindingLevel = 'quality' | 'trend' | 'anomaly' | 'variability'

export interface Finding {
  level: FindingLevel
  column?: string
  text: string
}

const f2 = (n: number, d = 1) =>
  n.toLocaleString('en-GB', {
    maximumFractionDigits: d,
    minimumFractionDigits: 0,
  })

export function deriveFindings(
  table: ParsedTable,
  profiles: ColumnProfile[],
): Finding[] {
  const findings: Finding[] = []
  const totalCells = table.rows.length * table.headers.length
  const totalMissing = profiles.reduce((a, p) => a + p.missing, 0)
  findings.push({
    level: 'quality',
    text:
      totalMissing === 0
        ? `All ${totalCells.toLocaleString()} cells contain values — no missing data detected.`
        : `${totalMissing.toLocaleString()} of ${totalCells.toLocaleString()} cells (${f2((totalMissing / totalCells) * 100)}%) are empty or marked as missing.`,
  })

  for (const p of profiles) {
    if (p.missing > 0 && p.missing / p.count >= 0.05) {
      findings.push({
        level: 'quality',
        column: p.name,
        text: `“${p.name}” is missing ${p.missing} of ${p.count} values (${f2((p.missing / p.count) * 100)}%). Averages for this column exclude those rows.`,
      })
    }
    if (p.invalid > 0) {
      findings.push({
        level: 'quality',
        column: p.name,
        text: `“${p.name}” is mostly numeric but has ${p.invalid} non-numeric entr${p.invalid === 1 ? 'y' : 'ies'} — check for typing errors or text notes in the column.`,
      })
    }
    const s = p.stats
    if (!s) continue
    if (
      s.trend.changePct !== null &&
      Math.abs(s.trend.changePct) >= 5 &&
      s.trend.r2 >= 0.15
    ) {
      findings.push({
        level: 'trend',
        column: p.name,
        text: `“${p.name}” ${s.trend.changePct > 0 ? 'rose' : 'fell'} ${f2(Math.abs(s.trend.changePct))}% between the first and last fifth of records (linear trend R² = ${f2(s.trend.r2, 2)}).`,
      })
    }
    if (s.outliers.length > 0) {
      const rows = s.outliers
        .slice(0, 4)
        .map((o) => o.row + 1)
        .join(', ')
      findings.push({
        level: 'anomaly',
        column: p.name,
        text: `“${p.name}” has ${s.outliers.length} value${s.outliers.length === 1 ? '' : 's'} outside the interquartile fence (rows ${rows}${s.outliers.length > 4 ? ', …' : ''}). Confirm whether these are real events or recording errors.`,
      })
    }
    if (s.cv >= 0.3) {
      findings.push({
        level: 'variability',
        column: p.name,
        text: `“${p.name}” varies widely (coefficient of variation ${f2(s.cv * 100, 0)}%), which limits how well an average represents typical performance.`,
      })
    }
  }
  return findings
}

export function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((r) =>
      r
        .map((c) => {
          const s = String(c)
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
        })
        .join(','),
    )
    .join('\n')
}

export function downloadText(
  filename: string,
  content: string,
  type = 'text/csv',
) {
  const blob = new Blob([content], { type: `${type};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
