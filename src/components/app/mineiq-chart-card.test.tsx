import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { parseMineiqChartSpec } from '@/components/app/mineiq-chart-card'
import { StructuredReply } from '@/components/app/structured-reply'
import { sanitizeSharePlainText } from '@/lib/workspace-share'
import { markdownToSpokenText } from '@/lib/workspace-voice'

describe('mineiq-chart schema validation, security and responsive rendering', () => {
  it('enforces chart type allowlist, finite numbers, string sanitization and caps', () => {
    // Reject unapproved chart types, malformed JSON and non-finite values
    expect(parseMineiqChartSpec('{invalid json')).toBeNull()
    expect(
      parseMineiqChartSpec(
        JSON.stringify({
          type: 'scatter',
          title: 'Invalid type',
          labels: ['A', 'B'],
          series: [{ name: 'S1', values: [1, 2] }],
        }),
      ),
    ).toBeNull()
    expect(
      parseMineiqChartSpec(
        JSON.stringify({
          type: 'line',
          title: 'Bad numbers',
          labels: ['A', 'B'],
          series: [{ name: 'S1', values: [1, 'not-a-number'] }],
        }),
      ),
    ).toBeNull()

    // Sanitize HTML tags, convert & to and, and enforce series/point caps
    const hugeLabels = Array.from({ length: 40 }, (_, i) => `T${i}`)
    const hugeSeries = Array.from({ length: 8 }, (_, s) => ({
      name: `<b>Bench & Pit ${s}</b>`,
      values: Array.from({ length: 40 }, (_, i) => i + s),
    }))
    const parsed = parseMineiqChartSpec(
      JSON.stringify({
        type: 'area',
        title: '<script>alert(1)</script>Blasting & Fragmentation Trend',
        xLabel: 'Powder factor',
        yLabel: 'P80 (mm)',
        unit: 'mm',
        labels: hugeLabels,
        series: hugeSeries,
      }),
    )

    expect(parsed).not.toBeNull()
    expect(parsed?.title).toBe('alert(1)Blasting and Fragmentation Trend')
    expect(parsed?.title).not.toContain('<script>')
    expect(parsed?.title).not.toContain('&')
    expect(parsed?.labels).toHaveLength(24)
    expect(parsed?.series).toHaveLength(5)
    expect(parsed?.series[0].name).toBe('Bench and Pit 0')
  })

  it('renders line, area and bar mineiq-chart blocks inside StructuredReply with interactive hover/tap inspection and safe fallback for malformed payloads', () => {
    const markdown = [
      '### Fragmentation Sensitivity',
      '',
      '```mineiq-chart',
      JSON.stringify({
        type: 'line',
        title: 'Fragmentation P80 and Powder Factor',
        xLabel: 'Powder factor (kg/m3)',
        yLabel: 'P80 (mm)',
        unit: 'mm',
        labels: ['0.45', '0.55', '0.65', '0.75'],
        series: [
          { name: 'Granite bench', values: [290, 235, 185, 155] },
          { name: 'Weathered host', values: [240, 195, 160, 138] },
        ],
      }),
      '```',
      '',
      '```mineiq-chart',
      JSON.stringify({
        type: 'bar',
        title: 'Unit Cost Comparison',
        unit: 'USD/t',
        labels: ['Drill', 'Blast', 'Haul'],
        series: [{ name: 'Actual', values: [1.8, 2.4, 5.2] }],
      }),
      '```',
      '',
      '```mineiq-chart',
      '{ "type": "unknown", "malformed": true',
      '```',
    ].join('\n')

    const { container } = render(<StructuredReply text={markdown} />)

    // Valid line and bar charts render as accessible figures with SVG plots
    expect(
      screen.getByRole('figure', {
        name: 'Chart: Fragmentation P80 and Powder Factor',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('figure', { name: 'Chart: Unit Cost Comparison' }),
    ).toBeInTheDocument()
    expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)

    // Interactive click/tap updates live inspection readout cleanly
    const pointTarget = screen.getByRole('button', {
      name: /0\.65: Granite bench 185 mm, Weathered host 160 mm/i,
    })
    fireEvent.click(pointTarget)
    expect(
      screen.getByText(/Granite bench: 185 mm · Weathered host: 160 mm/i),
    ).toBeInTheDocument()

    // Malformed chart falls back cleanly without dumping raw JSON
    expect(
      screen.getByText(/This chart could not be displayed cleanly/i),
    ).toBeInTheDocument()
    expect(container.textContent).not.toContain('"malformed"')

    // Voice and Share plain-text utilities summarize chart titles without raw JSON
    const spoken = markdownToSpokenText(markdown)
    expect(spoken).toContain('Chart: Fragmentation P80 and Powder Factor.')
    expect(spoken).not.toContain('"series"')

    const excerpt = sanitizeSharePlainText(markdown)
    expect(excerpt).toContain('Chart: Fragmentation P80 and Powder Factor.')
    expect(excerpt).not.toContain('"series"')
  })

  it('intercepts ```json and unlabeled fenced chart JSON blocks (including flexible series data/unit and tabular data shapes) while keeping non-chart JSON as code', () => {
    const markdown = [
      'Here is the energy profile:',
      '```json',
      JSON.stringify({
        type: 'area',
        title: 'Blast Energy and Burden Profile',
        xLabel: 'Burden (m)',
        yLabel: 'Energy (MJ/t)',
        labels: ['2.5', '3.0', '3.5'],
        series: [{ name: 'Emulsion', data: [2.8, 2.2, 1.7], unit: 'MJ/t' }],
      }),
      '```',
      '',
      '```',
      JSON.stringify({
        type: 'bar',
        title: 'Shift Tonnage by Fleet',
        unit: 't',
        data: [
          { label: 'Day', TruckA: 4200, TruckB: 3900 },
          { label: 'Night', TruckA: 4050, TruckB: 3800 },
        ],
      }),
      '```',
      '',
      'Normal non-chart JSON stays a code block:',
      '```json',
      '{"site":"Kilima","active":true}',
      '```',
    ].join('\n')

    const { container } = render(<StructuredReply text={markdown} />)

    expect(
      screen.getByRole('figure', { name: 'Chart: Blast Energy and Burden Profile' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('figure', { name: 'Chart: Shift Tonnage by Fleet' }),
    ).toBeInTheDocument()

    // Per-series unit rendered cleanly
    expect(screen.getByText('1.7 MJ/t')).toBeInTheDocument()

    // Only the normal non-chart JSON remains inside a <pre> code block
    const preBlocks = container.querySelectorAll('pre')
    expect(preBlocks).toHaveLength(1)
    expect(preBlocks[0].textContent).toContain('"site":"Kilima"')
  })
})
