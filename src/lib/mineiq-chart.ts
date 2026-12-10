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
  'mineiq_chart',
  'json',
  'jsonc',
  'json5',
  'chart',
  'chart-json',
  'chart_json',
  'text',
  'plaintext',
])

const EXPLICIT_CHART_FENCE_LANGS = new Set(['mineiq-chart', 'mineiq_chart'])

const CHART_TYPE_ALIASES: Record<string, MineiqChartType> = {
  line: 'line',
  'line-chart': 'line',
  line_chart: 'line',
  area: 'area',
  'area-chart': 'area',
  area_chart: 'area',
  bar: 'bar',
  'bar-chart': 'bar',
  bar_chart: 'bar',
  column: 'bar',
  'column-chart': 'bar',
  column_chart: 'bar',
  'grouped-bar': 'bar',
  grouped_bar: 'bar',
}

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

function stripTrailingCommasOutsideStrings(input: string): string {
  let out = ''
  let inString = false
  let escaped = false

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (inString) {
      out += ch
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
      out += ch
      continue
    }

    if (ch === ',') {
      let look = i + 1
      while (look < input.length && /\s/.test(input[look])) look++
      if (input[look] === '}' || input[look] === ']') {
        continue
      }
    }

    out += ch
  }

  return out
}

function safeParseChartJsonObject(rawJson: string): Record<string, unknown> | null {
  const trimmed = rawJson.trim()
  if (!trimmed || trimmed.length > MAX_RAW_JSON_CHARS) return null

  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(candidate)
      return isSafeRecord(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  const direct = tryParse(trimmed)
  if (direct) return direct

  // Retry cleanly with trailing commas stripped or balanced `{ ... }` extracted
  const firstBrace = trimmed.indexOf('{')
  if (firstBrace === -1) return null
  const balanced = readBalancedJsonObject(trimmed, firstBrace)
  if (!balanced) return null

  return (
    tryParse(balanced.json) ??
    tryParse(stripTrailingCommasOutsideStrings(balanced.json))
  )
}

function inferDefaultChartType(labels: string[]): MineiqChartType {
  const sequentialCount = labels.filter((lbl) =>
    /^(?:(?:19|20)\d{2}|Q[1-4](?:\s*\d{2,4})?|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d+(?:\.\d+)?(?:\s*[a-zA-Z/%]+)?)$/i.test(
      lbl.trim(),
    ),
  ).length
  return sequentialCount >= Math.ceil(labels.length * 0.6) ? 'line' : 'bar'
}

/**
 * Strictly parses and normalizes a `mineiq-chart` JSON payload.
 * Supports:
 *   1. `{ type?, title?, xLabel?, yLabel?, unit?, labels: string[], series: [{ name, values: number[], unit? }] }`
 *      (also accepts `datasets` for `series`, `series[].data` and `series[].label`, or single-series `{ labels, values }`)
 *   2. `{ type?, title?, xLabel?, yLabel?, unit?, data: Array<Record<string, string | number>> }`
 *      (auto-detects string/semantic label key such as `label`, `quarter`, `month`, `x`, `name`, `year`
 *       and all strictly finite numeric series keys)
 *
 * Returns null if the JSON is malformed, explicitly specifies an unapproved chart type,
 * contains non-finite values, or lacks valid series data.
 */
export function parseMineiqChartSpec(rawJson: string): MineiqChartSpec | null {
  const parsed = safeParseChartJsonObject(rawJson)
  if (!parsed) return null

  const rawTypeField = parsed.type ?? parsed.chartType
  let explicitChartType: MineiqChartType | null = null
  if (rawTypeField !== undefined && rawTypeField !== null && rawTypeField !== '') {
    if (typeof rawTypeField !== 'string') return null
    const normalizedType = rawTypeField.trim().toLowerCase()
    const mapped =
      ALLOWED_CHART_TYPES.has(normalizedType as MineiqChartType)
        ? (normalizedType as MineiqChartType)
        : CHART_TYPE_ALIASES[normalizedType]
    if (!mapped) return null
    explicitChartType = mapped
  }

  const rawTitle = sanitizeChartPlainString(parsed.title, 110)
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
  const parentheticalYUnit = yLabel
    ? /\(([^()]{1,20})\)\s*$/.exec(yLabel)?.[1]
    : undefined
  const unit =
    sanitizeChartPlainString(
      parsed.unit ?? parsed.yUnit ?? parentheticalYUnit,
      20,
    ) || undefined

  let labels: string[]
  const series: MineiqChartSeries[] = []

  const rawLabels = Array.isArray(parsed.labels)
    ? parsed.labels
    : Array.isArray(parsed.categories)
      ? parsed.categories
      : Array.isArray(parsed.xAxis)
        ? parsed.xAxis
        : null
  const rawSeriesList = Array.isArray(parsed.series)
    ? parsed.series
    : Array.isArray(parsed.datasets)
      ? parsed.datasets
      : null
  const rawTabularData = Array.isArray(parsed.data)
    ? parsed.data
    : Array.isArray(parsed.points)
      ? parsed.points
      : null

  if (rawLabels && rawSeriesList) {
    labels = rawLabels
      .slice(0, MAX_POINTS)
      .map((item, idx) => formatLabelValue(item, idx))

    for (const rawSeries of rawSeriesList.slice(0, MAX_SERIES)) {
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
  } else if (rawTabularData && rawTabularData.length > 0 && explicitChartType) {
    const normalized = normalizeTabularDataRows(rawTabularData)
    if (!normalized) return null
    labels = normalized.labels
    series.push(...normalized.series)
  } else {
    return null
  }

  const chartType: MineiqChartType =
    explicitChartType ?? inferDefaultChartType(labels)

  const minPoints = chartType === 'bar' ? 1 : 2
  if (labels.length < minPoints || series.length === 0) {
    return null
  }

  const pointCount = Math.min(
    labels.length,
    ...series.map((s) => s.values.length),
  )
  if (pointCount < minPoints) return null

  const fallbackSeriesTitle =
    series.length === 1
      ? series[0].name
      : series
          .slice(0, 3)
          .map((s) => s.name)
          .join(' and ')
  const title = rawTitle || fallbackSeriesTitle || 'Engineering trend'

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
          const isExplicit = EXPLICIT_CHART_FENCE_LANGS.has(rawLang)
          const candidateBody =
            rawLang && CHART_FENCE_LANGS.has(rawLang)
              ? rawBody
              : !rawLang
                ? between.trim()
                : ''

          if (isExplicit || (CHART_FENCE_LANGS.has(rawLang) && candidateBody.includes('{'))) {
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

        const isExplicit = EXPLICIT_CHART_FENCE_LANGS.has(rawLang)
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

/* -------------------------------------------------------------------------- */
/* Safe Fallback Extractor for Chart-Intent Prompts with Numeric Tables/Lists */
/* -------------------------------------------------------------------------- */

const CHART_INTENT_PROMPT_PATTERN =
  /\b(?:chart|graph|plot|curve|histogram|bar\s+chart|line\s+chart|area\s+chart|trend(?:\s+line)?|visuali[sz](?:e|ation)|grafu|chati)\b/i

export function isChartIntentPrompt(prompt?: string | null): boolean {
  if (!prompt || typeof prompt !== 'string') return false
  return CHART_INTENT_PROMPT_PATTERN.test(prompt)
}

function stripInlineCellFormatting(raw: string): string {
  return raw
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseStrictNumericCell(
  raw: string,
): { value: number; unit?: string } | null {
  const cleaned = stripInlineCellFormatting(raw)
  if (!cleaned) return null
  // Reject ranges (e.g. "10-20", "10 to 20") and ISO dates (e.g. "2024-01-15")
  if (/\d\s*(?:–|—|-|\bto\b)\s*\d/i.test(cleaned)) return null

  const match =
    /^(?:(USD|TZS|\$|€|£)\s*)?([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?)(?:\s*(%|USD\/oz|USD\/t|\$\/oz|\$\/t|g\/t|kg\/m3|kg\/t|MJ\/t|m3\/s|koz|Moz|kt|Mt|oz|mm|cm|km|m|kg|t))?$/i.exec(
      cleaned,
    )
  if (!match) return null

  const num = Number(match[2].replace(/,/g, ''))
  if (!Number.isFinite(num)) return null

  const prefix = match[1]?.trim()
  const suffix = match[3]?.trim()
  const unit = suffix || (prefix === '$' ? 'USD' : prefix) || undefined
  return { value: num, unit }
}

function extractHeaderNameAndUnit(rawHeader: string): {
  name: string
  unit?: string
} {
  const clean = stripInlineCellFormatting(rawHeader)
  const unitMatch = /^(.*?)\s*\(([^()]{1,20})\)\s*$/.exec(clean)
  if (unitMatch && unitMatch[1].trim()) {
    return {
      name: sanitizeChartPlainString(unitMatch[1], 48) || clean,
      unit: sanitizeChartPlainString(unitMatch[2], 20) || undefined,
    }
  }
  return { name: sanitizeChartPlainString(clean, 48) || clean }
}

function inferFallbackChartType(
  prompt: string,
  labels: string[],
): MineiqChartType {
  if (/\b(?:area\s+chart|area\s+graph|area\s+plot)\b/i.test(prompt)) {
    return 'area'
  }
  if (
    /\b(?:bar\s+chart|bar\s+graph|histogram|column\s+chart)\b/i.test(prompt)
  ) {
    return 'bar'
  }
  if (/\b(?:line\s+chart|line\s+graph|curve|trend)\b/i.test(prompt)) {
    return 'line'
  }
  const sequentialCount = labels.filter((lbl) =>
    /^(?:(?:19|20)\d{2}|Q[1-4](?:\s*\d{2,4})?|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d+(?:\.\d+)?(?:\s*[a-zA-Z/%]+)?)$/i.test(
      lbl.trim(),
    ),
  ).length
  return sequentialCount >= Math.ceil(labels.length * 0.7) ? 'line' : 'bar'
}

function deriveFallbackTitle(
  heading: string | null,
  prompt: string,
): string {
  if (heading) {
    const cleanHeading = sanitizeChartPlainString(
      stripInlineCellFormatting(heading),
      110,
    )
    if (cleanHeading) return cleanHeading
  }
  const cleanPrompt = sanitizeChartPlainString(
    prompt
      .replace(
        /^(?:please\s+)?(?:plot|draw|show|create|generate|give\s+me|make)\s+(?:a\s+|an\s+|the\s+)?(?:line\s+|bar\s+|area\s+)?(?:chart|graph|plot|curve)\s+(?:of|for|showing|comparing)?\s*/i,
        '',
      )
      .replace(/[?.!]+$/, ''),
    90,
  )
  return cleanPrompt || 'Quantitative summary'
}

function isMarkdownTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return false
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

function splitMarkdownTableLine(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

/**
 * Safely extracts a validated visual chart specification from structured numeric
 * Markdown tables or bullet series when the user explicitly asked for a chart/graph/curve
 * and the assistant reply omitted an explicit `mineiq-chart` JSON block.
 */
export function extractFallbackChartFromMarkdown(
  markdown: string,
  prompt?: string | null,
): MineiqChartSpec | null {
  if (!isChartIntentPrompt(prompt)) return null

  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let inCodeFence = false
  let lastHeading: string | null = null

  // Pass 1: Look for a structured GFM Markdown table with >= 2 rows and >= 1 strictly numeric series column
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (/^(?:```|~~~)/.test(trimmed)) {
      inCodeFence = !inCodeFence
      continue
    }
    if (inCodeFence) continue

    const headingMatch = /^#{1,4}\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      lastHeading = headingMatch[1]
      continue
    }

    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isMarkdownTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitMarkdownTableLine(trimmed)
      if (headers.length < 2) continue

      const rows: string[][] = []
      let j = i + 2
      while (j < lines.length) {
        const rowTrimmed = lines[j].trim()
        if (!rowTrimmed || !rowTrimmed.includes('|')) break
        const cells = splitMarkdownTableLine(rowTrimmed)
        rows.push(headers.map((_, colIdx) => cells[colIdx] ?? ''))
        j += 1
      }

      if (rows.length >= 2) {
        const limitedRows = rows.slice(0, MAX_POINTS)
        const labels = limitedRows.map((row, idx) =>
          sanitizeChartPlainString(stripInlineCellFormatting(row[0]), 28) ||
          `Point ${idx + 1}`,
        )

        const series: Array<{ name: string; values: number[]; unit?: string }> =
          []
        for (
          let col = 1;
          col < headers.length && series.length < MAX_SERIES;
          col++
        ) {
          const parsedCells = limitedRows.map((row) =>
            parseStrictNumericCell(row[col]),
          )
          if (parsedCells.every((c) => c !== null)) {
            const headerMeta = extractHeaderNameAndUnit(headers[col])
            const inferredUnit =
              headerMeta.unit ??
              parsedCells.find((c) => c?.unit)?.unit ??
              undefined
            series.push({
              name: headerMeta.name || `Series ${series.length + 1}`,
              values: parsedCells.map((c) => c!.value),
              ...(inferredUnit ? { unit: inferredUnit } : {}),
            })
          }
        }

        if (series.length > 0) {
          const sharedUnit =
            series.length === 1
              ? series[0].unit
              : series.every((s) => s.unit && s.unit === series[0].unit)
                ? series[0].unit
                : undefined
          const xHeader = extractHeaderNameAndUnit(headers[0]).name
          const yHeader =
            series.length === 1 ? series[0].name : undefined

          const validated = parseMineiqChartSpec(
            JSON.stringify({
              type: inferFallbackChartType(prompt ?? '', labels),
              title: deriveFallbackTitle(lastHeading, prompt ?? ''),
              xLabel: xHeader || undefined,
              yLabel: yHeader,
              unit: sharedUnit,
              labels,
              series,
            }),
          )
          if (validated) return validated
        }
      }

      i = j - 1
    }
  }

  // Pass 2: Structured numeric bullet/list series (e.g. "- 2021: 1,799 USD/oz")
  inCodeFence = false
  lastHeading = null
  let runLabels: string[] = []
  let runValues: number[] = []
  let runUnit: string | undefined

  const flushSeriesRun = (): MineiqChartSpec | null => {
    if (runLabels.length < 2) return null
    return parseMineiqChartSpec(
      JSON.stringify({
        type: inferFallbackChartType(prompt ?? '', runLabels),
        title: deriveFallbackTitle(lastHeading, prompt ?? ''),
        unit: runUnit,
        labels: runLabels,
        series: [
          {
            name: deriveFallbackTitle(lastHeading, prompt ?? '').slice(0, 42),
            values: runValues,
            ...(runUnit ? { unit: runUnit } : {}),
          },
        ],
      }),
    )
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^(?:```|~~~)/.test(trimmed)) {
      inCodeFence = !inCodeFence
      continue
    }
    if (inCodeFence) continue

    const headingMatch = /^#{1,4}\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const candidate = flushSeriesRun()
      if (candidate) return candidate
      runLabels = []
      runValues = []
      runUnit = undefined
      lastHeading = headingMatch[1]
      continue
    }

    const bulletMatch =
      /^(?:[-*•]|\d+[.)])\s+([^:\n]{1,36}):\s*([^\n]{1,36})$/.exec(trimmed)
    if (bulletMatch) {
      const label = sanitizeChartPlainString(
        stripInlineCellFormatting(bulletMatch[1]),
        28,
      )
      const parsedVal = parseStrictNumericCell(bulletMatch[2])
      if (label && parsedVal) {
        runLabels.push(label)
        runValues.push(parsedVal.value)
        if (!runUnit && parsedVal.unit) {
          runUnit = parsedVal.unit
        }
        continue
      }
    }

    const candidate = flushSeriesRun()
    if (candidate) return candidate
    runLabels = []
    runValues = []
    runUnit = undefined
  }

  return flushSeriesRun()
}
