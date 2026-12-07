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
  AUTH_SESSION_STORAGE_KEY,
  saveAuthSession,
  type AuthSession,
} from '@/lib/auth'
import {
  ACTIVE_SESSION_STORAGE_KEY,
  DEFAULT_WORKSPACE_CONTEXT,
  NEW_CHAT_COUNT_STORAGE_KEY,
  SESSIONS_STORAGE_KEY,
  saveSessions,
} from '@/lib/workspace-sessions'
import {
  SHARE_FOOTPRINT_STORAGE_KEY,
  loadShareFootprints,
} from '@/lib/workspace-share'
import { AppLayout } from '@/routes/app'
import { Route as WorkspaceRoute } from '@/routes/app.workspace'
import { Route as AuthRoute } from '@/routes/auth'

const TEST_SESSION: AuthSession = {
  access_token: 'test-access-token',
  refresh_token: 'test-refresh-token',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  token_type: 'bearer',
  user: {
    id: 'user-mwenesi',
    email: 'mwenesi@mineiq.io',
    user_metadata: {
      full_name: 'Eng. Mwenesi',
      tier: 'Member',
    },
  },
}

function renderApp(initialEntry = '/app/workspace') {
  const rootRoute = createRootRoute()
  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <div>Public Landing</div>,
  })
  const authRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/auth',
    validateSearch: AuthRoute.options.validateSearch,
    component: AuthRoute.options.component,
  })
  const privacyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/privacy',
    component: () => <div>Privacy</div>,
  })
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
    component: () => <div>Workspace Home</div>,
  })

  const routeTree = rootRoute.addChildren([
    homeRoute,
    authRoute,
    privacyRoute,
    appRoute.addChildren([indexRoute, workspaceRoute, ...stubRoutes]),
  ])
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  return render(<RouterProvider router={router} />)
}

