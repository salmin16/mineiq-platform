import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Route as WorkspaceRoute } from '@/routes/app.workspace'

function renderWorkspace(initialEntry = '/app/workspace') {
  const rootRoute = createRootRoute()
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/app',
  })
  const workspaceRoute = createRoute({
    getParentRoute: () => appRoute,
    path: '/workspace',
    validateSearch: WorkspaceRoute.options.validateSearch,
    component: WorkspaceRoute.options.component,
  })
  const routeTree = rootRoute.addChildren([
    appRoute.addChildren([workspaceRoute]),
  ])
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('Intelligence Workspace redesign', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('opens the Context popover beside Attach, applies badges and closes cleanly', async () => {
    const user = userEvent.setup()
    renderWorkspace()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Intelligence Workspace' }),
      ).toBeInTheDocument()
    })

    // Right sidebar context fieldset is not exposed in idle state
    expect(screen.queryByLabelText('Environment')).not.toBeInTheDocument()

    // Context trigger sits right beside Attach
    const contextBtn = screen.getByRole('button', { name: /Context/i })
    await user.click(contextBtn)

    await user.selectOptions(screen.getByLabelText('Project'), 'kilima-ug')
    await user.selectOptions(
      screen.getByLabelText('Experience level'),
      'Advanced',
    )
    await user.click(screen.getByRole('button', { name: 'Done' }))

    // Popover closes and compact badges appear in composer bar
    await waitFor(() => {
      expect(screen.queryByLabelText('Project')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Tanzania' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument()
  })

  it('silently sends intake metadata, hides diagnostic boxes and renders structured synthesis', async () => {
    const user = userEvent.setup()
    const replyMarkdown = [
      '## Blast Assessment',
      '',
      'Review **burden geometry** and hole diameter before adjusting charge.',
      '',
      '- Measure actual burden on the front row',
      '- Verify rock density in `t/m3`',
      '',
      '| Parameter | Target |',
      '| --- | --- |',
      '| Powder factor | 0.65 kg/m3 |',
    ].join('\n')

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ reply: replyMarkdown }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    renderWorkspace(
      '/app/workspace?q=What%20powder%20factor%20should%20I%20expect%20for%20102%20mm%20holes%20in%20hard%20granite%3F',
    )

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'MINEIQ Intelligence Synthesis' }),
      ).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
    })

    // Verify silent intake metadata was sent to mineiq-analyse
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/functions/v1/mineiq-analyse')
    const sentBody = JSON.parse(String(init?.body))
    expect(sentBody.safetyCritical).toBe(true)
    expect(sentBody.specialist).toContain('Drilling and Blasting')

    // Verify old diagnostic boxes are completely gone
    expect(
      screen.queryByText(/Intake analysis · rule-based/i),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/EDSE step 3/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Related calculators/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Planned capabilities/i)).not.toBeInTheDocument()

    // Rich markdown rendered with zero raw ## or ** characters
    expect(screen.queryByText(/##/)).not.toBeInTheDocument()
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()

    // Understated safety-critical compliance note + Copy + Export (.md) + follow-up pills
    expect(
      screen.getByText(/Safety-critical discipline:/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Copy/i })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Export \(\.md\)/i }),
    ).toBeInTheDocument()

    // Clicking a follow-up pill submits a follow-up query
    const followUpButton = screen.getByRole('button', {
      name: /Summarise the core engineering takeaways in a structured table/i,
    })
    await user.click(followUpButton)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
  })
})
