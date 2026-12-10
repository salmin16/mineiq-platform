import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import {
  extractChartSegments,
  parseMineiqChartSpec,
} from '@/components/app/mineiq-chart-card'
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

  it('extracts single-backtick inline JSON and standalone bare JSON charts BEFORE react-markdown so they never render as dark code pills or inside <p>/<pre><code>', () => {
    const goldChartJson = JSON.stringify({
      type: 'line',
      title: 'Tanzanian Gold Market Price',
      unit: '$/oz',
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      series: [{ name: 'Spot Gold', values: [2060, 2335, 2515, 2675] }],
    })
    const bareAreaJson = JSON.stringify({
      type: 'area',
      title: 'Lake Victoria Gold Output',
      unit: 'koz',
      data: [
        { quarter: 'Q1', Geita: 118, NorthMara: 76 },
        { quarter: 'Q2', Geita: 124, NorthMara: 82 },
        { quarter: 'Q3', Geita: 131, NorthMara: 85 },
      ],
    })
    const singleLineFence = `\`\`\`mineiq-chart ${JSON.stringify({
      type: 'bar',
      title: 'Monthly Processing Tonnage',
      unit: 'kt',
      data: [
        { month: 'Jan', PlantA: 410 },
        { month: 'Feb', PlantA: 435 },
      ],
    })}\`\`\``

    const markdown = [
      '### Tanzanian Gold Overview',
      '',
      `\`${goldChartJson}\``,
      '',
      bareAreaJson,
      '',
      singleLineFence,
      '',
      '```python',
      'example = {"type": "line", "title": "Not a chart", "labels": ["A", "B"], "series": [{"name": "X", "values": [1, 2]}]}',
      '```',
    ].join('\n')

    const segments = extractChartSegments(markdown)
    expect(segments.filter((s) => s.kind === 'chart')).toHaveLength(3)

    const { container } = render(<StructuredReply text={markdown} />)

    const goldFigure = screen.getByRole('figure', {
      name: 'Chart: Tanzanian Gold Market Price',
    })
    const outputFigure = screen.getByRole('figure', {
      name: 'Chart: Lake Victoria Gold Output',
    })
    const tonnageFigure = screen.getByRole('figure', {
      name: 'Chart: Monthly Processing Tonnage',
    })

    for (const fig of [goldFigure, outputFigure, tonnageFigure]) {
      expect(fig).toBeInTheDocument()
      expect(fig.closest('p')).toBeNull()
      expect(fig.closest('pre')).toBeNull()
      expect(fig.closest('code')).toBeNull()
    }

    // Currency unit "$/oz" was not mangled by KaTeX math parsing and displays on header/Y-axis
    expect(screen.getByText('Unit: $/oz')).toBeInTheDocument()

    // Only the Python fenced block renders inside <pre>
    const preBlocks = container.querySelectorAll('pre')
    expect(preBlocks).toHaveLength(1)
    expect(preBlocks[0].textContent).toContain('example =')

    // Plain-text share and voice utilities summarize inline/bare charts without leaking JSON
    const sharePlain = sanitizeSharePlainText(markdown)
    expect(sharePlain).toContain('Chart: Tanzanian Gold Market Price.')
    expect(sharePlain).toContain('Chart: Lake Victoria Gold Output.')
    expect(sharePlain).not.toContain('"Spot Gold"')

    const spoken = markdownToSpokenText(markdown)
    expect(spoken).toContain('Chart: Tanzanian Gold Market Price.')
    expect(spoken).not.toContain('"Spot Gold"')
  })

  it('auto-detects semantic and string label keys (quarter, month, year, custom string) in tabular data while enforcing strict finite numbers and prototype safety', () => {
    const yearTabular = parseMineiqChartSpec(
      JSON.stringify({
        type: 'line',
        title: 'Annual Gold Production',
        unit: 't',
        data: [
          { year: 2022, Tanzania: 48.2, Regional: 112.4 },
          { year: 2023, Tanzania: 51.6, Regional: 119.8 },
          { year: 2024, Tanzania: 55.1, Regional: 126.3 },
        ],
      }),
    )
    expect(yearTabular).not.toBeNull()
    expect(yearTabular?.labels).toEqual(['2022', '2023', '2024'])
    expect(yearTabular?.series.map((s) => s.name)).toEqual([
      'Tanzania',
      'Regional',
    ])

    const customKeyTabular = parseMineiqChartSpec(
      JSON.stringify({
        type: 'bar',
        title: 'Mine Output by Belt',
        data: [
          { greenstoneBelt: 'Sukumaland', oz: 310 },
          { greenstoneBelt: 'Musoma', oz: 195 },
        ],
      }),
    )
    expect(customKeyTabular).not.toBeNull()
    expect(customKeyTabular?.labels).toEqual(['Sukumaland', 'Musoma'])
    expect(customKeyTabular?.series[0]).toEqual({
      name: 'oz',
      values: [310, 195],
      unit: undefined,
    })

    // Reject rows where numeric column contains non-finite / string values
    const badRowTabular = parseMineiqChartSpec(
      JSON.stringify({
        type: 'line',
        title: 'Corrupt Series',
        data: [
          { quarter: 'Q1', gold: 2100 },
          { quarter: 'Q2', gold: '2200' },
        ],
      }),
    )
    expect(badRowTabular).toBeNull()

    // Support Chart.js `datasets` and XY `points` aliases
    const datasetsChart = parseMineiqChartSpec(
      JSON.stringify({
        type: 'line',
        title: 'Recovery & Grade',
        unit: '%',
        labels: ['Shift 1', 'Shift 2', 'Shift 3'],
        datasets: [{ label: 'CIL Recovery', data: [91.2, 92.4, 93.1] }],
      }),
    )
    expect(datasetsChart).not.toBeNull()
    expect(datasetsChart?.title).toBe('Recovery and Grade')
    expect(datasetsChart?.series[0].values).toEqual([91.2, 92.4, 93.1])
  })

  it('renders an explicit-height chart container and extracts a safe fallback chart from numeric Markdown tables when the user asked for a chart/graph', () => {
    const tableOnlyReply = [
      '### Tanzanian Gold Price & Output',
      '',
      '| Year | Gold Price (USD/oz) | National Output (t) |',
      '| --- | --- | --- |',
      '| 2021 | 1,799 | 46.8 |',
      '| 2022 | 1,801 | 48.1 |',
      '| 2023 | 1,943 | 51.4 |',
      '| 2024 | 2,388 | 54.9 |',
    ].join('\n')

    // With chart-intent prompt -> renders fallback visual chart with explicit container height
    const { container, unmount } = render(
      <StructuredReply
        text={tableOnlyReply}
        prompt="Plot a line chart of Tanzanian gold price and output from 2021 to 2024"
      />,
    )

    const fig = screen.getByRole('figure', {
      name: 'Chart: Tanzanian Gold Price and Output',
    })
    expect(fig).toBeInTheDocument()
    expect(fig.closest('p')).toBeNull()
    expect(fig.closest('pre')).toBeNull()
    const plotContainer = fig.querySelector('svg')?.parentElement
    expect(plotContainer?.className).toContain('h-64')
    expect(plotContainer?.className).toContain('sm:h-72')
    expect(plotContainer?.className).toContain('w-full')
    expect(plotContainer?.className).toContain('min-w-0')
    expect(container.querySelectorAll('path').length).toBeGreaterThanOrEqual(2)
    unmount()

    // Without chart-intent prompt -> stays a normal table without auto-inserting a chart
    render(
      <StructuredReply
        text={tableOnlyReply}
        prompt="Summarise Tanzanian gold royalties"
      />,
    )
    expect(screen.queryByRole('figure')).not.toBeInTheDocument()
  })

  it('renders labels + series payloads even when type or title is omitted (fenced json, unlabeled fence, or standalone JSON) without falling through to a dark code block', () => {
    const fencedJsonNoType = [
      '```json',
      '{',
      '  "xLabel": "Year",',
      '  "yLabel": "Kilograms (kg)",',
      '  "labels": ["2019", "2020", "2021", "2022"],',
      '  "series": [',
      '    {"name": "Gold", "values": [48200, 51400, 55800, 58100]},',
      '    {"name": "Tanzanite", "values": [2400, 2900, 3100, 3600]},',
      '  ]',
      '}',
      '```',
    ].join('\n')

    const { container } = render(<StructuredReply text={fencedJsonNoType} />)

    const fig = screen.getByRole('figure', {
      name: 'Chart: Gold and Tanzanite',
    })
    expect(fig).toBeInTheDocument()
    expect(fig.closest('pre')).toBeNull()
    expect(fig.closest('code')).toBeNull()
    expect(container.querySelectorAll('pre')).toHaveLength(0)

    // Extracts unit from yLabel ("Kilograms (kg)" -> "kg") and displays axis labels + legend
    expect(screen.getByText('Year')).toBeInTheDocument()
    expect(screen.getByText('Kilograms (kg)')).toBeInTheDocument()
    expect(screen.getByText('Gold')).toBeInTheDocument()
    expect(screen.getByText('Tanzanite')).toBeInTheDocument()
    expect(screen.getByText('Unit: kg')).toBeInTheDocument()

    // Explicit responsive plot container height is applied
    const plotContainer = fig.querySelector('svg')?.parentElement
    expect(plotContainer?.className).toContain('h-64')
    expect(plotContainer?.className).toContain('sm:h-72')
    expect(plotContainer?.className).toContain('w-full')
  })
})
