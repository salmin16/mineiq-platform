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
import { AppLayout } from '@/routes/app'
import { Route as WorkspaceRoute } from '@/routes/app.workspace'

function renderAppWorkspace(initialEntry = '/app/workspace') {
  const rootRoute = createRootRoute()
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/app',
    component: AppLayout,
  })
  const workspaceRoute = createRoute({
    getParentRoute: () => appRoute,
    path: '/workspace',
    validateSearch: WorkspaceRoute.options.validateSearch,
    component: WorkspaceRoute.options.component,
  })
  const envPaths = [
    '/academy',
    '/engineering',
    '/consultancy',
    '/data',
    '/research',
    '/industry',
    '/roadmap',
  ] as const
  const stubRoutes = envPaths.map((p) =>
    createRoute({
      getParentRoute: () => appRoute,
      path: p,
      component: () => <div>{p}</div>,
    }),
  )
  const indexRoute = createRoute({
    getParentRoute: () => appRoute,
    path: '/',
    component: () => <div>Overview</div>,
  })

  const routeTree = rootRoute.addChildren([
    appRoute.addChildren([indexRoute, workspaceRoute, ...stubRoutes]),
  ])
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('Executive app shell and Intelligence Workspace', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
  })

  it('renders New chat, collapsible Environments (collapsed by default) and Recents in the left rail', async () => {
    const user = userEvent.setup()
    renderAppWorkspace()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Intelligence Workspace' }),
      ).toBeInTheDocument()
    })

    const sidebar = screen.getByLabelText('Workspace sidebar')

    // Section 1: New chat button in left rail (no redundant History button in main canvas)
    expect(
      within(sidebar).getByRole('button', { name: /New chat/i }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /History \(/i }),
    ).not.toBeInTheDocument()

    // Section 2: Environments accordion starts collapsed and expands to show all 6 in order
    const envToggle = within(sidebar).getByRole('button', {
      name: /Environments/i,
    })
    expect(envToggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(envToggle)
    expect(envToggle).toHaveAttribute('aria-expanded', 'true')

    const envList = within(sidebar)
      .getAllByRole('link')
      .map((el) => el.textContent?.trim())
      .filter((t) =>
        [
          'Academy',
          'Engineering',
          'Consultancy',
          'Data Intelligence',
          'Research',
          'Industry Intelligence',
        ].includes(t ?? ''),
      )
    expect(envList).toEqual([
      'Academy',
      'Engineering',
      'Consultancy',
      'Data Intelligence',
      'Research',
      'Industry Intelligence',
    ])

    // Section 3: Recents empty state
    expect(within(sidebar).getByText('Recents')).toBeInTheDocument()
    expect(within(sidebar).getByText(/No recent chats yet/i)).toBeInTheDocument()

    // Context popover beside Attach works cleanly
    await user.click(screen.getByRole('button', { name: /Context/i }))
    await user.selectOptions(screen.getByLabelText('Project'), 'kilima-ug')
    await user.selectOptions(
      screen.getByLabelText('Experience level'),
      'Advanced',
    )
    await user.click(screen.getByRole('button', { name: 'Done' }))

    expect(screen.getByRole('button', { name: 'Tanzania' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument()
  })

  it('appends multi-turn follow-ups, populates Recents in the sidebar, supports New chat and Export dropdown', async () => {
    const user = userEvent.setup()
    const replyTurn1 = [
      '## Blast Assessment',
      '',
      'Review **burden geometry** and hole diameter before adjusting charge.',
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

    renderAppWorkspace(
      '/app/workspace?q=What%20powder%20factor%20should%20I%20expect%20for%20102%20mm%20holes%20in%20hard%20granite%3F',
    )

    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
    })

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

    // Click follow-up chip -> appends turn 2 chronologically with history payload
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

    // Sidebar Recents shows saved conversation; clicking New chat resets canvas without deleting it
    const sidebar = screen.getByLabelText('Workspace sidebar')
    expect(
      within(sidebar).getByRole('button', {
        name: /^What powder factor should I expect/i,
      }),
    ).toBeInTheDocument()

    await user.click(
      within(sidebar).getByRole('button', { name: /New chat/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Intelligence Workspace' }),
      ).toBeInTheDocument()
    })
    expect(screen.queryByText('Blast Assessment')).not.toBeInTheDocument()

    // Clicking saved item in Recents restores the multi-turn thread
    await user.click(
      within(sidebar).getByRole('button', {
        name: /^What powder factor should I expect/i,
      }),
    )
    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
      expect(screen.getByText('Key Takeaways')).toBeInTheDocument()
    })

    // Deleting from Recents clears it cleanly
    await user.click(
      within(sidebar).getByRole('button', { name: /Delete chat:/i }),
    )
    await waitFor(() => {
      expect(
        within(sidebar).getByText(/No recent chats yet/i),
      ).toBeInTheDocument()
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

    renderAppWorkspace()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Intelligence Workspace' }),
      ).toBeInTheDocument()
    })

    const fileInput = screen.getByLabelText('Upload files')
    const csvFile = new File(['hole,depth_m\nH1,12.5\nH2,13.0'], 'blast.csv', {
      type: 'text/csv',
    })
    await user.upload(fileInput, csvFile)

    await waitFor(() => {
      expect(screen.getByText('blast.csv')).toBeInTheDocument()
    })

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
  })
})
