import { isValidElement, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'

import {
  MineiqChartBlock,
  MineiqChartCard,
  extractChartSegments,
  parseMineiqChartSpec,
} from '@/components/app/mineiq-chart-card'
import { extractFallbackChartFromMarkdown } from '@/lib/mineiq-chart'
import {
  normalizeLatexText,
  normalizeMathAndBlockFormatting,
} from '@/lib/latex-text'

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'code'; language: string; content: string }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string }

export function stripInlineMarkdown(text: string): string {
  return normalizeLatexText(text)
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return false
  const cells = splitTableRow(trimmed)
  return (
    cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()))
  )
}

function normalizeBreaks(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const isTableLine = /^\s*\|.*\|\s*$/.test(line)
      return line.replace(/<br\s*\/?>/gi, isTableLine ? '; ' : '\n')
    })
    .join('\n')
}

export function parseStructuredReply(input: string): Block[] {
  const normalizedInput = normalizeBreaks(input)
  const lines = normalizedInput.split('\n')
  const blocks: Block[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Fenced code block (```lang ... ```)
    const fenceMatch = /^```([a-zA-Z0-9_-]*)\s*$/.exec(trimmed)
    if (fenceMatch) {
      const language = fenceMatch[1] || ''
      const codeLines: string[] = []
      i++
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push({
        type: 'code',
        language,
        content: codeLines.join('\n'),
      })
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // Heading (# to ###### mapped to 1..4)
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4
      blocks.push({
        type: 'heading',
        level,
        text: headingMatch[2].replace(/\s+#+$/, '').trim(),
      })
      i++
      continue
    }

    // Pipe table (header + separator + rows)
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length) {
        const rowLine = lines[i].trim()
        if (!rowLine || !rowLine.includes('|')) break
        const cells = splitTableRow(rowLine)
        const padded = headers.map((_, idx) => cells[idx] ?? '')
        rows.push(padded)
        i++
      }
      blocks.push({ type: 'table', headers, rows })
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      blocks.push({ type: 'blockquote', lines: quoteLines })
      continue
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length) {
        const cur = lines[i].trim()
        const match = /^[-*•]\s+(.+)$/.exec(cur)
        if (match) {
          items.push(match[1])
          i++
        } else if (
          cur &&
          items.length > 0 &&
          /^\s{2,}/.test(lines[i]) &&
          !/^\d+[.)]\s+/.test(cur) &&
          !cur.startsWith('#') &&
          !cur.startsWith('```')
        ) {
          items[items.length - 1] = `${items[items.length - 1]} ${cur}`
          i++
        } else {
          break
        }
      }
      blocks.push({ type: 'ul', items })
      continue
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length) {
        const cur = lines[i].trim()
        const match = /^\d+[.)]\s+(.+)$/.exec(cur)
        if (match) {
          items.push(match[1])
          i++
        } else if (
          cur &&
          items.length > 0 &&
          /^\s{2,}/.test(lines[i]) &&
          !/^[-*•]\s+/.test(cur) &&
          !cur.startsWith('#') &&
          !cur.startsWith('```')
        ) {
          items[items.length - 1] = `${items[items.length - 1]} ${cur}`
          i++
        } else {
          break
        }
      }
      blocks.push({ type: 'ol', items })
      continue
    }

    // Paragraph (consume until blank line or next structural block)
    const paraLines: string[] = [trimmed]
    i++
    while (i < lines.length) {
      const next = lines[i].trim()
      if (
        !next ||
        /^```/.test(next) ||
        /^#{1,6}\s+/.test(next) ||
        /^[-*•]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        next.startsWith('>') ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next) ||
        (next.includes('|') &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1]))
      ) {
        break
      }
      paraLines.push(next)
      i++
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') })
  }

  return blocks
}

function isSafeLinkHref(href: string | undefined): boolean {
  if (!href) return false
  const trimmed = href.trim()
  if (trimmed.startsWith('/')) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function extractPlainTextFromNode(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractPlainTextFromNode).join('')
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractPlainTextFromNode(node.props.children)
  }
  return ''
}

function inspectPreChildForChart(
  children: ReactNode,
):
  | { kind: 'explicit-chart'; raw: string }
  | { kind: 'inferred-chart'; spec: NonNullable<ReturnType<typeof parseMineiqChartSpec>> }
  | null {
  const childList = Array.isArray(children) ? children : [children]
  const codeEl = childList.find((item) =>
    isValidElement<{ className?: string; children?: ReactNode }>(item),
  )
  const className =
    codeEl && isValidElement<{ className?: string }>(codeEl)
      ? (codeEl.props.className ?? '')
      : ''
  const raw =
    codeEl && isValidElement<{ children?: ReactNode }>(codeEl)
      ? extractPlainTextFromNode(codeEl.props.children)
      : extractPlainTextFromNode(children)

  // Always intercept explicit ```mineiq-chart blocks
  if (/\blanguage-mineiq[-_]chart\b/i.test(className)) {
    return { kind: 'explicit-chart', raw }
  }

  // Also intercept ```json, unlabeled or plain-text fenced blocks whose JSON parses as a valid chart spec
  const isJsonOrUnlabeled =
    !className ||
    /\blanguage-(?:jsonc?|json5|chart|chart[-_]json|text|plaintext)\b/i.test(
      className,
    )
  if (isJsonOrUnlabeled && raw.includes('{')) {
    const spec = parseMineiqChartSpec(raw)
    if (spec) {
      return { kind: 'inferred-chart', spec }
    }
  }

  return null
}

function ensureChartFencesOnOwnLines(input: string): string {
  return input
    // Separate glued opening ```mineiq-chart or ```json fences onto a dedicated line
    .replace(/([^\n`])(```(?:mineiq-chart|json))/gi, '$1\n\n$2')
    // Ensure a newline follows ```mineiq-chart, ```json or ``` immediately before `{`
    .replace(/(```(?:mineiq-chart|json)?)[ \t]*(\{)/gi, '$1\n$2')
    // Separate glued closing ``` immediately after `}` on the same line
    .replace(/(\})[ \t]*(```)/g, '$1\n$2')
}

const REMARK_PLUGINS = [remarkGfm, remarkMath]
const REHYPE_PLUGINS = [
  [
    rehypeKatex,
    {
      throwOnError: false,
      strict: false,
      trust: false,
    },
  ],
] as unknown as ComponentPropsWithoutRef<typeof ReactMarkdown>['rehypePlugins']

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h3 className="mt-6 border-b border-border/70 pb-1.5 font-display text-lg font-medium text-foreground first:mt-0">
      {children}
    </h3>
  ),
  h2: ({ children }) => (
    <h3 className="mt-6 border-b border-border/70 pb-1.5 font-display text-lg font-medium text-foreground first:mt-0">
      {children}
    </h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-4 font-sans text-[0.95rem] font-semibold tracking-normal text-foreground first:mt-0">
      {children}
    </h4>
  ),
  h4: ({ children }) => (
    <p className="eyebrow mt-3 text-gold-strong first:mt-0">{children}</p>
  ),
  h5: ({ children }) => (
    <p className="eyebrow mt-3 text-gold-strong first:mt-0">{children}</p>
  ),
  h6: ({ children }) => (
    <p className="eyebrow mt-3 text-gold-strong first:mt-0">{children}</p>
  ),
  p: ({ children }) => (
    <p className="text-[0.935rem] leading-relaxed text-foreground/90">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  em: ({ children }) => <em className="italic">{children}</em>,
  ul: ({ children }) => (
    <ul className="list-disc space-y-2 pl-5 text-[0.935rem] leading-relaxed text-foreground/90 marker:text-gold-strong">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal space-y-2.5 pl-5 text-[0.935rem] leading-relaxed text-foreground/90 marker:font-data marker:text-xs marker:font-medium marker:text-gold-strong">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="min-w-0 pl-0.5">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="space-y-1.5 rounded-r-md border-l-2 border-gold bg-gold-soft/45 px-4 py-3 text-sm leading-relaxed text-foreground/90">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-border" />,
  table: ({ children }) => (
    <div className="max-w-full overflow-x-auto rounded-lg border border-border/80 bg-card">
      <table className="w-full min-w-[24rem] border-collapse text-left text-sm">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-border bg-muted/60 text-xs text-muted-foreground">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-border text-[0.85rem] leading-relaxed text-foreground/90 tabular">
      {children}
    </tbody>
  ),
  tr: ({ children }) => <tr className="hover:bg-muted/30">{children}</tr>,
  th: ({ children }) => (
    <th scope="col" className="px-3.5 py-2.5 font-semibold text-foreground">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3.5 py-2.5 align-top">{children}</td>
  ),
  pre: ({ children }) => {
    const detected = inspectPreChildForChart(children)
    if (detected?.kind === 'explicit-chart') {
      return <MineiqChartBlock raw={detected.raw} />
    }
    if (detected?.kind === 'inferred-chart') {
      return <MineiqChartCard spec={detected.spec} />
    }
    return (
      <div className="max-w-full overflow-x-auto rounded-lg border border-border/80 bg-graphite p-3.5 text-graphite-foreground sm:p-4 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit">
        <pre className="font-data text-xs leading-relaxed">{children}</pre>
      </div>
    )
  },
  code: ({ className, children, ...props }) => {
    const rawText = extractPlainTextFromNode(children)
    if (className && /\blanguage-mineiq-chart\b/i.test(className)) {
      return <MineiqChartBlock raw={rawText} />
    }
    const isCodeBlock = Boolean(className && /language-/.test(className))
    if (isCodeBlock) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      )
    }
    return (
      <code
        className="rounded bg-muted px-1.5 py-0.5 font-data text-[0.82em] text-foreground"
        {...props}
      >
        {children}
      </code>
    )
  },
  a: ({ href, children }) => {
    if (!isSafeLinkHref(href)) {
      return <span>{children}</span>
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-gold-strong underline decoration-gold/60 underline-offset-2 hover:text-foreground"
      >
        {children}
      </a>
    )
  },
}

/**
 * Renders structured Markdown responses with segment-level chart extraction
 * (before react-markdown), GFM tables and KaTeX inline/display math safely
 * (throwOnError: false, trust: false, no raw HTML).
 *
 * Every matched chart segment renders directly as a block-level `<MineiqChartCard />`
 * outside `<p>` or `<pre><code>` across both `/app/workspace` and `/share/:token`.
 */
export function StructuredReply({
  text,
  prompt,
}: {
  text: string
  prompt?: string | null
}) {
  const segments = extractChartSegments(text)
  const hasExplicitChart = segments.some((s) => s.kind === 'chart')
  const fallbackSpec = hasExplicitChart
    ? null
    : extractFallbackChartFromMarkdown(text, prompt)

  return (
    <div className="mineiq-prose min-w-0 space-y-4 break-words">
      {fallbackSpec ? (
        <MineiqChartCard
          key={`fallback-chart-${fallbackSpec.title}`}
          spec={fallbackSpec}
        />
      ) : null}
      {segments.map((segment, index) => {
        if (segment.kind === 'chart') {
          return (
            <MineiqChartCard
              key={`chart-${index}-${segment.spec.title}`}
              spec={segment.spec}
            />
          )
        }
        if (segment.kind === 'chart-error') {
          return (
            <MineiqChartBlock
              key={`chart-error-${index}`}
              raw={segment.raw}
            />
          )
        }

        const prepared = normalizeMathAndBlockFormatting(
          ensureChartFencesOnOwnLines(normalizeBreaks(segment.content)),
        )
        return (
          <ReactMarkdown
            key={`md-${index}`}
            remarkPlugins={REMARK_PLUGINS}
            rehypePlugins={REHYPE_PLUGINS}
            components={MARKDOWN_COMPONENTS}
          >
            {prepared}
          </ReactMarkdown>
        )
      })}
    </div>
  )
}