describe('Auth guard, minimalist auth views, Recents actions and adaptive Intelligence Workspace', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
    window.sessionStorage.removeItem(NEW_CHAT_COUNT_STORAGE_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
    window.sessionStorage.removeItem(NEW_CHAT_COUNT_STORAGE_KEY)
  })

  it('redirects unauthenticated visitors to minimalist /auth with clean neutral placeholders', async () => {
    const user = userEvent.setup()
    renderApp('/app/workspace')

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Sign in to MINEIQ' }),
      ).toBeInTheDocument()
    })
    expect(screen.getByPlaceholderText('name@example.com')).toBeInTheDocument()
    expect(
      screen.queryByText(/Continue directly to your Intelligence Workspace/i),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText('Workspace sidebar'),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Sign up' }))
    expect(
      screen.getByRole('heading', { name: 'Create your MINEIQ account' }),
    ).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Your full name')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('name@example.com')).toBeInTheDocument()
  })

  it('greets signed-in user personally, excludes Overview and footer clutter from sidebar and shows bottom-left profile', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)
    renderApp('/app/workspace')

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
      ).toBeInTheDocument()
    })

    const sidebar = screen.getByLabelText('Workspace sidebar')

    expect(
      within(sidebar).getByRole('button', { name: /New chat/i }),
    ).toBeInTheDocument()
    // Overview and footprints/roadmap utility footer links are removed from navigation rail
    expect(
      within(sidebar).queryByRole('link', { name: /Overview/i }),
    ).not.toBeInTheDocument()
    expect(
      within(sidebar).queryByRole('link', { name: /Roadmap/i }),
    ).not.toBeInTheDocument()
    expect(within(sidebar).queryByText(/footprint/i)).not.toBeInTheDocument()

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

    const profileRegion = within(sidebar).getByLabelText('User profile')
    expect(within(profileRegion).getByText('Eng. Mwenesi')).toBeInTheDocument()
    expect(
      within(profileRegion).getByText('mwenesi@mineiq.io'),
    ).toBeInTheDocument()

    await user.click(
      within(profileRegion).getByRole('button', { name: /Sign out/i }),
    )
    await waitFor(() => {
      expect(screen.getByText('Public Landing')).toBeInTheDocument()
    })
    expect(window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull()
  })

  it('supports Share, Pin, Rename and Delete actions on Recents with pinned-first ordering and sanitized share modal', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    saveSessions([
      {
        id: 'sess-newer',
        title: 'Ventilation fan duty check',
        createdAt: 1_700_000_002_000,
        updatedAt: 1_700_000_002_000,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'Check fan duty',
            timestamp: 1_700_000_002_000,
          },
          {
            id: 'm2',
            role: 'assistant',
            content: 'Airflow duty summary',
            timestamp: 1_700_000_002_100,
          },
        ],
      },
      {
        id: 'sess-older',
        title: 'Bench blasting review',
        createdAt: 1_700_000_001_000,
        updatedAt: 1_700_000_001_000,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [
          {
            id: 'm3',
            role: 'user',
            content:
              'Check burden with Bearer secret_token_abcdef1234567890 in granite',
            timestamp: 1_700_000_001_000,
          },
          {
            id: 'm4',
            role: 'assistant',
            content: 'Target burden 3.0 m and spacing 3.6 m.',
            timestamp: 1_700_000_001_100,
          },
        ],
      },
    ])

    renderApp('/app/workspace')

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
      ).toBeInTheDocument()
    })

    const sidebar = screen.getByLabelText('Workspace sidebar')
    const listBefore = within(sidebar).getByRole('list', {
      name: 'Recent conversations',
    })
    const titlesBefore = within(listBefore)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.trim())
    expect(titlesBefore[0]).toContain('Ventilation fan duty check')
    expect(titlesBefore[1]).toContain('Bench blasting review')

    // Pin the older session — it should move cleanly to the top
    await user.click(
      within(sidebar).getByRole('button', {
        name: 'Chat actions for Bench blasting review',
      }),
    )
    await user.click(await screen.findByRole('menuitem', { name: /^Pin$/i }))

    await waitFor(() => {
      const titlesAfterPin = within(listBefore)
        .getAllByRole('listitem')
        .map((li) => li.textContent?.trim())
      expect(titlesAfterPin[0]).toContain('Bench blasting review')
    })

    // Rename inline
    await user.click(
      within(sidebar).getByRole('button', {
        name: 'Chat actions for Bench blasting review',
      }),
    )
    await user.click(await screen.findByRole('menuitem', { name: /^Rename$/i }))

    const renameInput = within(sidebar).getByLabelText('Rename conversation')
    await user.clear(renameInput)
    await user.type(renameInput, 'Granite bench blast study{Enter}')

    await waitFor(() => {
      expect(
        within(sidebar).getByRole('button', {
          name: /^Granite bench blast study$/i,
        }),
      ).toBeInTheDocument()
    })

    // Share opens sanitized desktop share dialog and logs non-sensitive footprint
    await user.click(
      within(sidebar).getByRole('button', {
        name: 'Chat actions for Granite bench blast study',
      }),
    )
    await user.click(await screen.findByRole('menuitem', { name: /^Share$/i }))

    const preview = await screen.findByLabelText('Sanitized share preview')
    expect(preview.textContent).toContain('Target burden 3.0 m')
    expect(preview.textContent).not.toContain('secret_token_abcdef1234567890')

    await user.click(screen.getByRole('button', { name: /Copy text/i }))
    expect(writeText).toHaveBeenCalledTimes(1)
    const footprints = loadShareFootprints()
    expect(footprints).toHaveLength(1)
    expect(footprints[0].method).toBe('clipboard')
    expect(footprints[0].scope).toBe('full-sanitized')

    await user.keyboard('{Escape}')

    // Delete chat
    await user.click(
      within(sidebar).getByRole('button', {
        name: 'Chat actions for Ventilation fan duty check',
      }),
    )
    await user.click(await screen.findByRole('menuitem', { name: /^Delete$/i }))

    await waitFor(() => {
      expect(
        within(sidebar).queryByText('Ventilation fan duty check'),
      ).not.toBeInTheDocument()
    })
  })

  it('sends adaptive userMemory, renders server-generated follow-up chips and supports Swahili language matching', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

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
      '## Tathmini ya Ulipuaji\n\n- Kagua vipimo vya burden na spacing kabla ya kubadilisha baruti.'

    let callCount = 0
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      callCount += 1
      if (callCount === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              reply: replyTurn1,
              followUps: [
                'Compare ANFO and emulsion powder factor in 102 mm granite holes',
                'Check bench stemming height and flyrock risk controls',
                'Estimate fragmentation P80 from Kuz-Ram inputs',
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      return Promise.resolve(
        new Response(JSON.stringify({ reply: replyTurn2 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    })

    renderApp(
      '/app/workspace?q=What%20powder%20factor%20should%20I%20expect%20for%20102%20mm%20holes%20in%20hard%20granite%3F',
    )

    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
    })

    // First call sent adaptive userMemory
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(firstBody.userMemory.preferredLanguage).toBe('English')
    expect(firstBody.userMemory.recurringInterests).toContain(
      'Drilling and blasting',
    )

    // Dynamic server-generated follow-up chip is rendered
    const smartChip = screen.getByRole('button', {
      name: /Compare ANFO and emulsion powder factor in 102 mm granite holes/i,
    })
    expect(smartChip).toBeInTheDocument()

    // Send a Swahili follow-up prompt directly
    await user.type(
      screen.getByLabelText('Your question or operational problem'),
      'Tafadhali nieleze kwa Kiswahili jinsi ya kuboresha ulipuaji wa mwamba huu',
    )
    await user.click(screen.getByRole('button', { name: /Analyse prompt/i }))

    await waitFor(() => {
      expect(screen.getByText('Tathmini ya Ulipuaji')).toBeInTheDocument()
    })

    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
    expect(secondBody.history).toHaveLength(2)
    expect(secondBody.userMemory.preferredLanguage).toBe('Swahili')
    expect(secondBody.userMemory.languageCode).toBe('sw')

    // Fallback follow-up chips match Swahili language
    expect(
      screen.getByRole('button', { name: /burden, spacing na powder factor/i }),
    ).toBeInTheDocument()
  })

  it('supports multimodal file attachments and AI image generation mode with Download PNG', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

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

    renderApp('/app/workspace')

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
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
