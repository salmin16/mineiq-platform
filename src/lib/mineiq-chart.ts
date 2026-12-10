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

export type MineiqMessageSegment =
  | { kind: 'markdown'; content: string }
  | { kind: 'chart'; spec: MineiqChartSpec }
  | { kind: 'chart-error'; raw: string }

const ALLOWED_CHART_TYPES = new Set<MineiqChartType>(['line', 'area', 'bar'])
const MAX_RAW_JSON_CHARS = 16_000
const MAX_SERIES = 5
const MAX_POINTS = 24

const FORBIDDEN_OBJECT_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
])

const PREFERRED_LABEL_KEYS = [
  'label',
  'quarter',
  'month',
  'x',
  'name',
  'year',
  'period',
  'date',
  'time',
  'week',
  'day',
  'category',
  'step',
  'stage',
  'site',
  'region',
  'commodity',
  'bench',
] as const

const CHART_FENCE_LANGS = new Set([
  '',
  'mineiq-chart',
  'json',
  'jsonc',
  'chart',
])

function stripControlChars(input: string): string {
  let out = ''
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    out += code < 32 || code === 127 ? ' ' : input[i]
  }
  return out
}

export function sanitizeChartPlainString(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return ''
  return stripControlChars(raw.replace(/<\/?[a-zA-Z][^>]*>/g, ''))
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function isFiniteNumber(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw)
}

function isFiniteNumberArray(raw: unknown): raw is number[] {
  return Array.isArray(raw) && raw.length > 0 && raw.every(isFiniteNumber)
}

function formatLabelValue(raw: unknown, fallbackIndex: number): string {
  const stringVal = isFiniteNumber(raw) ? String(raw) : raw
  return (
    sanitizeChartPlainString(stringVal, 28) || `Point ${fallbackIndex + 1}`
  )
}

function isSafeRecord(raw: unknown): raw is Record<string, unknown> {
  return Boolean(raw && typeof raw === 'object' && !Array.isArray(raw))
}

function isNonEmptyLabelCell(raw: unknown): boolean {
  if (typeof raw === 'string') return raw.trim().length > 0
  return isFiniteNumber(raw)
}

function normalizeTabularDataRows(
  rawData: unknown[],
): { labels: string[]; series: MineiqChartSeries[] } | null {
  const rows = rawData.slice(0, MAX_POINTS)
  if (rows.length === 0) return null

  const records: Array<Record<string, unknown>> = []
  const orderedKeys: string[] = []
  const seenKeys = new Set<string>()

  for (const row of rows) {
    if (!isSafeRecord(row)) return null
    records.push(row)
    for (const key of Object.keys(row)) {
      if (FORBIDDEN_OBJECT_KEYS.has(key) || seenKeys.has(key)) continue
      seenKeys.add(key)
      orderedKeys.push(key)
    }
  }

  if (orderedKeys.length === 0) return null

  const hasAllFiniteNumbers = (key: string): boolean =>
    records.every((rec) => isFiniteNumber(rec[key]))

  const hasAllNonEmptyStrings = (key: string): boolean =>
    records.every(
      (rec) => typeof rec[key] === 'string' && rec[key].trim().length > 0,
    )

  const hasAllLabelCells = (key: string): boolean =>
    records.every((rec) => isNonEmptyLabelCell(rec[key]))

  const numericCandidateKeys = orderedKeys.filter(hasAllFiniteNumbers)

  // Priority 1: match preferred semantic label keys (label, quarter, month, x, name, year, etc.)
  const lowerKeyMap = new Map<string, string>()
  for (const key of orderedKeys) {
    const lower = key.toLowerCase()
    if (!lowerKeyMap.has(lower)) {
      lowerKeyMap.set(lower, key)
    }
  }

  let detectedLabelKey: string | null = null
  for (const preferred of PREFERRED_LABEL_KEYS) {
    const actualKey = lowerKeyMap.get(preferred)
    if (!actualKey) continue
    if (!hasAllLabelCells(actualKey)) continue
    const remainingNumeric = numericCandidateKeys.filter((k) => k !== actualKey)
    if (remainingNumeric.length > 0) {
      detectedLabelKey = actualKey
      break
    }
  }

  // Priority 2: auto-detect any string-valued key present across all rows
  if (!detectedLabelKey) {
    for (const key of orderedKeys) {
      if (hasAllNonEmptyStrings(key)) {
        detectedLabelKey = key
        break
      }
    }
  }

  const seriesKeys = numericCandidateKeys
    .filter((key) => key !== detectedLabelKey)
    .slice(0, MAX_SERIES)

  if (seriesKeys.length === 0) return null

  const labels = records.map((rec, idx) =>
    detectedLabelKey
      ? formatLabelValue(rec[detectedLabelKey], idx)
      : `Point ${idx + 1}`,
  )

  const series: MineiqChartSeries[] = seriesKeys.map((key, idx) => ({
    name: sanitizeChartPlainString(key, 48) || `Series ${idx + 1}`,
    values: records.map((rec) => rec[key] as number),
  }))

  return { labels, series }
}

