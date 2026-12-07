/**
 * Utilities for normalizing LaTeX delimiters for KaTeX rendering and converting
 * raw LaTeX expressions into clean, human-readable text for Copy, Listen (TTS),
 * Share and document exports.
 */

function readBracedGroup(
  text: string,
  startIdx: number,
): { content: string; endIdx: number } | null {
  let idx = startIdx
  while (idx < text.length && /\s/.test(text[idx])) idx++
  if (text[idx] !== '{') return null

  let depth = 0
  const contentStart = idx + 1
  for (let i = idx; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '{') {
      depth += 1
    } else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        return {
          content: text.slice(contentStart, i),
          endIdx: i + 1,
        }
      }
    }
  }
  return null
}

function replaceCommandWithOneArg(
  input: string,
  commandPattern: RegExp,
  transform: (inner: string) => string,
): string {
  let current = input
  for (let pass = 0; pass < 8; pass++) {
    commandPattern.lastIndex = 0
    const match = commandPattern.exec(current)
    if (!match) break
    const argStart = match.index + match[0].length
    const group = readBracedGroup(current, argStart)
    if (!group) break
    const replacement = transform(group.content)
    current =
      current.slice(0, match.index) + replacement + current.slice(group.endIdx)
  }
  return current
}

function replaceFractions(input: string, forSpeech: boolean): string {
  let current = input
  const fracRe = /\\(?:d|t)?frac(?![a-zA-Z])/g
  for (let pass = 0; pass < 12; pass++) {
    fracRe.lastIndex = 0
    const match = fracRe.exec(current)
    if (!match) break
    const numGroup = readBracedGroup(current, match.index + match[0].length)
    if (!numGroup) break
    const denGroup = readBracedGroup(current, numGroup.endIdx)
    if (!denGroup) break

    const num = convertLatexFragment(numGroup.content, forSpeech).trim()
    const den = convertLatexFragment(denGroup.content, forSpeech).trim()

    let replacement: string
    if (forSpeech) {
      replacement = `${num} divided by ${den}`
    } else {
      const wrapNum = /[+\-×/\s]/.test(num) && !/^\(.*\)$/.test(num)
      const wrapDen = /[+\-×/\s]/.test(den) && !/^\(.*\)$/.test(den)
      replacement = `${wrapNum ? `(${num})` : num} / ${wrapDen ? `(${den})` : den}`
    }

    current =
      current.slice(0, match.index) + replacement + current.slice(denGroup.endIdx)
  }
  return current
}

