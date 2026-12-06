import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ACTIVE_SESSION_STORAGE_KEY,
  SESSIONS_STORAGE_KEY,
} from '@/lib/workspace-sessions'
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

describe('Intelligence Workspace multi-turn, uploads, image mode and export', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
  })

  it('opens the Context popover beside Attach, applies badges and closes cleanly', async () => {
    const user = userEvent.setup()
    renderWorkspace()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Intelligence Workspace' }),
      ).toBeInTheDocument()
    })

    expect(screen.queryByLabelText('Environment')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Context/i }))

    await user.selectOptions(screen.getByLabelText('Project'), 'kilima-ug')
    await user.selectOptions(
      screen.getByLabelText('Experience level'),
      'Advanced',
    )
    await user.click(screen.getByRole('button', { name: 'Done' }))

    await waitFor(() => {
      expect(screen.queryByLabelText('Project')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Tanzania' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument()
  })

  it('appends multi-turn follow-ups with history payload, persists sessions, offers Export menu and supports History drawer', async () => {
    const user = userEvent.setup()
    const replyTurn1 = [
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

    const replyTurn2 =
      '## Key Takeaways\n\n- Confirm burden tolerances before changing explosive density.'

    let callCount = 0
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      callCount += 1
      const reply = callCount === 1 ? replyTurn1 : replyTurn2
      return Promise.resolve(
        new Response(JSON.stringify({ reply }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    })

    renderWorkspace(
      '/app/workspace?q=What%20powder%20factor%20should%20I%20expect%20for%20102%20mm%20holes%20in%20hard%20granite%3F',
    )

    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(firstBody.safetyCritical).toBe(true)
    expect(firstBody.specialist).toContain('Drilling and Blasting')
    expect(firstBody.mode).toBe('text')
    expect(firstBody.history).toBeUndefined()

    // Old diagnostic boxes remain completely hidden
    expect(
      screen.queryByText(/Intake analysis · rule-based/i),
    ).not.toBeInTheDocument()

    // Export dropdown offers all five formats
    await user.click(screen.getByRole('button', { name: /Export/i }))
    expect(
      await screen.findByRole('menuitem', { name: /Word \(\.docx\)/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /Excel \(\.xlsx\)/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /PDF \(\.pdf\)/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /PNG Image \(\.png\)/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /Markdown \(\.md\)/i }),
    ).toBeInTheDocument()
    await user.keyboard('{Escape}')

    // Click follow-up chip -> appends turn 2 chronologically and sends prior history
    await user.click(
      screen.getByRole('button', {
        name: /Summarise the core engineering takeaways in a structured table/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText('Key Takeaways')).toBeInTheDocument()
    })

    expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
    expect(secondBody.history).toHaveLength(2)
    expect(secondBody.history[0].role).toBe('user')
    expect(secondBody.history[1].role).toBe('assistant')

    // Persisted in localStorage
    const storedRaw = window.localStorage.getItem(SESSIONS_STORAGE_KEY)
    expect(storedRaw).toBeTruthy()
    expect(JSON.parse(storedRaw || '[]')[0].messages).toHaveLength(4)

    // Clicking "New chat" clears canvas without deleting saved chat
    await user.click(screen.getByRole('button', { name: /New chat/i }))
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Intelligence Workspace' }),
      ).toBeInTheDocument()
    })

    // History drawer shows saved session, loads it back, and supports delete
    await user.click(
      screen.getByRole('button', { name: /History \(1 saved\)/i }),
    )
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /2 turns/i }))
    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
      expect(screen.getByText('Key Takeaways')).toBeInTheDocument()
    })
  })

  it('supports multimodal file attachments and AI image generation mode with Download PNG', async () => {
    const user = userEvent.setup()
    const samplePngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            reply: 'Generated cross-section diagram of a sublevel open stope.',
            images: [{ mimeType: 'image/png', data: samplePngBase64 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    renderWorkspace()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Intelligence Workspace' }),
      ).toBeInTheDocument()
    })

    // Attach a CSV file via the file input
    const fileInput = screen.getByLabelText('Upload files')
    const csvFile = new File(['hole,depth_m\nH1,12.5\nH2,13.0'], 'blast.csv', {
      type: 'text/csv',
    })
    await user.upload(fileInput, csvFile)

    await waitFor(() => {
      expect(screen.getByText('blast.csv')).toBeInTheDocument()
    })

    // Toggle Generate image mode and submit
    await user.click(screen.getByRole('button', { name: /Generate image/i }))
    await user.type(
      screen.getByLabelText('Your question or operational problem'),
      'Sublevel open stope cross-section',
    )
    await user.click(screen.getByRole('button', { name: /Generate visual/i }))

    await waitFor(() => {
      expect(
        screen.getByAltText('MINEIQ generated engineering visual 1'),
      ).toBeInTheDocument()
    })

    expect(
      screen.getByRole('button', { name: /Download PNG/i }),
    ).toBeInTheDocument()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(sent.mode).toBe('image')
    expect(sent.attachments).toHaveLength(1)
    expect(sent.attachments[0].name).toBe('blast.csv')
    expect(sent.attachments[0].extractedText).toContain('hole')
  })
})
