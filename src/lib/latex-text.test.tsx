import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StructuredReply } from '@/components/app/structured-reply'
import {
  normalizeLatexText,
  normalizeMathAndBlockFormatting,
  normalizeMathDelimiters,
} from '@/lib/latex-text'
import { sanitizeSharePlainText } from '@/lib/workspace-share'
import { markdownToSpokenText } from '@/lib/workspace-voice'

describe('KaTeX formula rendering and LaTeX plain-text normalization', () => {
  it('renders inline and display LaTeX formulas cleanly via KaTeX without throwing on malformed math or allowing untrusted links', () => {
    const markdown = [
      '### Linear Charge Concentration ($q_l$)',
      '',
      '$$',
      'q_l = \\frac{\\pi \\times d^2}{4} \\times \\rho = 9.81 \\text{ kg/m}',
      '$$',
      '',
      'Malformed formula: $$\\frac{1}{$$',
      '',
      'Untrusted command: $\\href{javascript:alert(1)}{click}$',
      '',
      '<script>window.__xss = true</script>',
    ].join('\n')

    const { container } = render(<StructuredReply text={markdown} />)

    expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2)
    expect(container.querySelector('.katex-display')).not.toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
  })

  it('normalizes standard LaTeX delimiters and converts raw LaTeX into clean human-readable text for Copy, Share and Listen', () => {
    const raw = [
      '### Linear Charge Concentration ($q_l$)',
      '',
      '$$',
      'q_l = \\frac{\\pi \\times d^2}{4} \\times \\rho = \\mathbf{9.81 \\text{ kg/m}}',
      '$$',
      '',
      'Estimated explosive cost is $500 per blast with powder factor $0.65 \\text{ kg/m}^3$.',
    ].join('\n')

    const copied = normalizeLatexText(raw)
    expect(copied).not.toContain('$$')
    expect(copied).not.toContain('\\frac')
    expect(copied).not.toContain('\\mathbf')
    expect(copied).not.toContain('\\text')
    expect(copied).toContain('q_l')
    expect(copied).toContain('(π × d^2) / 4 × ρ = 9.81 kg/m')
    expect(copied).toContain('$500')
    expect(copied).toContain('0.65 kg/m^3')

    const spoken = markdownToSpokenText(raw)
    expect(spoken).not.toContain('\\frac')
    expect(spoken).not.toContain('$$')
    expect(spoken).toContain('pi times d squared divided by 4 times rho')
    expect(spoken).toContain('kilograms per cubic metre')

    const sharedExcerpt = sanitizeSharePlainText(raw)
    expect(sharedExcerpt).not.toContain('$$')
    expect(sharedExcerpt).not.toContain('\\frac')
    expect(sharedExcerpt).not.toContain('\\mathbf')
    expect(sharedExcerpt).toContain('9.81 kg/m')

    expect(normalizeMathDelimiters('Formula: \\(PF = \\frac{Q}{V}\\)')).toBe(
      'Formula: $PF = \\frac{Q}{V}$',
    )
  })

  it('separates glued display math blocks and headings onto dedicated lines so KaTeX and Markdown headings render cleanly without breaking tables', () => {
    const glued = [
      'Calculate charge mass: $$M_e = q_l \\times L_c = 8.17 \\times 8.2 = 67.0 \\text{ kg}$$### **Rock Volume ($V_r$)**',
      'Compute volume: $$V_r = B \\times S \\times H$$ $$PF = \\frac{M_e}{V_r}$$',
      'Check bench geometry.### **Powder Factor Check**',
      'Inline LaTeX: \\(q_l = 9.81\\) and block \\[PF = 0.65 \\text{ kg/m}^3\\]',
      '| Parameter | Formula |',
      '| --- | --- |',
      '| Powder factor | $$PF = M_e / V_r$$ |',
    ].join('\n')

    const normalized = normalizeMathAndBlockFormatting(glued)
    expect(normalized).not.toContain('$$###')
    expect(normalized).not.toContain('$$ $$')

    const { container } = render(<StructuredReply text={glued} />)

    // All display equations render via KaTeX rather than raw $$ text
    expect(container.querySelectorAll('.katex-display').length).toBeGreaterThanOrEqual(4)
    expect(container.textContent).not.toContain('$$M_e')
    expect(container.textContent).not.toContain('### **Rock Volume')

    // Glued headings render as real heading elements
    const headingTexts = Array.from(
      container.querySelectorAll('h3, h4'),
    ).map((el) => el.textContent ?? '')
    expect(headingTexts.some((t) => /Rock Volume/i.test(t))).toBe(true)
    expect(headingTexts.some((t) => /Powder Factor Check/i.test(t))).toBe(true)

    // Markdown table stays intact with rendered inline math inside cell
    expect(container.querySelector('table')).not.toBeNull()
  })
})