function convertLatexFragment(fragment: string, forSpeech: boolean): string {
  let text = fragment.trim()

  // Remove sizing/layout directives first
  text = text
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '')
    .replace(/\\(?:displaystyle|textstyle|scriptstyle)\b/g, '')
    .replace(/\\(?:quad|qquad)\b/g, ' ')
    .replace(/\\[,;:!]/g, ' ')
    .replace(/\\\\/g, forSpeech ? ', ' : '\n')

  // Unwrap formatting commands (\text{}, \mathbf{}, \mathrm{}, \textbf{}, etc.)
  text = replaceCommandWithOneArg(
    text,
    /\\(?:text|textbf|textit|textrm|mathrm|mathbf|mathit|mathsf|mathtt|operatorname|boldsymbol|boxed)(?![a-zA-Z])/g,
    (inner) => inner,
  )

  // Convert \sqrt{...}
  text = replaceCommandWithOneArg(
    text,
    /\\sqrt(?![a-zA-Z])/g,
    (inner) => {
      const cleanInner = convertLatexFragment(inner, forSpeech)
      return forSpeech ? `square root of ${cleanInner}` : `sqrt(${cleanInner})`
    },
  )

  // Convert \frac{a}{b} (supports nested fractions)
  text = replaceFractions(text, forSpeech)

  // Convert mathematical operators and Greek symbols
  const symbolMap: Array<[RegExp, string]> = forSpeech
    ? [
        [/\\times\b/g, ' times '],
        [/\\cdot\b/g, ' times '],
        [/\\div\b/g, ' divided by '],
        [/\\pm\b/g, ' plus or minus '],
        [/\\approx\b/g, ' approximately '],
        [/\\leq?\b/g, ' less than or equal to '],
        [/\\geq?\b/g, ' greater than or equal to '],
        [/\\neq?\b/g, ' not equal to '],
        [/\\pi\b/g, ' pi '],
        [/\\rho\b/g, ' rho '],
        [/\\sigma\b/g, ' sigma '],
        [/\\theta\b/g, ' theta '],
        [/\\alpha\b/g, ' alpha '],
        [/\\beta\b/g, ' beta '],
        [/\\gamma\b/g, ' gamma '],
        [/\\Delta\b/g, ' delta '],
        [/\\delta\b/g, ' delta '],
        [/\\mu\b/g, ' mu '],
        [/\\eta\b/g, ' eta '],
        [/\\phi\b/g, ' phi '],
        [/\\omega\b/g, ' omega '],
        [/\\lambda\b/g, ' lambda '],
        [/\^\{\\circ\}|\^\\circ|\\degree\b/g, ' degrees'],
        [/\\%/g, '%'],
      ]
    : [
        [/\\times\b/g, ' × '],
        [/\\cdot\b/g, ' × '],
        [/\\div\b/g, ' / '],
        [/\\pm\b/g, ' ± '],
        [/\\approx\b/g, ' ≈ '],
        [/\\leq?\b/g, ' ≤ '],
        [/\\geq?\b/g, ' ≥ '],
        [/\\neq?\b/g, ' ≠ '],
        [/\\pi\b/g, 'π'],
        [/\\rho\b/g, 'ρ'],
        [/\\sigma\b/g, 'σ'],
        [/\\theta\b/g, 'θ'],
        [/\\alpha\b/g, 'α'],
        [/\\beta\b/g, 'β'],
        [/\\gamma\b/g, 'γ'],
        [/\\Delta\b/g, 'Δ'],
        [/\\delta\b/g, 'δ'],
        [/\\mu\b/g, 'μ'],
        [/\\eta\b/g, 'η'],
        [/\\phi\b/g, 'φ'],
        [/\\omega\b/g, 'ω'],
        [/\\lambda\b/g, 'λ'],
        [/\^\{\\circ\}|\^\\circ|\\degree\b/g, '°'],
        [/\\%/g, '%'],
      ]

  for (const [pattern, replacement] of symbolMap) {
    text = text.replace(pattern, replacement)
  }

  // Clean braced subscripts and superscripts: q_{l} -> q_l, m^{3} -> m^3
  text = text
    .replace(/_\{([^{}]+)\}/g, forSpeech ? ' $1' : '_$1')
    .replace(/\^\{([^{}]+)\}/g, '^$1')

  // Remove any remaining lone LaTeX command slashes or stray braces
  text = text
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[{}]/g, '')

  if (forSpeech) {
    text = text
      .replace(/\bkg\/m\^3\b/gi, 'kilograms per cubic metre')
      .replace(/\bt\/m\^3\b/gi, 'tonnes per cubic metre')
      .replace(/\bm\^3\/s\b/gi, 'cubic metres per second')
      .replace(/\bm\^3\b/gi, 'cubic metres')
      .replace(/\bm\^2\b/gi, 'square metres')
      .replace(/\^2\b/g, ' squared')
      .replace(/\^3\b/g, ' cubed')
      .replace(/=/g, ' equals ')
      .replace(/_/g, ' ')
  }

  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .trim()
}

/**
 * Normalizes LaTeX \[...\] and \(...\) delimiters to $$...$$ and $...$ outside
 * fenced/inline code blocks so remark-math renders them reliably with KaTeX.
 */
export function normalizeMathDelimiters(markdown: string): string {
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g)
  return segments
    .map((segment, index) => {
      // Odd indices are code blocks/spans — leave untouched
      if (index % 2 === 1) return segment
      return segment
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => {
          const clean = expr.trim()
          return clean ? `\n\n$$\n${clean}\n$$\n\n` : ''
        })
        .replace(/\\\((.+?)\\\)/g, (_m, expr: string) => `$${expr.trim()}$`)
    })
    .join('')
}