/**
 * Strictly parses and normalizes a `mineiq-chart` JSON payload.
 * Supports:
 *   1. `{ type, title, unit?, labels: string[], series: [{ name, values: number[], unit? }] }`
 *      (also accepts `series[].data` and `series[].label`, or single-series `{ labels, values }`)
 *   2. `{ type, title, unit?, data: Array<Record<string, string | number>> }`
 *      (auto-detects string/semantic label key such as `label`, `quarter`, `month`, `x`, `name`, `year`
 *       and all strictly finite numeric series keys)
 *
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

  if (!isSafeRecord(parsed)) return null

  const rawType =
    typeof parsed.type === 'string' ? parsed.type.trim().toLowerCase() : ''
  if (!ALLOWED_CHART_TYPES.has(rawType as MineiqChartType)) {
    return null
  }
  const chartType = rawType as MineiqChartType

  const title =
    sanitizeChartPlainString(parsed.title, 110) || 'Engineering trend'
  const subtitle = sanitizeChartPlainString(parsed.subtitle, 140) || undefined
  const xLabel =
    sanitizeChartPlainString(
      parsed.xLabel ??
        parsed.xAxisLabel ??
        (typeof parsed.xAxis === 'string' ? parsed.xAxis : undefined),
      48,
    ) || undefined
  const yLabel =
    sanitizeChartPlainString(
      parsed.yLabel ??
        parsed.yAxisLabel ??
        (typeof parsed.yAxis === 'string' ? parsed.yAxis : undefined),
      48,
    ) || undefined
  const unit =
    sanitizeChartPlainString(parsed.unit ?? parsed.yUnit, 20) || undefined

  let labels: string[]
  const series: MineiqChartSeries[] = []

  const rawLabels = Array.isArray(parsed.labels)
    ? parsed.labels
    : Array.isArray(parsed.categories)
      ? parsed.categories
      : Array.isArray(parsed.xAxis)
        ? parsed.xAxis
        : null

  if (rawLabels && Array.isArray(parsed.series)) {
    labels = rawLabels
      .slice(0, MAX_POINTS)
      .map((item, idx) => formatLabelValue(item, idx))

    for (const rawSeries of parsed.series.slice(0, MAX_SERIES)) {
      if (!isSafeRecord(rawSeries)) continue
      const rawVals = rawSeries.values ?? rawSeries.data
      if (!isFiniteNumberArray(rawVals)) continue
      const name =
        sanitizeChartPlainString(rawSeries.name ?? rawSeries.label, 48) ||
        `Series ${series.length + 1}`
      const seriesUnit =
        sanitizeChartPlainString(rawSeries.unit, 20) || undefined
      series.push({
        name,
        values: rawVals.slice(0, labels.length),
        unit: seriesUnit,
      })
    }
  } else if (rawLabels && isFiniteNumberArray(parsed.values)) {
    labels = rawLabels
      .slice(0, MAX_POINTS)
      .map((item, idx) => formatLabelValue(item, idx))
    series.push({
      name:
        sanitizeChartPlainString(
          parsed.seriesName ?? parsed.yLabel ?? parsed.title,
          48,
        ) || 'Value',
      values: parsed.values.slice(0, labels.length),
    })
  } else if (Array.isArray(parsed.data) && parsed.data.length > 0) {
    const normalized = normalizeTabularDataRows(parsed.data)
    if (!normalized) return null
    labels = normalized.labels
    series.push(...normalized.series)
  } else {
    return null
  }

  const minPoints = chartType === 'bar' ? 1 : 2
  if (labels.length < minPoints || series.length === 0) {
    return null
  }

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

function readBalancedJsonObject(
  text: string,
  startIdx: number,
): { json: string; endIdx: number } | null {
  if (text[startIdx] !== '{') return null

  // In valid JSON objects, the first non-whitespace char after `{` must be `"`
  let look = startIdx + 1
  while (look < text.length && /\s/.test(text[look])) look++
  if (text[look] !== '"') return null

  const maxEnd = Math.min(text.length, startIdx + MAX_RAW_JSON_CHARS)
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = startIdx; i < maxEnd; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }

    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        return { json: text.slice(startIdx, i + 1), endIdx: i + 1 }
      }
    }
  }

  return null
}

function stripOptionalChartTagPrefix(raw: string): string {
  const trimmed = raw.trim()
  const match = /^(?:mineiq-chart|jsonc?|chart)\s+(\{[\s\S]*\})$/i.exec(trimmed)
  return match ? match[1] : trimmed
}

function findMatchingInlineTicks(
  text: string,
  fromIdx: number,
  tickCount: number,
): number {
  let i = fromIdx
  while (i < text.length) {
    if (text[i] === '`') {
      let run = 0
      while (i + run < text.length && text[i + run] === '`') run++
      if (run === tickCount) {
        return i
      }
      i += run
      continue
    }
    i += 1
  }
  return -1
}

function findClosingFence(
  text: string,
  fromIdx: number,
  fenceChar: string,
  fenceLen: number,
): { innerEnd: number; afterClose: number } | null {
  const closeRun = fenceChar.repeat(fenceLen)
  let lineStart = fromIdx

  while (lineStart <= text.length) {
    const nextNl = text.indexOf('\n', lineStart)
    const lineEnd = nextNl === -1 ? text.length : nextNl
    const line = text.slice(lineStart, lineEnd)
    const trimmed = line.trim()

    // Standard closing fence on its own line (``` or ~~~)
    if (
      trimmed.length >= fenceLen &&
      trimmed.startsWith(closeRun) &&
      trimmed.split('').every((c) => c === fenceChar)
    ) {
      return {
        innerEnd: lineStart,
        afterClose: nextNl === -1 ? text.length : nextNl + 1,
      }
    }

    // Glued closing fence immediately after JSON `}` on the same line (e.g. `...}``` `)
    const gluedPattern = new RegExp(
      `^(.*\\})[ \\t]*${fenceChar === '~' ? '~' : '`'}{${fenceLen},}[ \\t]*$`,
    )
    const gluedMatch = gluedPattern.exec(line)
    if (gluedMatch) {
      return {
        innerEnd: lineStart + gluedMatch[1].length,
        afterClose: nextNl === -1 ? text.length : nextNl + 1,
      }
    }

    if (nextNl === -1) break
    lineStart = nextNl + 1
  }

  return null
}

/**
 * Splits assistant message content into ordered `markdown` vs `chart` segments
 * BEFORE passing markdown into `react-markdown`.
 *
 * Matches:
 *  - Fenced code blocks (` ```mineiq-chart `, ` ```json `, or unlabeled ` ``` `,
 *    including single-line fenced blocks) containing a chart JSON object.
 *  - Inline single- or double-backtick chart JSON objects (`{"type":"line",...}`, etc.).
 *  - Standalone bare single-line or multi-line JSON objects representing a valid chart.
 */
