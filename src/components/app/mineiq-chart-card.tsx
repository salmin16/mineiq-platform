import { BarChart3 } from 'lucide-react'
import { useId, useState } from 'react'

import { cn } from '@/lib/utils'

export type MineiqChartType = 'line' | 'area' | 'bar'

export interface MineiqChartSeries {
  name: string
  values: number[]
  unit?: string
}

export interface MineiqChartSpec {
  type: MineiqChartType
  title: string
  subtitle?: string
  xLabel?: string
  yLabel?: string
  unit?: string
  labels: string[]
  series: MineiqChartSeries[]
}

const ALLOWED_CHART_TYPES = new Set<MineiqChartType>(['line', 'area', 'bar'])
const MAX_RAW_JSON_CHARS = 16_000
const MAX_SERIES = 5
const MAX_POINTS = 24

// Sober executive palette matching MINEIQ graphite & mineral gold aesthetic
const SERIES_COLORS = [
  '#b88924', // mineral gold
  '#2c6e6f', // deep slate teal
  '#b85d3b', // iron oxide sienna
  '#3f5f8f', // cobalt slate
  '#4f7942', // malachite moss
] as const

function stripControlChars(input: string): string {
  let out = ''
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    out += code < 32 || code === 127 ? ' ' : input[i]
  }
  return out
}

function sanitizePlainString(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return ''
  return stripControlChars(raw.replace(/<\/?[a-zA-Z][^>]*>/g, ''))
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function isFiniteNumberArray(raw: unknown): raw is number[] {
  return (
    Array.isArray(raw) &&
    raw.length > 0 &&
    raw.every((v) => typeof v === 'number' && Number.isFinite(v))
  )
}

/**
 * Strictly parses and validates a `mineiq-chart` JSON payload.
 * Returns null if the JSON is malformed, uses an unapproved chart type,
 * contains non-finite values, or lacks valid series data.
 */
export function parseMineiqChartSpec(rawJson: string): MineiqChartSpec | null {
  const trimmed = rawJson.trim()
  if (!trimmed || trimmed.length > MAX_RAW_JSON_CHARS) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }

  const obj = parsed as Record<string, unknown>
  const rawType =
    typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : ''
  if (!ALLOWED_CHART_TYPES.has(rawType as MineiqChartType)) {
    return null
  }
  const chartType = rawType as MineiqChartType

  const title = sanitizePlainString(obj.title, 110) || 'Engineering trend'
  const subtitle = sanitizePlainString(obj.subtitle, 140) || undefined
  const xLabel =
    sanitizePlainString(obj.xLabel ?? obj.xAxisLabel ?? obj.xAxis, 48) ||
    undefined
  const yLabel =
    sanitizePlainString(obj.yLabel ?? obj.yAxisLabel ?? obj.yAxis, 48) ||
    undefined
  const unit = sanitizePlainString(obj.unit, 20) || undefined

  let labels: string[]
  const series: MineiqChartSeries[] = []

  // Canonical format: { labels: [...], series: [{ name, values | data, unit? }] }
  if (Array.isArray(obj.labels) && Array.isArray(obj.series)) {
    labels = obj.labels
      .slice(0, MAX_POINTS)
      .map((item, idx) =>
        sanitizePlainString(
          typeof item === 'number' && Number.isFinite(item)
            ? String(item)
            : item,
          28,
        ) || `Point ${idx + 1}`,
      )

    for (const rawSeries of obj.series.slice(0, MAX_SERIES)) {
      if (!rawSeries || typeof rawSeries !== 'object') continue
      const item = rawSeries as Record<string, unknown>
      const rawVals = item.values ?? item.data
      if (!isFiniteNumberArray(rawVals)) continue
      const name =
        sanitizePlainString(item.name ?? item.label, 48) ||
        `Series ${series.length + 1}`
      const seriesUnit = sanitizePlainString(item.unit, 20) || undefined
      series.push({
        name,
        values: rawVals.slice(0, labels.length),
        unit: seriesUnit,
      })
    }
  } else if (Array.isArray(obj.data) && obj.data.length > 0) {
    // Secondary structured tabular format: { data: [{ label: "...", SeriesA: 12, SeriesB: 15 }] }
    const rows = obj.data.slice(0, MAX_POINTS)
    const labelKeys = new Set(['label', 'x', 'name', 'category', 'step', 'time'])
    const seriesKeys = new Set<string>()
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return null
      const rec = row as Record<string, unknown>
      for (const [k, v] of Object.entries(rec)) {
        if (labelKeys.has(k)) continue
        if (typeof v === 'number' && Number.isFinite(v)) {
          seriesKeys.add(k)
        }
      }
    }

    const keys = [...seriesKeys].slice(0, MAX_SERIES)
    if (keys.length === 0) return null

    labels = rows.map((row, idx) => {
      const rec = row as Record<string, unknown>
      const rawLbl =
        rec.label ?? rec.x ?? rec.name ?? rec.category ?? rec.step ?? rec.time
      return (
        sanitizePlainString(
          typeof rawLbl === 'number' && Number.isFinite(rawLbl)
            ? String(rawLbl)
            : rawLbl,
          28,
        ) || `Point ${idx + 1}`
      )
    })

    for (const key of keys) {
      const values: number[] = []
      let allValid = true
      for (const row of rows) {
        const val = (row as Record<string, unknown>)[key]
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          allValid = false
          break
        }
        values.push(val)
      }
      if (allValid) {
        series.push({
          name: sanitizePlainString(key, 48) || `Series ${series.length + 1}`,
          values,
        })
      }
    }
  } else {
    return null
  }

  const minPoints = chartType === 'bar' ? 1 : 2
  if (labels.length < minPoints || series.length === 0) {
    return null
  }

  // Align every series cleanly to the shortest valid length
  const pointCount = Math.min(
    labels.length,
    ...series.map((s) => s.values.length),
  )
  if (pointCount < minPoints) return null

  return {
    type: chartType,
    title,
    subtitle,
    xLabel,
    yLabel,
    unit,
    labels: labels.slice(0, pointCount),
    series: series.map((s) => ({
      name: s.name,
      values: s.values.slice(0, pointCount),
      unit: s.unit,
    })),
  }
}