/**
 * Prepares Markdown + LaTeX for remark-math and rehype-katex rendering:
 * - Converts \(...\) -> $...$ and \[...\] -> $$...$$ outside code blocks.
 * - Converts $$...$$ inside Markdown table rows into inline $...$ so tables never break.
 * - Separates glued $$...$$ display blocks onto their own dedicated lines.
 * - Separates glued Markdown headings (##, ###, ####) onto their own dedicated lines
 *   so patterns like `$$M_e = ...$$### **Rock Volume ($V_r$)**` render cleanly.
 */
export function normalizeMathAndBlockFormatting(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n')
  const segments = normalized.split(/(```[\s\S]*?```|`[^`\n]+`)/g)

  return segments
    .map((segment, index) => {
      // Odd indices are fenced/inline code — preserve untouched
      if (index % 2 === 1) return segment

      // Step 1: Convert standard LaTeX delimiters \(...\) and \[...\]
      let out = segment
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => {
          const clean = expr.trim()
          return clean ? `\n\n$$\n${clean}\n$$\n\n` : ''
        })
        .replace(/\\\((.+?)\\\)/g, (_m, expr: string) => `$${expr.trim()}$`)

      // Step 2: Inside Markdown table rows, keep $$...$$ inline as $...$ so pipe tables stay valid
      out = out
        .split('\n')
        .map((line) => {
          if (/^\s*\|.*\|\s*$/.test(line)) {
            return line.replace(
              /\$\$([^$\n]+?)\$\$/g,
              (_m, expr: string) => `$${expr.trim()}$`,
            )
          }
          return line
        })
        .join('\n')

      // Step 3: Ensure every $$...$$ display math block sits on its own dedicated lines
      out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
        const clean = expr.trim()
        return clean ? `\n\n$$\n${clean}\n$$\n\n` : ''
      })

      // Step 4: Ensure glued Markdown headings (##..###### + space) start on their own line
      out = out
        .split('\n')
        .map((line) => {
          if (
            /^\s*(?:>\s*)?#{1,6}\s/.test(line) ||
            /^\s*\|.*\|\s*$/.test(line)
          ) {
            return line
          }
          return line.replace(/(\S)[ \t]*(#{2,6}\s+)/g, '$1\n\n$2')
        })
        .join('\n')

      // Clean excessive blank lines created by adjacent block separations
      return out.replace(/\n{3,}/g, '\n\n')
    })
    .join('')
}

/**
 * Converts Markdown containing inline ($...$) or display ($$...$$) LaTeX equations
 * into clean, human-readable text while preserving surrounding structure.
 */
export function normalizeLatexText(
  input: string,
  options?: { forSpeech?: boolean },
): string {
  const forSpeech = Boolean(options?.forSpeech)
  const segments = input.split(/(```[\s\S]*?```)/g)

  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment

      let out = normalizeMathDelimiters(segment)

      // Display math blocks: $$ ... $$
      out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
        const readable = convertLatexFragment(expr, forSpeech)
        return forSpeech ? ` ${readable}. ` : readable
      })

      // Inline math spans: $...$ (avoid matching currency like "$500 and $600")
      out = out.replace(
        /\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$/g,
        (full, expr: string) => {
          // Leave plain currency amounts like "$50" untouched unless it looks like math
          if (/^\d[\d,.]*$/.test(expr.trim())) {
            return full
          }
          return convertLatexFragment(expr, forSpeech)
        },
      )

      // Catch any un-delimited raw LaTeX commands (\frac, \times, \text{}, \mathbf{}, etc.)
      if (
        /\\(?:(?:d|t)?frac|times|cdot|div|pm|approx|leq?|geq?|neq?|text|textbf|mathbf|mathrm|sqrt|pi|rho|sigma|theta|alpha|beta|gamma|Delta|mu|eta|phi|omega|lambda|degree)\b/.test(
          out,
        )
      ) {
        out = convertLatexFragment(out, forSpeech)
      }

      return out
    })
    .join('')
}
