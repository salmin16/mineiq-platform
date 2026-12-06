import { useMemo, useState } from 'react'

import type { NumericStats } from '@/lib/dataset'

interface Point {
  i: number
  value: number | null
  label: string
}

/**
 * Single-series line chart with least-squares trend and IQR outlier markers.
 * Gaps (missing values) break the line rather than being interpolated.
 */
export function TrendChart({
  points,
  stats,
  unitLabel,
}: {
  points: Point[]
  stats: NumericStats
  unitLabel: string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 760
  const H = 280
  const pad = { l: 56, r: 16, t: 16, b: 34 }
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const n = points.length

  const { lo, hi, ticks } = useMemo(() => {
    const span = stats.max - stats.min || Math.abs(stats.max) || 1
    const rawStep = span / 4
    const mag = 10 ** Math.floor(Math.log10(rawStep))
    const step =
      [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rawStep) ??
      rawStep
    const lo = Math.floor((stats.min - span * 0.05) / step) * step
    const hi = Math.ceil((stats.max + span * 0.05) / step) * step
    const ticks: number[] = []
    for (let v = lo; v <= hi + step / 2; v += step)
      ticks.push(Number(v.toFixed(10)))
    return { lo, hi, ticks }
  }, [stats])

  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw)
  const y = (v: number) => pad.t + ih - ((v - lo) / (hi - lo || 1)) * ih

  // Build path segments, breaking at missing values.
  const segments: string[] = []
  let cur = ''
  points.forEach((p) => {
    if (p.value === null) {
      if (cur) segments.push(cur)
      cur = ''
      return
    }
    cur += `${cur ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.value).toFixed(1)}`
  })
  if (cur) segments.push(cur)

  // Trend uses index among non-missing observations, mapped back to row positions.
  const present = points.filter((p) => p.value !== null)
  const mx = (present.length - 1) / 2
  const trendStart = stats.mean + stats.trend.slope * (0 - mx)
  const trendEnd = stats.mean + stats.trend.slope * (present.length - 1 - mx)
  const outlierRows = new Set(stats.outliers.map((o) => o.row))
  const labelEvery = Math.max(1, Math.ceil(n / 6))
  const fmt = (v: number) =>
    v.toLocaleString('en-GB', {
      maximumFractionDigits: Math.abs(hi - lo) < 10 ? 2 : 0,
    })
  const hp = hover !== null ? points[hover] : null

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Line chart of ${unitLabel} across ${n} records, ranging ${fmt(stats.min)} to ${fmt(stats.max)}, with a linear trend and ${stats.outliers.length} outliers marked.`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const px = ((e.clientX - rect.left) / rect.width) * W
          const i = Math.round(((px - pad.l) / iw) * (n - 1))
          setHover(i >= 0 && i < n ? i : null)
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(t)}
              y2={y(t)}
              stroke="var(--border)"
              strokeWidth="1"
            />
            <text
              x={pad.l - 8}
              y={y(t)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-muted-foreground font-data text-[10px]"
            >
              {fmt(t)}
            </text>
          </g>
        ))}
        {points.map((p) =>
          p.i % labelEvery === 0 ? (
            <text
              key={p.i}
              x={x(p.i)}
              y={H - 10}
              textAnchor="middle"
              className="fill-muted-foreground font-data text-[10px]"
            >
              {p.label}
            </text>
          ) : null,
        )}
        {present.length >= 2 ? (
          <line
            x1={x(present[0].i)}
            y1={y(trendStart)}
            x2={x(present[present.length - 1].i)}
            y2={y(trendEnd)}
            stroke="var(--graphite-3)"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />
        ) : null}
        {segments.map((d) => (
          <path
            key={d}
            d={d}
            fill="none"
            stroke="var(--gold-strong)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {points.map((p) =>
          p.value !== null && outlierRows.has(p.i) ? (
            <circle
              key={`o${p.i}`}
              cx={x(p.i)}
              cy={y(p.value)}
              r="5"
              fill="var(--card)"
              stroke="var(--destructive)"
              strokeWidth="2"
            />
          ) : null,
        )}
        {hp ? (
          <g>
            <line
              x1={x(hp.i)}
              x2={x(hp.i)}
              y1={pad.t}
              y2={pad.t + ih}
              stroke="var(--muted-foreground)"
              strokeOpacity="0.4"
            />
            {hp.value !== null ? (
              <circle
                cx={x(hp.i)}
                cy={y(hp.value)}
                r="4"
                fill="var(--gold-strong)"
                stroke="var(--card)"
                strokeWidth="2"
              />
            ) : null}
          </g>
        ) : null}
      </svg>
      {hp ? (
        <div
          className="pointer-events-none absolute top-2 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: `${(x(hp.i) / W) * 100}%`,
            transform: `translateX(${hp.i > n / 2 ? '-105%' : '5%'})`,
          }}
        >
          <p className="font-data text-muted-foreground">{hp.label}</p>
          <p className="font-data font-medium text-foreground tabular">
            {hp.value === null ? 'Missing' : fmt(hp.value)}
          </p>
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-4 text-[0.72rem] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-gold-strong" aria-hidden="true" />
          {unitLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="w-4 border-t-[1.5px] border-dashed border-graphite-3"
            aria-hidden="true"
          />
          Linear trend
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-full border-2 border-destructive"
            aria-hidden="true"
          />
          Outside IQR fence
        </span>
        <span>Gaps = missing values</span>
      </div>
    </div>
  )
}