function formatMetricNumber(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}k`
  if (Number.isInteger(value)) return value.toLocaleString('en-US')
  if (abs >= 100) return value.toFixed(1)
  if (abs >= 1) return Number(value.toFixed(2)).toString()
  return Number(value.toFixed(3)).toString()
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`
  }

  // Smooth monotone-clamped cubic Bezier path so curves never overshoot data bounds
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const rawCp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const rawCp2y = p2.y - (p3.y - p1.y) / 6

    const minY = Math.min(p1.y, p2.y)
    const maxY = Math.max(p1.y, p2.y)
    const cp1y = Math.min(maxY, Math.max(minY, rawCp1y))
    const cp2y = Math.min(maxY, Math.max(minY, rawCp2y))

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

function computeNiceAxisBounds(
  values: number[],
  startAtZero: boolean,
): { min: number; max: number; ticks: number[] } {
  let minVal = Math.min(...values)
  let maxVal = Math.max(...values)

  if (startAtZero && minVal > 0) {
    minVal = 0
  }
  if (minVal === maxVal) {
    const pad = Math.abs(minVal) > 0 ? Math.abs(minVal) * 0.2 : 1
    minVal = startAtZero && minVal >= 0 ? 0 : minVal - pad
    maxVal = maxVal + pad
  } else {
    const span = maxVal - minVal
    maxVal += span * 0.1
    if (!startAtZero || minVal < 0) {
      minVal -= span * 0.08
    }
  }

  const tickCount = 4
  const step = (maxVal - minVal) / tickCount
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => minVal + step * i)
  return { min: minVal, max: maxVal, ticks }
}