export function extractChartSegments(rawText: string): MineiqMessageSegment[] {
  const text = rawText.replace(/\r\n/g, '\n')
  const segments: MineiqMessageSegment[] = []
  let mdBuffer = ''
  let i = 0

  const flushMarkdown = () => {
    const cleaned = mdBuffer.replace(/^\n+|\n+$/g, '')
    if (cleaned.trim().length > 0) {
      segments.push({ kind: 'markdown', content: cleaned })
    }
    mdBuffer = ''
  }

  while (i < text.length) {
    const ch = text[i]

    // 1. Backtick or tilde fence (3+ chars)
    if (ch === '`' || ch === '~') {
      let run = 0
      while (i + run < text.length && text[i + run] === ch) run++

      if (run >= 3) {
        // Require tilde fences (~~~) to start at the beginning of a line (optional leading spaces)
        if (ch === '~') {
          const prevNl = text.lastIndexOf('\n', i - 1)
          const linePrefix = text.slice(prevNl + 1, i)
          if (/[^\t ]/.test(linePrefix)) {
            mdBuffer += text.slice(i, i + run)
            i += run
            continue
          }
        }

        const lineEnd = text.indexOf('\n', i + run)
        const infoEnd = lineEnd === -1 ? text.length : lineEnd
        const restOfOpenLine = text.slice(i + run, infoEnd)

        // Check for single-line fenced block: ```mineiq-chart {"type":...}``` or ```{"type":...}```
        const closeToken = ch.repeat(run)
        const sameLineCloseOffset = restOfOpenLine.lastIndexOf(closeToken)
        if (sameLineCloseOffset !== -1) {
          const between = restOfOpenLine.slice(0, sameLineCloseOffset)
          const afterSameLineClose = i + run + sameLineCloseOffset + run
          const langMatch = /^\s*([a-zA-Z0-9_-]*)\s*([\s\S]*)$/.exec(between)
          const rawLang = (langMatch?.[1] ?? '').toLowerCase()
          const rawBody = (langMatch?.[2] ?? '').trim()
          const isExplicit = rawLang === 'mineiq-chart'
          const candidateBody =
            rawLang && CHART_FENCE_LANGS.has(rawLang)
              ? rawBody
              : !rawLang
                ? between.trim()
                : ''

          if (isExplicit || (CHART_FENCE_LANGS.has(rawLang) && candidateBody.startsWith('{'))) {
            const spec = parseMineiqChartSpec(candidateBody)
            if (spec) {
              flushMarkdown()
              segments.push({ kind: 'chart', spec })
              i = afterSameLineClose
              continue
            }
            if (isExplicit) {
              flushMarkdown()
              segments.push({ kind: 'chart-error', raw: candidateBody })
              i = afterSameLineClose
              continue
            }
          }

          mdBuffer += text.slice(i, afterSameLineClose)
          i = afterSameLineClose
          continue
        }

        // Multi-line fenced block
        const infoMatch = /^\s*([a-zA-Z0-9_-]*)(.*)$/.exec(restOfOpenLine)
        const rawLang = (infoMatch?.[1] ?? '').toLowerCase()
        const inlineTail = (infoMatch?.[2] ?? '').trim()
        const bodyStart = lineEnd === -1 ? text.length : lineEnd + 1
        const closeInfo = findClosingFence(text, bodyStart, ch, run)
        const innerBody = closeInfo
          ? text.slice(bodyStart, closeInfo.innerEnd)
          : text.slice(bodyStart)
        const combinedInner = inlineTail
          ? `${inlineTail}\n${innerBody}`.trim()
          : innerBody.trim()
        const nextIndex = closeInfo ? closeInfo.afterClose : text.length

        const isExplicit = rawLang === 'mineiq-chart'
        if (isExplicit || CHART_FENCE_LANGS.has(rawLang)) {
          const spec = parseMineiqChartSpec(combinedInner)
          if (spec) {
            flushMarkdown()
            segments.push({ kind: 'chart', spec })
            i = nextIndex
            continue
          }
          if (isExplicit) {
            flushMarkdown()
            segments.push({ kind: 'chart-error', raw: combinedInner })
            i = nextIndex
            continue
          }
        }

        // Preserve closed non-chart fenced blocks verbatim; for unclosed non-chart fences, just emit the opening ticks
        if (closeInfo) {
          mdBuffer += text.slice(i, nextIndex)
          i = nextIndex
        } else {
          mdBuffer += text.slice(i, i + run)
          i += run
        }
        continue
      }

      // 2. Inline code span (1 or 2 backticks)
      if (ch === '`' && (run === 1 || run === 2)) {
        const closeIdx = findMatchingInlineTicks(text, i + run, run)
        if (closeIdx !== -1) {
          const inner = text.slice(i + run, closeIdx).trim()
          const candidate = stripOptionalChartTagPrefix(inner)
          if (candidate.startsWith('{') && candidate.endsWith('}')) {
            const spec = parseMineiqChartSpec(candidate)
            if (spec) {
              flushMarkdown()
              segments.push({ kind: 'chart', spec })
              i = closeIdx + run
              continue
            }
          }
          mdBuffer += text.slice(i, closeIdx + run)
          i = closeIdx + run
          continue
        }
      }
    }

    // 3. Standalone bare JSON object outside code fences and inline code spans
    if (ch === '{') {
      const prev = i === 0 ? '' : text[i - 1]
      const validBoundary =
        i === 0 ||
        prev === '\n' ||
        prev === '\r' ||
        prev === ' ' ||
        prev === '\t' ||
        prev === ':' ||
        prev === '>'
      if (validBoundary) {
        const candidate = readBalancedJsonObject(text, i)
        if (candidate) {
          const spec = parseMineiqChartSpec(candidate.json)
          if (spec) {
            flushMarkdown()
            segments.push({ kind: 'chart', spec })
            i = candidate.endIdx
            continue
          }
        }
      }
    }

    mdBuffer += ch
    i += 1
  }

  flushMarkdown()
  return segments
}

/**
 * Replaces any embedded chart blocks (fenced, inline-backtick or standalone JSON)
 * with concise readable titles for voice playback and share plain-text excerpts.
 */
export function replaceChartsWithPlainTextSummary(
  rawText: string,
  options?: { errorFallback?: string },
): string {
  const segments = extractChartSegments(rawText)
  const parts: string[] = []

  for (const segment of segments) {
    if (segment.kind === 'markdown') {
      parts.push(segment.content)
    } else if (segment.kind === 'chart') {
      parts.push(`Chart: ${segment.spec.title}.`)
    } else if (options?.errorFallback) {
      parts.push(options.errorFallback)
    }
  }

  return parts.join('\n\n')
}
