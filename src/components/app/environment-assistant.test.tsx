import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EnvironmentAssistant } from '@/components/app/environment-assistant'

const TEST_STARTERS = [
  {
    label: 'Powder factor fundamentals',
    prompt: 'Explain bench blast powder factor.',
  },
  {
    label: 'Cut-off grade economics',
    prompt: 'Explain open-pit break-even cut-off grade.',
  },
  {
    label: 'Ventilation basics',
    prompt: 'Explain underground ventilation sizing.',
  },
] as const

describe('EnvironmentAssistant', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('submits a starter prompt to mineiq-analyse and renders headings, lists, tables and Copy', async () => {
    const user = userEvent.setup()
    const replyText = [
      '## Key Principles',
      '',
      'Powder factor relates **explosive mass** to broken rock.',
      '',
      '- Check burden and spacing geometry',
      '- Verify rock density in `t/m3`',
      '',
      '| Parameter | Typical unit |',
      '| --- | --- |',
      '| Powder factor | kg/m3 |',
      '| Burden | m |',
    ].join('\n')

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ reply: replyText }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    render(
      <EnvironmentAssistant
        environmentId="academy"
        environmentName="MINEIQ Academy"
        routeTo="/app/academy"
        specialist="Mining Education and Technical Fundamentals"
        title="Interactive Mining Tutor and Concept Synthesis"
        description="Request structured technical explanations."
        placeholder="Ask a mining question..."
        starterPrompts={TEST_STARTERS}
      />,
    )

    await user.click(
      screen.getByRole('button', { name: /Powder factor fundamentals/i }),
    )

    await waitFor(() => {
      expect(screen.getByText('Key Principles')).toBeInTheDocument()
    })

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/functions/v1/mineiq-analyse'),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(
      screen.getByText(/Check burden and spacing geometry/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByText('Powder factor')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Copy/i }))
    expect(writeText).toHaveBeenCalledWith(replyText)
  })
})
