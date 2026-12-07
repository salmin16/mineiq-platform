import { Fragment } from 'react'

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
  return text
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

export function parseStructuredReply(input: string): Block[] {
  const normalizedInput = input
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const isTableLine = /^\s*\|.*\|\s*$/.test(line)
      return line.replace(/<br\s*\/?>/gi, isTableLine ? '; ' : '\n')
    })
    .join('\n')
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

function renderInline(text: string): React.ReactNode {
  // Matches `code`, **bold**, __bold__, or *italic*
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*)/g
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    const key = `${match.index}-${token.length}`
    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key}
          className="rounded bg-muted px-1.5 py-0.5 font-data text-[0.82em] text-foreground"
        >
          {token.slice(1, -1)}
        </code>,
      )
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      parts.push(
        <strong key={key} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      )
    }
    lastIndex = match.index + token.length
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }

  return parts.map((node, idx) => <Fragment key={idx}>{node}</Fragment>)
}

/**
 * Renders structured markdown responses (headings, bold, italic, inline code,
 * fenced code blocks, bullet and numbered lists, blockquotes, horizontal rules
 * and tables) cleanly without raw markdown characters.
 */
export function StructuredReply({ text }: { text: string }) {
  const blocks = parseStructuredReply(text)

  return (
    <div className="min-w-0 space-y-4 break-words">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading': {
            if (block.level === 1 || block.level === 2) {
              return (
                <h3
                  key={index}
                  className="mt-6 border-b border-border/70 pb-1.5 font-display text-lg font-medium text-foreground first:mt-0"
                >
                  {renderInline(block.text)}
                </h3>
              )
            }
            if (block.level === 3) {
              return (
                <h4
                  key={index}
                  className="mt-4 font-sans text-[0.95rem] font-semibold tracking-normal text-foreground first:mt-0"
                >
                  {renderInline(block.text)}
                </h4>
              )
            }
            return (
              <p
                key={index}
                className="eyebrow mt-3 text-gold-strong first:mt-0"
              >
                {renderInline(block.text)}
              </p>
            )
          }

          case 'ul':
            return (
              <ul
                key={index}
                className="space-y-2 text-[0.935rem] leading-relaxed text-foreground/90"
              >
                {block.items.map((item, idx) => (
                  <li key={idx} className="flex gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-2.5 size-1.5 shrink-0 rounded-full bg-gold"
                    />
                    <span className="min-w-0 flex-1">{renderInline(item)}</span>
                  </li>
                ))}
              </ul>
            )

          case 'ol':
            return (
              <ol
                key={index}
                className="space-y-2.5 text-[0.935rem] leading-relaxed text-foreground/90"
              >
                {block.items.map((item, idx) => (
                  <li key={idx} className="flex gap-3">
                    <span className="mt-0.5 shrink-0 font-data text-xs font-medium text-gold-strong tabular">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0 flex-1">{renderInline(item)}</span>
                  </li>
                ))}
              </ol>
            )

          case 'table':
            return (
              <div
                key={index}
                className="max-w-full overflow-x-auto rounded-lg border border-border/80 bg-card"
              >
                <table className="w-full min-w-[24rem] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/60 text-xs text-muted-foreground">
                      {block.headers.map((header, idx) => (
                        <th
                          key={idx}
                          scope="col"
                          className="px-3.5 py-2.5 font-semibold text-foreground"
                        >
                          {renderInline(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-[0.85rem] leading-relaxed text-foreground/90 tabular">
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-muted/30">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3.5 py-2.5 align-top">
                            {renderInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )

          case 'blockquote':
            return (
              <blockquote
                key={index}
                className="rounded-r-md border-l-2 border-gold bg-gold-soft/45 px-4 py-3 text-sm leading-relaxed text-foreground/90"
              >
                {block.lines.map((line, idx) => (
                  <p key={idx} className={idx > 0 ? 'mt-1.5' : undefined}>
                    {renderInline(line)}
                  </p>
                ))}
              </blockquote>
            )

          case 'code':
            return (
              <div
                key={index}
                className="max-w-full overflow-x-auto rounded-lg border border-border/80 bg-graphite p-3.5 text-graphite-foreground sm:p-4"
              >
                {block.language ? (
                  <p className="eyebrow mb-2 text-gold">{block.language}</p>
                ) : null}
                <pre className="font-data text-xs leading-relaxed">
                  <code>{block.content}</code>
                </pre>
              </div>
            )

          case 'hr':
            return <hr key={index} className="my-4 border-border" />

          case 'paragraph':
            return (
              <p
                key={index}
                className="text-[0.935rem] leading-relaxed text-foreground/90"
              >
                {renderInline(block.text)}
              </p>
            )
        }
      })}
    </div>
  )
}