export function MineiqChartCard({ spec }: { spec: MineiqChartSpec }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  const pointCount = spec.labels.length
  const allValues = spec.series.flatMap((s) => s.values)
  const startAtZero = spec.type === 'bar' || spec.type === 'area'
  const { min, max, ticks } = computeNiceAxisBounds(allValues, startAtZero)
  const valueSpan = max - min || 1

  const svgWidth = 640
  const svgHeight = 276
  const padTop = 18
  const padRight = 22
  const padBottom = spec.xLabel ? 52 : 34
  const padLeft = spec.yLabel ? 68 : 54
  const plotWidth = svgWidth - padLeft - padRight
  const plotHeight = svgHeight - padTop - padBottom

  const toY = (v: number) =>
    padTop + plotHeight - ((v - min) / valueSpan) * plotHeight

  const baselineY = toY(Math.max(min, Math.min(max, 0)))

  const xStep =
    spec.type === 'bar'
      ? plotWidth / pointCount
      : pointCount > 1
        ? plotWidth / (pointCount - 1)
        : plotWidth / 2

  const getBucketCenterX = (idx: number) =>
    spec.type === 'bar'
      ? padLeft + xStep * (idx + 0.5)
      : pointCount > 1
        ? padLeft + xStep * idx
        : padLeft + plotWidth / 2

  // Thin X-axis tick labels gracefully so labels never collide on mobile or desktop
  const maxVisibleTicks = 6
  const labelStride = Math.max(1, Math.ceil(pointCount / maxVisibleTicks))

  const inspectedIdx =
    activeIndex !== null && activeIndex >= 0 && activeIndex < pointCount
      ? activeIndex
      : null

  return (
    <figure
      aria-label={`Chart: ${spec.title}`}
      className="my-1 min-w-0 max-w-full overflow-hidden rounded-2xl border border-border/80 bg-background/85 p-3.5 shadow-xs sm:p-5"
    >
      {/* Header: title, subtitle and series legend with colored dot indicators */}
      <div className="space-y-2.5">
        <div className="min-w-0">
          <figcaption className="text-sm font-semibold leading-snug text-foreground sm:text-[0.95rem]">
            {spec.title}
          </figcaption>
          {spec.subtitle ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {spec.subtitle}
            </p>
          ) : null}
        </div>

        {/* Series callouts / legend with live inspected values */}
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Chart legend"
        >
          {spec.series.map((s, sIdx) => {
            const color = SERIES_COLORS[sIdx % SERIES_COLORS.length]
            const displayVal =
              inspectedIdx !== null
                ? s.values[inspectedIdx]
                : s.values[s.values.length - 1]
            const seriesUnit = s.unit ?? spec.unit
            return (
              <span
                key={`${s.name}-${sIdx}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/75 bg-card px-2.5 py-1 text-xs"
              >
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate font-medium text-foreground/90">
                  {s.name}
                </span>
                <span className="font-data text-[0.72rem] font-semibold text-foreground tabular">
                  {formatMetricNumber(displayVal)}
                  {seriesUnit ? ` ${seriesUnit}` : ''}
                </span>
              </span>
            )
          })}
        </div>
      </div>

      {/* Live hover / tap inspection readout bar */}
      <div
        role="status"
        aria-live="polite"
        className="mt-2.5 flex min-h-[28px] flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/35 px-2.5 py-1 text-[0.72rem] text-muted-foreground"
      >
        {inspectedIdx !== null ? (
          <>
            <span className="font-medium text-foreground">
              {spec.xLabel ? `${spec.xLabel}: ` : ''}
              {spec.labels[inspectedIdx]}
            </span>
            <span className="font-data text-foreground/90 tabular">
              {spec.series
                .map((s) => {
                  const u = s.unit ?? spec.unit
                  return `${s.name}: ${formatMetricNumber(s.values[inspectedIdx])}${u ? ` ${u}` : ''}`
                })
                .join(' · ')}
            </span>
          </>
        ) : (
          <span>Hover or tap any point on the chart to inspect exact values.</span>
        )}
      </div>

      {/* Responsive SVG Plot */}
      <div className="mt-3 w-full max-w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          role="img"
          aria-label={spec.title}
          className="block h-auto w-full select-none"
          onMouseLeave={() => setActiveIndex(null)}
        >
          <defs>
            {spec.series.map((s, sIdx) => {
              const color = SERIES_COLORS[sIdx % SERIES_COLORS.length]
              return (
                <linearGradient
                  key={s.name}
                  id={`mineiq-area-${uid}-${sIdx}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={color} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={color} stopOpacity="0.02" />
                </linearGradient>
              )
            })}
          </defs>

          {/* Horizontal gridlines and Y-axis ticks */}
          {ticks.map((tickVal, idx) => {
            const y = toY(tickVal)
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={idx === 0 ? 0.22 : 0.1}
                  strokeDasharray={idx === 0 ? undefined : '3 4'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-muted-foreground font-data text-[10px]"
                >
                  {formatMetricNumber(tickVal)}
                </text>
              </g>
            )
          })}

          {/* Y-axis unit / title */}
          {spec.yLabel ? (
            <text
              x={14}
              y={padTop + plotHeight / 2}
              textAnchor="middle"
              transform={`rotate(-90 14 ${padTop + plotHeight / 2})`}
              className="fill-muted-foreground text-[10.5px] font-medium"
            >
              {spec.yLabel}
            </text>
          ) : null}

          {/* Active column highlight crosshair */}
          {inspectedIdx !== null ? (
            spec.type === 'bar' ? (
              <rect
                x={padLeft + xStep * inspectedIdx + 2}
                y={padTop}
                width={Math.max(4, xStep - 4)}
                height={plotHeight}
                rx={6}
                fill="currentColor"
                fillOpacity={0.05}
              />
            ) : (
              <line
                x1={getBucketCenterX(inspectedIdx)}
                y1={padTop}
                x2={getBucketCenterX(inspectedIdx)}
                y2={padTop + plotHeight}
                stroke="currentColor"
                strokeOpacity={0.22}
                strokeDasharray="3 3"
              />
            )
          ) : null}

          {/* Series geometry: Bar OR Line / Area */}
          {spec.type === 'bar'
            ? spec.labels.map((_lbl, pIdx) => {
                const groupPadding = Math.min(12, xStep * 0.16)
                const groupWidth = Math.max(8, xStep - groupPadding * 2)
                const barGap = spec.series.length > 1 ? 3 : 0
                const barWidth = Math.max(
                  4,
                  (groupWidth - barGap * (spec.series.length - 1)) /
                    spec.series.length,
                )
                const groupStartX = padLeft + xStep * pIdx + groupPadding

                return (
                  <g key={pIdx}>
                    {spec.series.map((s, sIdx) => {
                      const val = s.values[pIdx]
                      const color = SERIES_COLORS[sIdx % SERIES_COLORS.length]
                      const valY = toY(val)
                      const rectY = Math.min(valY, baselineY)
                      const rectH = Math.max(2, Math.abs(baselineY - valY))
                      const rectX = groupStartX + sIdx * (barWidth + barGap)
                      const isHighlighted = inspectedIdx === pIdx

                      return (
                        <rect
                          key={`${s.name}-${pIdx}`}
                          x={rectX}
                          y={rectY}
                          width={barWidth}
                          height={rectH}
                          rx={Math.min(4, barWidth / 2)}
                          fill={color}
                          fillOpacity={
                            inspectedIdx === null || isHighlighted ? 0.92 : 0.45
                          }
                        />
                      )
                    })}
                  </g>
                )
              })
            : spec.series.map((s, sIdx) => {
                const color = SERIES_COLORS[sIdx % SERIES_COLORS.length]
                const coords = s.values.map((v, pIdx) => ({
                  x: getBucketCenterX(pIdx),
                  y: toY(v),
                }))
                const linePath = buildSmoothPath(coords)
                const areaPath =
                  spec.type === 'area' && coords.length > 1
                    ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotHeight).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotHeight).toFixed(1)} Z`
                    : ''

                return (
                  <g key={`${s.name}-${sIdx}`}>
                    {areaPath ? (
                      <path
                        d={areaPath}
                        fill={`url(#mineiq-area-${uid}-${sIdx})`}
                      />
                    ) : null}
                    <path
                      d={linePath}
                      fill="none"
                      stroke={color}
                      strokeWidth={2.25}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {coords.map((pt, pIdx) => {
                      const isActive = inspectedIdx === pIdx
                      return (
                        <circle
                          key={pIdx}
                          cx={pt.x}
                          cy={pt.y}
                          r={isActive ? 5 : 3.2}
                          fill={color}
                          stroke="var(--background)"
                          strokeWidth={isActive ? 2 : 1.5}
                        />
                      )
                    })}
                  </g>
                )
              })}

          {/* X-axis tick labels */}
          {spec.labels.map((label, idx) => {
            const showTick =
              idx === 0 || idx === pointCount - 1 || idx % labelStride === 0
            if (!showTick) return null
            const cx = getBucketCenterX(idx)
            const truncated =
              label.length > 14 ? `${label.slice(0, 13)}…` : label
            return (
              <text
                key={`${label}-${idx}`}
                x={cx}
                y={padTop + plotHeight + 17}
                textAnchor="middle"
                className={cn(
                  'font-data text-[10px]',
                  inspectedIdx === idx
                    ? 'fill-foreground font-semibold'
                    : 'fill-muted-foreground',
                )}
              >
                {truncated}
              </text>
            )
          })}

          {/* X-axis label */}
          {spec.xLabel ? (
            <text
              x={padLeft + plotWidth / 2}
              y={svgHeight - 8}
              textAnchor="middle"
              className="fill-muted-foreground text-[10.5px] font-medium"
            >
              {spec.xLabel}
            </text>
          ) : null}

          {/* Interactive transparent hit-targets for mouse hover, mobile tap and keyboard focus */}
          {spec.labels.map((label, idx) => {
            const hitWidth =
              spec.type === 'bar'
                ? xStep
                : pointCount > 1
                  ? plotWidth / pointCount
                  : plotWidth
            const hitX =
              spec.type === 'bar'
                ? padLeft + xStep * idx
                : Math.max(padLeft, getBucketCenterX(idx) - hitWidth / 2)
            const summary = spec.series
              .map((s) => {
                const u = s.unit ?? spec.unit
                return `${s.name} ${formatMetricNumber(s.values[idx])}${u ? ` ${u}` : ''}`
              })
              .join(', ')

            return (
              <rect
                key={`hit-${idx}`}
                x={hitX}
                y={padTop}
                width={Math.max(12, hitWidth)}
                height={plotHeight}
                fill="transparent"
                className="cursor-pointer focus:outline-none"
                role="button"
                tabIndex={0}
                aria-label={`${label}: ${summary}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onFocus={() => setActiveIndex(idx)}
                onClick={() =>
                  setActiveIndex((cur) => (cur === idx ? null : idx))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setActiveIndex((cur) => (cur === idx ? null : idx))
                  }
                }}
              />
            )
          })}
        </svg>
      </div>
    </figure>
  )
}

export function MineiqChartBlock({ raw }: { raw: string }) {
  const spec = parseMineiqChartSpec(raw)
  if (!spec) {
    return (
      <div
        role="note"
        className="flex items-center gap-2.5 rounded-xl border border-border/75 bg-muted/35 px-3.5 py-3 text-xs text-muted-foreground"
      >
        <BarChart3 className="size-4 shrink-0 text-gold-strong" aria-hidden="true" />
        <span>
          This chart could not be displayed cleanly. Ask MINEIQ to regenerate
          the chart or show a summary table.
        </span>
      </div>
    )
  }
  return <MineiqChartCard spec={spec} />
}
