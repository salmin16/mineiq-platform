import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AUTH_SESSION_STORAGE_KEY,
  saveAuthSession,
  type AuthSession,
} from '@/lib/auth'
import {
  SHARED_CHATS_STORAGE_KEY,
  SHARED_SESSION_MAP_KEY,
} from '@/lib/shared-chats'
import {
  LIBRARY_STORAGE_KEY,
  LIBRARY_USE_IN_CHAT_KEY,
  addLibraryAssets,
  getUserLibraryStorageKey,
} from '@/lib/workspace-library'
import {
  ACTIVE_SESSION_STORAGE_KEY,
  DEFAULT_WORKSPACE_CONTEXT,
  NEW_CHAT_COUNT_STORAGE_KEY,
  SESSIONS_STORAGE_KEY,
  getUserSessionsStorageKey,
  saveSessions,
} from '@/lib/workspace-sessions'
import {
  SHARE_FOOTPRINT_STORAGE_KEY,
  loadShareFootprints,
} from '@/lib/workspace-share'
import { AppLayout } from '@/routes/app'
import { Route as LibraryRoute } from '@/routes/app.library'
import { Route as WorkspaceRoute } from '@/routes/app.workspace'
import { Route as AuthRoute } from '@/routes/auth'
import { Route as IndexRoute } from '@/routes/index'
import { Route as ShareRoute } from '@/routes/share.$token'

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
    beforeLoad: IndexRoute.options.beforeLoad,
    component: IndexRoute.options.component,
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
  const shareRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/share/$token',
    component: ShareRoute.options.component,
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
  const libraryRoute = createRoute({
    getParentRoute: () => appRoute,
    path: '/library',
    component: LibraryRoute.options.component,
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
    shareRoute,
    appRoute.addChildren([indexRoute, workspaceRoute, libraryRoute, ...stubRoutes]),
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
    window.localStorage.removeItem(getUserSessionsStorageKey(TEST_SESSION.user.id))
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
    window.localStorage.removeItem(SHARED_CHATS_STORAGE_KEY)
    window.localStorage.removeItem(SHARED_SESSION_MAP_KEY)
    window.localStorage.removeItem(LIBRARY_STORAGE_KEY)
    window.localStorage.removeItem(getUserLibraryStorageKey(TEST_SESSION.user.id))
    window.sessionStorage.removeItem(LIBRARY_USE_IN_CHAT_KEY)
    window.sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.sessionStorage.removeItem(NEW_CHAT_COUNT_STORAGE_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(getUserSessionsStorageKey(TEST_SESSION.user.id))
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(SHARE_FOOTPRINT_STORAGE_KEY)
    window.localStorage.removeItem(SHARED_CHATS_STORAGE_KEY)
    window.localStorage.removeItem(SHARED_SESSION_MAP_KEY)
    window.localStorage.removeItem(LIBRARY_STORAGE_KEY)
    window.localStorage.removeItem(getUserLibraryStorageKey(TEST_SESSION.user.id))
    window.sessionStorage.removeItem(LIBRARY_USE_IN_CHAT_KEY)
    window.sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.sessionStorage.removeItem(NEW_CHAT_COUNT_STORAGE_KEY)
  })

  it('shows public landing at / for guests and redirects signed-in users directly to fresh /app/workspace while tracking active chat in sessionStorage', async () => {
    const user = userEvent.setup()

    // Guest visiting / sees the public welcoming landing screen with Sign up / Sign in
    const { unmount: unmountGuest } = renderApp('/')
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: /The intelligence behind better mining decisions/i,
        }),
      ).toBeInTheDocument()
    })
    expect(
      screen.getAllByRole('link', { name: /Sign up \/ Sign in/i }).length,
    ).toBeGreaterThan(0)
    unmountGuest()

    // Signed-in user with saved chats in localStorage (and even a stale legacy localStorage active key)
    // opens / and lands directly on the fresh welcoming workspace without auto-opening old chats
    saveAuthSession(TEST_SESSION)
    saveSessions([
      {
        id: 'sess-saved-1',
        title: 'Saved haulage audit',
        createdAt: 1_700_000_001_000,
        updatedAt: 1_700_000_001_000,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'Check haulage cycle',
            timestamp: 1_700_000_001_000,
          },
          {
            id: 'm2',
            role: 'assistant',
            content: 'Haulage bottleneck analysis ready.',
            timestamp: 1_700_000_001_100,
          },
        ],
      },
    ])
    window.localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, 'sess-saved-1')

    const { unmount: unmountFirstVisit } = renderApp('/')
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
      ).toBeInTheDocument()
    })
    // Saved chat stays in Recents, not auto-opened
    expect(
      screen.queryByText('Haulage bottleneck analysis ready.'),
    ).not.toBeInTheDocument()
    const sidebar = screen.getByLabelText('Workspace sidebar')
    await user.click(
      within(sidebar).getByRole('button', { name: /^Saved haulage audit$/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByText('Haulage bottleneck analysis ready.'),
      ).toBeInTheDocument()
    })
    // Active chat ID is persisted in sessionStorage (and removed from localStorage)
    expect(window.sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)).toBe(
      'sess-saved-1',
    )
    expect(window.localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)).toBeNull()
    unmountFirstVisit()

    // Same-tab refresh keeps the selected chat open
    const { unmount: unmountRefresh } = renderApp('/app/workspace')
    await waitFor(() => {
      expect(
        screen.getByText('Haulage bottleneck analysis ready.'),
      ).toBeInTheDocument()
    })
    unmountRefresh()

    // Returning in a fresh browser tab (empty sessionStorage) opens on the clean welcome screen
    window.sessionStorage.clear()
    renderApp('/')
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
      ).toBeInTheDocument()
    })
    expect(
      screen.queryByText('Haulage bottleneck analysis ready.'),
    ).not.toBeInTheDocument()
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
      expect(
        screen.getByRole('heading', {
          name: /The intelligence behind better mining decisions/i,
        }),
      ).toBeInTheDocument()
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

    // Share opens Shareable public link modal with preview, Copy link, social buttons and Revoke link
    await user.click(
      within(sidebar).getByRole('button', {
        name: 'Chat actions for Granite bench blast study',
      }),
    )
    await user.click(await screen.findByRole('menuitem', { name: /^Share$/i }))

    expect(
      await screen.findByRole('heading', { name: 'Shareable public link' }),
    ).toBeInTheDocument()
    const urlInput = screen.getByLabelText(
      'Shareable public link URL',
    ) as HTMLInputElement
    expect(urlInput.value).toMatch(/\/share\/[A-Za-z0-9_-]{24,}$/)
    expect(
      screen.getByText(
        /Public links can be reshared\. Share responsibly, revoke anytime\./i,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Share on LinkedIn' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Share on Facebook' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Share on X' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Share on Threads' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Share on Reddit' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Copy link/i }))
    expect(writeText).toHaveBeenCalledWith(urlInput.value)
    const footprints = loadShareFootprints()
    expect(footprints.some((f) => f.method === 'clipboard')).toBe(true)

    const tokenMatch = /\/share\/([A-Za-z0-9_-]+)$/.exec(urlInput.value)
    expect(tokenMatch).not.toBeNull()
    const sharedPath = `/share/${tokenMatch![1]}`

    // Open public read-only view and verify sanitized conversation renders safely
    const { unmount: unmountShared } = renderApp(sharedPath)
    await waitFor(() => {
      expect(
        screen.getByText('Target burden 3.0 m and spacing 3.6 m.'),
      ).toBeInTheDocument()
    })
    expect(
      screen.queryByText(/secret_token_abcdef1234567890/),
    ).not.toBeInTheDocument()
    unmountShared()

    // Revoke link and verify public view now enforces revocation
    await user.click(screen.getByRole('button', { name: /Revoke link/i }))
    await waitFor(() => {
      expect(screen.getByText('Public link revoked')).toBeInTheDocument()
    })

    const { unmount: unmountRevoked } = renderApp(sharedPath)
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: 'This public link has been revoked',
        }),
      ).toBeInTheDocument()
    })
    unmountRevoked()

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

  it('supports multimodal file attachments and keeps + tools menu focused on Attach and Context without Generate image', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            reply:
              '## Pit Wall Inspection\n\nUploaded blast CSV and pit wall image reviewed cleanly.',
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

    expect(
      screen.getByPlaceholderText('Ask MINEIQ'),
    ).toBeInTheDocument()

    // Open collapsible + workspace tools menu ("Add files and more") to configure Context and Generate image
    const toolsTrigger = screen.getByRole('button', {
      name: 'Add files and more',
    })
    expect(toolsTrigger).toHaveAttribute('title', 'Add files and more')
    await user.click(toolsTrigger)
    await user.click(await screen.findByRole('menuitem', { name: /Context/i }))
    await user.selectOptions(screen.getByLabelText('Project'), 'kilima-ug')
    await user.selectOptions(
      screen.getByLabelText('Experience level'),
      'Advanced',
    )
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('button', { name: 'Tanzania' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument()

    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:http://localhost/pit-wall-preview')
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {})

    const fileInput = screen.getByLabelText('Upload files')
    const csvFile = new File(['hole,depth_m\nH1,12.5\nH2,13.0'], 'blast.csv', {
      type: 'text/csv',
    })
    const imgFile = new File(
      [new Uint8Array([137, 80, 78, 71])],
      'pit-wall.png',
      { type: 'image/png' },
    )
    await user.upload(fileInput, [csvFile, imgFile])

    await waitFor(() => {
      expect(screen.getByText('blast.csv')).toBeInTheDocument()
      expect(screen.getByText('CSV')).toBeInTheDocument()
      expect(screen.getByAltText('pit-wall.png')).toHaveAttribute(
        'src',
        'blob:http://localhost/pit-wall-preview',
      )
    })
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)

    // Verify + tools menu shows ONLY Attach (Files) and Context (no Generate image)
    await user.click(
      screen.getByRole('button', { name: 'Add files and more' }),
    )
    expect(
      await screen.findByRole('menuitem', { name: /Attach/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /Context/i }),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Generate image/i),
    ).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.type(
      screen.getByLabelText('Your question or operational problem'),
      'Inspect pit wall and blast CSV',
    )
    await user.click(screen.getByRole('button', { name: /Analyse prompt/i }))

    await waitFor(() => {
      expect(screen.getByText('Pit Wall Inspection')).toBeInTheDocument()
    })

    // Blob preview URL was revoked on submit while submitted message keeps clean thumbnail
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith(
      'blob:http://localhost/pit-wall-preview',
    )
    expect(screen.getByAltText('pit-wall.png')).toHaveAttribute(
      'src',
      expect.stringMatching(/^data:image\/png;base64,/),
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(sent.mode).toBe('text')
    expect(sent.attachments).toHaveLength(2)
    expect(sent.attachments[0].name).toBe('blast.csv')
    expect(sent.attachments[1].name).toBe('pit-wall.png')
  })

  it('allows copying and editing user questions inline with truncation and fresh regeneration', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    saveSessions([
      {
        id: 'sess-edit-1',
        title: 'Initial powder factor question',
        createdAt: 1_700_000_001_000,
        updatedAt: 1_700_000_002_000,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'Initial powder factor question',
            timestamp: 1_700_000_001_000,
          },
          {
            id: 'a1',
            role: 'assistant',
            content: 'Old synthesis for turn 1.',
            timestamp: 1_700_000_001_100,
          },
          {
            id: 'u2',
            role: 'user',
            content: 'Outdated follow-up turn 2',
            timestamp: 1_700_000_002_000,
          },
          {
            id: 'a2',
            role: 'assistant',
            content: 'Outdated synthesis for turn 2.',
            timestamp: 1_700_000_002_100,
          },
        ],
      },
    ])
    window.sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, 'sess-edit-1')

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          reply: 'Fresh regenerated synthesis for 115 mm emulsion holes.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    renderApp('/app/workspace')

    await waitFor(() => {
      expect(screen.getByText('Old synthesis for turn 1.')).toBeInTheDocument()
      expect(
        screen.getByText('Outdated synthesis for turn 2.'),
      ).toBeInTheDocument()
    })

    // Copy the first user question
    const copyButtons = screen.getAllByRole('button', { name: 'Copy question' })
    await user.click(copyButtons[0])
    expect(writeText).toHaveBeenCalledWith('Initial powder factor question')

    // Edit the first user question and click Save and regenerate
    const editButtons = screen.getAllByRole('button', { name: 'Edit question' })
    await user.click(editButtons[0])

    const editor = screen.getByLabelText('Edit your question')
    await user.clear(editor)
    await user.type(editor, 'Updated powder factor for 115 mm emulsion holes')
    await user.click(
      screen.getByRole('button', { name: /Save and regenerate/i }),
    )

    await waitFor(() => {
      expect(
        screen.getByText(
          'Fresh regenerated synthesis for 115 mm emulsion holes.',
        ),
      ).toBeInTheDocument()
    })

    // Outdated turns after turn 1 were truncated and new question is shown in the thread
    const thread = screen.getByLabelText('Conversation thread')
    expect(
      within(thread).getByText('Updated powder factor for 115 mm emulsion holes'),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Old synthesis for turn 1.'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText('Outdated synthesis for turn 2.'),
    ).not.toBeInTheDocument()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(sent.prompt).toBe('Updated powder factor for 115 mm emulsion holes')
    expect(sent.history).toBeUndefined()

    // Persisted updated session in user-scoped localStorage contains only the edited turn + fresh reply
    const stored = JSON.parse(
      window.localStorage.getItem(
        getUserSessionsStorageKey(TEST_SESSION.user.id),
      ) || '[]',
    )
    expect(stored[0].messages).toHaveLength(2)
    expect(stored[0].messages[0].content).toBe(
      'Updated powder factor for 115 mm emulsion holes',
    )
  })

  it('shows floating scroll-to-bottom button when scrolled up in active chat, renders compact composer and filters Recents via top-bar search', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    saveSessions([
      {
        id: 'sess-en-1',
        title: 'Bench fragmentation study',
        createdAt: 1_700_000_002_000,
        updatedAt: 1_700_000_002_000,
        pinned: true,
        pinnedAt: 1_700_000_002_500,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'How do we tune burden and spacing in granite?',
            timestamp: 1_700_000_002_000,
          },
          {
            id: 'm2',
            role: 'assistant',
            content: 'Use Kuz-Ram P80 checks and verify subdrill.',
            timestamp: 1_700_000_002_100,
          },
        ],
      },
      {
        id: 'sess-sw-2',
        title: 'Tathmini ya uchenjuaji dhahabu',
        createdAt: 1_700_000_001_000,
        updatedAt: 1_700_000_001_000,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [
          {
            id: 'm3',
            role: 'user',
            content: 'Tafadhali chambua mchakato wa CIL kwa dhahabu Geita',
            timestamp: 1_700_000_001_000,
          },
          {
            id: 'm4',
            role: 'assistant',
            content: 'Kagua ukubwa wa kusaga P80 na kiwango cha cyanide.',
            timestamp: 1_700_000_001_100,
          },
        ],
      },
    ])
    window.sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, 'sess-en-1')

    renderApp('/app/workspace')

    await waitFor(() => {
      expect(
        screen.getByText('Use Kuz-Ram P80 checks and verify subdrill.'),
      ).toBeInTheDocument()
    })

    // Active chat uses compact low-profile single-row composer with Ask MINEIQ placeholder
    const composerInput = screen.getByPlaceholderText(
      'Ask MINEIQ',
    ) as HTMLTextAreaElement
    expect(composerInput.rows).toBe(1)

    // Floating scroll-to-bottom button appears when scrolled up > 120px and smooth-scrolls on click
    const thread = screen.getByLabelText('Conversation thread')
    const scrollToMock = vi.fn()
    Object.defineProperty(thread, 'scrollHeight', {
      value: 1400,
      configurable: true,
    })
    Object.defineProperty(thread, 'clientHeight', {
      value: 500,
      configurable: true,
    })
    Object.defineProperty(thread, 'scrollTop', {
      value: 200,
      writable: true,
      configurable: true,
    })
    Object.defineProperty(thread, 'scrollTo', {
      value: scrollToMock,
      configurable: true,
    })

    expect(
      screen.queryByRole('button', { name: 'Scroll to latest message' }),
    ).not.toBeInTheDocument()

    fireEvent.scroll(thread)

    const scrollBtn = await screen.findByRole('button', {
      name: 'Scroll to latest message',
    })
    expect(scrollBtn).toBeInTheDocument()

    await user.click(scrollBtn)
    await waitFor(() => {
      expect(scrollToMock).toHaveBeenCalledWith({
        top: 1400,
        behavior: 'smooth',
      })
    })

    // Once scrolled back to the bottom, the button hides cleanly
    Object.defineProperty(thread, 'scrollTop', {
      value: 900,
      writable: true,
      configurable: true,
    })
    fireEvent.scroll(thread)
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Scroll to latest message' }),
      ).not.toBeInTheDocument()
    })

    // Top-bar Search and Close sidebar buttons beside logo with tooltips and toggle behavior
    const sidebar = screen.getByLabelText('Workspace sidebar')
    const closeSidebarBtn = within(sidebar).getByRole('button', {
      name: 'Close sidebar',
    })
    expect(closeSidebarBtn).toHaveAttribute('title', 'Close sidebar')
    await user.click(closeSidebarBtn)

    // Reopen desktop sidebar from the workspace header
    const openSidebarButtons = screen.getAllByRole('button', {
      name: 'Open sidebar',
    })
    const desktopReopenBtn = openSidebarButtons.find(
      (btn) => !btn.hasAttribute('aria-haspopup'),
    )
    expect(desktopReopenBtn).toBeDefined()
    expect(desktopReopenBtn).toHaveAttribute('title', 'Open sidebar')
    await user.click(desktopReopenBtn!)

    const searchBtn = within(sidebar).getByRole('button', { name: 'Search' })
    expect(searchBtn).toHaveAttribute('title', 'Search')
    await user.click(searchBtn)
    const searchInput = within(sidebar).getByLabelText('Filter recent chats')

    // Match inside Swahili message body ("Geita")
    await user.type(searchInput, 'Geita')
    expect(
      within(sidebar).getByRole('button', {
        name: /^Tathmini ya uchenjuaji dhahabu$/i,
      }),
    ).toBeInTheDocument()
    expect(
      within(sidebar).queryByRole('button', {
        name: /^Bench fragmentation study$/i,
      }),
    ).not.toBeInTheDocument()

    // Non-matching query displays concise no-matches state
    await user.clear(searchInput)
    await user.type(searchInput, 'xyznonexistent')
    expect(
      within(sidebar).getByText('No matching chats found'),
    ).toBeInTheDocument()

    // Escape clears search filter and restores full pinned-first list
    await user.keyboard('{Escape}')
    expect(
      within(sidebar).getByRole('button', {
        name: /^Bench fragmentation study$/i,
      }),
    ).toBeInTheDocument()
    expect(
      within(sidebar).getByRole('button', {
        name: /^Tathmini ya uchenjuaji dhahabu$/i,
      }),
    ).toBeInTheDocument()

    // Filter again and click match to open Swahili conversation
    await user.type(searchInput, 'uchenjuaji')
    await user.click(
      within(sidebar).getByRole('button', {
        name: /^Tathmini ya uchenjuaji dhahabu$/i,
      }),
    )
    await waitFor(() => {
      expect(
        screen.getByText('Kagua ukubwa wa kusaga P80 na kiwango cha cyanide.'),
      ).toBeInTheDocument()
    })
  })

  it('supports Voice input dictation appending to draft and Listen read-aloud toggling on assistant replies', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    saveSessions([
      {
        id: 'sess-voice-1',
        title: 'Bench blast voice test',
        createdAt: 1_700_000_001_000,
        updatedAt: 1_700_000_001_000,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [
          {
            id: 'v-u1',
            role: 'user',
            content: 'Check powder factor in granite',
            timestamp: 1_700_000_001_000,
          },
          {
            id: 'v-a1',
            role: 'assistant',
            content: '## Blast Guidance\n\nTarget **0.65 kg/m3** for granite.',
            timestamp: 1_700_000_001_100,
          },
        ],
      },
    ])
    window.sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, 'sess-voice-1')

    // Mock SpeechSynthesis & SpeechSynthesisUtterance
    const speakMock = vi.fn()
    const cancelMock = vi.fn()
    const getVoicesMock = vi.fn().mockReturnValue([
      { lang: 'en-US', name: 'English US' },
    ])
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak: speakMock,
        cancel: cancelMock,
        getVoices: getVoicesMock,
      },
      configurable: true,
    })

    class MockUtterance {
      text: string
      lang = ''
      rate = 1
      voice: SpeechSynthesisVoice | null = null
      onstart: (() => void) | null = null
      onend: (() => void) | null = null
      onerror: (() => void) | null = null
      constructor(text: string) {
        this.text = text
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance)

    // Mock SpeechRecognition
    let activeRecognition: {
      lang: string
      onstart: (() => void) | null
      onresult: ((e: unknown) => void) | null
      onend: (() => void) | null
      stop: ReturnType<typeof vi.fn>
    } | null = null

    class MockSpeechRecognition {
      lang = ''
      continuous = false
      interimResults = false
      onstart: (() => void) | null = null
      onend: (() => void) | null = null
      onresult: ((e: unknown) => void) | null = null
      onerror: ((e: unknown) => void) | null = null
      stop = vi.fn(() => {
        this.onend?.()
      })
      abort = vi.fn()
      start = vi.fn(() => {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        activeRecognition = this
        this.onstart?.()
      })
    }
    Object.defineProperty(window, 'SpeechRecognition', {
      value: MockSpeechRecognition,
      configurable: true,
    })

    renderApp('/app/workspace')

    await waitFor(() => {
      expect(screen.getByText('Blast Guidance')).toBeInTheDocument()
    })

    // Type initial draft, then dictate via Voice input and verify text appends without overwriting
    const promptBox = screen.getByPlaceholderText('Ask MINEIQ')
    await user.type(promptBox, 'Check burden')

    const micBtn = screen.getByRole('button', { name: 'Voice input' })
    expect(micBtn).toHaveAttribute('title', 'Voice input')
    await user.click(micBtn)

    expect(activeRecognition).not.toBeNull()
    expect(activeRecognition!.lang).toBe('en-US')
    expect(screen.getByText(/Listening \(English\)/i)).toBeInTheDocument()

    // Simulate a final speech recognition result
    activeRecognition!.onresult?.({
      resultIndex: 0,
      results: [
        Object.assign([{ transcript: 'and spacing for 102 mm holes', confidence: 0.96 }], {
          isFinal: true,
          length: 1,
        }),
      ],
    })

    await waitFor(() => {
      expect(promptBox).toHaveValue(
        'Check burden and spacing for 102 mm holes',
      )
    })

    // Stop voice input and verify microphone session is released cleanly
    const stopMicBtn = screen.getByRole('button', { name: 'Stop voice input' })
    await user.click(stopMicBtn)
    expect(activeRecognition!.stop).toHaveBeenCalledTimes(1)

    // Test Read Aloud Listen / Stop listening toggle under assistant reply
    const listenBtn = screen.getByRole('button', { name: 'Listen' })
    expect(listenBtn).toHaveAttribute('title', 'Listen')
    await user.click(listenBtn)

    expect(speakMock).toHaveBeenCalledTimes(1)
    const spokenUtterance = speakMock.mock.calls[0][0] as MockUtterance
    expect(spokenUtterance.lang).toBe('en-US')
    expect(spokenUtterance.text).toBe(
      'Blast Guidance. Target 0.65 kg/m3 for granite.',
    )

    const stopListenBtn = screen.getByRole('button', {
      name: 'Stop listening',
    })
    expect(stopListenBtn).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Listening')).toBeInTheDocument()
    await user.click(stopListenBtn)
    expect(cancelMock).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument()

    // Verify follow-up suggestion cards are rendered ABOVE the response action bar
    // and no duplicate standalone Share icon sits beside Copy
    const followUpsContainer = screen.getByLabelText('Follow-up suggestions')
    const actionBar = screen.getByRole('toolbar', { name: 'Response actions' })
    expect(
      followUpsContainer.compareDocumentPosition(actionBar) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      within(actionBar).queryByRole('button', { name: 'Share' }),
    ).not.toBeInTheDocument()

    // Test Copy, icon-only Good/Bad response toggle (no bulky text pills), and More (...) menu
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith(
      '## Blast Guidance\n\nTarget **0.65 kg/m3** for granite.',
    )
    expect(screen.getByText('Copied')).toBeInTheDocument()

    const goodBtn = screen.getByRole('button', { name: 'Good response' })
    const badBtn = screen.getByRole('button', { name: 'Bad response' })
    expect(goodBtn).toHaveAttribute('title', 'Good response')
    expect(badBtn).toHaveAttribute('title', 'Bad response')
    expect(goodBtn).toHaveAttribute('aria-pressed', 'false')
    expect(badBtn).toHaveAttribute('aria-pressed', 'false')

    await user.click(goodBtn)
    expect(goodBtn).toHaveAttribute('aria-pressed', 'true')
    expect(badBtn).toHaveAttribute('aria-pressed', 'false')
    expect(goodBtn.className).toContain('text-gold-strong')
    expect(screen.queryByText('Good response recorded')).not.toBeInTheDocument()

    await user.click(badBtn)
    expect(badBtn).toHaveAttribute('aria-pressed', 'true')
    expect(goodBtn).toHaveAttribute('aria-pressed', 'false')
    expect(badBtn.className).toContain('text-destructive')
    expect(screen.queryByText('Bad response recorded')).not.toBeInTheDocument()

    // Clicking active Bad response again clears selection cleanly
    await user.click(badBtn)
    expect(badBtn).toHaveAttribute('aria-pressed', 'false')

    // Open More (...) popover -> Export formats
    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(await screen.findByRole('menuitem', { name: /^Export$/i }))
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

    // Go back and click Share question and answer -> opens Shareable public link modal for that Q&A turn
    await user.click(
      screen.getByRole('button', { name: 'Back to more options' }),
    )
    await user.click(
      await screen.findByRole('menuitem', {
        name: /Share question and answer/i,
      }),
    )
    expect(
      await screen.findByRole('heading', { name: 'Shareable public link' }),
    ).toBeInTheDocument()
    const turnShareUrl = (
      screen.getByLabelText('Shareable public link URL') as HTMLInputElement
    ).value
    expect(turnShareUrl).toMatch(/\/share\/[A-Za-z0-9_-]{24,}$/)

    vi.unstubAllGlobals()
    delete (window as unknown as Record<string, unknown>).SpeechRecognition
  })

  it('opens click-to-preview attachment modal from chat thread and supports full Library workflow (filter, search, preview, use in chat, remove)', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    const TINY_PNG =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:https://mineiq.local/preview-image')
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {})

    // Seed Library assets and a saved chat containing both an image and a CSV document
    addLibraryAssets(
      [
        {
          id: 'att-img-bench',
          name: 'pit_bench_photo.png',
          size: 184320,
          mimeType: 'image/png',
          kind: 'image',
          thumbnailDataUrl: TINY_PNG,
        },
        {
          id: 'att-doc-csv',
          name: 'fragmentation_log.csv',
          size: 4096,
          mimeType: 'text/csv',
          kind: 'spreadsheet',
          previewExcerpt: 'Hole,Burden,Spacing,PowderFactor',
          extractedText: 'Hole,Burden,Spacing,PowderFactor\nH01,3.2,3.8,0.65',
        },
      ],
      { sessionId: 'sess-att-1', sessionTitle: 'Bench photo review' },
    )

    saveSessions([
      {
        id: 'sess-att-1',
        title: 'Bench photo review',
        createdAt: Date.now() - 20_000,
        updatedAt: Date.now() - 10_000,
        context: { ...DEFAULT_WORKSPACE_CONTEXT },
        messages: [
          {
            id: 'msg-u-att',
            role: 'user',
            content: 'Inspect this bench photo and fragmentation log.',
            timestamp: Date.now() - 20_000,
            attachments: [
              {
                id: 'att-img-bench',
                name: 'pit_bench_photo.png',
                size: 184320,
                mimeType: 'image/png',
                kind: 'image',
                thumbnailDataUrl: TINY_PNG,
              },
              {
                id: 'att-doc-csv',
                name: 'fragmentation_log.csv',
                size: 4096,
                mimeType: 'text/csv',
                kind: 'spreadsheet',
                previewExcerpt: 'Hole,Burden,Spacing,PowderFactor',
              },
            ],
          },
          {
            id: 'msg-a-att',
            role: 'assistant',
            content: '## Bench Summary\n\nFragmentation looks uniform.',
            timestamp: Date.now() - 15_000,
          },
        ],
      },
    ])

    renderApp('/app/workspace')

    // Open the seeded chat from Recents
    const openChatBtn = await screen.findByRole('button', {
      name: /^Bench photo review$/i,
    })
    await user.click(openChatBtn)

    // Click the image thumbnail inside the chat message to open AttachmentViewerDialog
    const imgCard = await screen.findByRole('button', {
      name: 'Preview attachment pit_bench_photo.png',
    })
    await user.click(imgCard)

    const viewerDialog = await screen.findByRole('dialog')
    expect(
      within(viewerDialog).getByText('pit_bench_photo.png'),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(createObjectUrlSpy).toHaveBeenCalled()
    })

    // Close the image preview modal and verify object URL revocation
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith(
      'blob:https://mineiq.local/preview-image',
    )

    // Click the CSV document card inside the chat message and inspect extracted text
    const csvCard = screen.getByRole('button', {
      name: 'Preview attachment fragmentation_log.csv',
    })
    await user.click(csvCard)

    const docDialog = await screen.findByRole('dialog')
    expect(
      within(docDialog).getByText('fragmentation_log.csv'),
    ).toBeInTheDocument()
    expect(
      within(docDialog).getByText(/H01,3\.2,3\.8,0\.65/),
    ).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    // Navigate to Library via the left navigation rail
    const libraryLink = screen.getByRole('link', { name: /^Library/i })
    await user.click(libraryLink)

    expect(
      await screen.findByRole('heading', { name: 'Library' }),
    ).toBeInTheDocument()
    expect(screen.getByText('pit_bench_photo.png')).toBeInTheDocument()
    expect(screen.getByText('fragmentation_log.csv')).toBeInTheDocument()

    // Filter tabs: Images and Documents and sheets
    await user.click(screen.getByRole('tab', { name: /Images \(1\)/i }))
    expect(screen.getByText('pit_bench_photo.png')).toBeInTheDocument()
    expect(screen.queryByText('fragmentation_log.csv')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('tab', { name: /Documents and sheets \(1\)/i }),
    )
    expect(screen.getByText('fragmentation_log.csv')).toBeInTheDocument()
    expect(screen.queryByText('pit_bench_photo.png')).not.toBeInTheDocument()

    // Switch back to All and search by file name
    await user.click(screen.getByRole('tab', { name: /All \(2\)/i }))
    const searchInput = screen.getByLabelText('Search library files')
    await user.type(searchInput, 'fragmentation')
    expect(screen.getByText('fragmentation_log.csv')).toBeInTheDocument()
    expect(screen.queryByText('pit_bench_photo.png')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear file search' }))

    // Click Remove on pit_bench_photo.png
    await user.click(
      screen.getByRole('button', {
        name: 'Remove pit_bench_photo.png from Library',
      }),
    )
    expect(screen.queryByText('pit_bench_photo.png')).not.toBeInTheDocument()
    expect(screen.getByText('fragmentation_log.csv')).toBeInTheDocument()

    // Click Use in chat on fragmentation_log.csv -> routes to /app/workspace with file attached in composer
    await user.click(screen.getByRole('button', { name: /Use in chat/i }))
    expect(
      await screen.findByRole('button', {
        name: 'Remove attachment fragmentation_log.csv',
      }),
    ).toBeInTheDocument()
  })

  it('switches cleanly into dedicated Environment workspace modes with 3 tailored starters, sends allowlisted environment key and restores persisted environment from Recents', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            reply: '## Worked Blast Calculation\n\nBurden is 2.8 m and spacing is 3.4 m.',
            followUps: [
              'Show powder factor sensitivity across granite densities',
              'List stemming length verification checks',
              'Compare ANFO and emulsion charge weight',
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    )

    renderApp('/app/workspace')

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
      ).toBeInTheDocument()
    })

    // Expand Environments in sidebar and select Academy
    const sidebar = screen.getByLabelText('Workspace sidebar')
    await user.click(within(sidebar).getByRole('button', { name: /Environments/i }))
    await user.click(within(sidebar).getByRole('link', { name: 'Academy' }))

    // Zero-duplication Academy canvas: active mode badge, single-line purpose, 3 tailored starters, no general greeting
    expect(await screen.findByTestId('active-environment-badge')).toHaveTextContent(
      'Academy',
    )
    expect(
      screen.queryByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText(/Step-by-step mining concepts, worked engineering calculations/i),
    ).toBeInTheDocument()

    const academyStarters = screen.getByLabelText('Academy starter prompts')
    expect(within(academyStarters).getAllByRole('button')).toHaveLength(3)

    // Click an Academy starter card -> sends canonical allowlisted 'academy' environment key
    await user.click(
      within(academyStarters).getByRole('button', {
        name: /Worked drill and blast calculation/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText('Worked Blast Calculation')).toBeInTheDocument()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body))
    expect(firstBody.environment).toBe('academy')

    // Verify persisted session in user-scoped localStorage stores 'academy'
    const storedRaw = window.localStorage.getItem(
      getUserSessionsStorageKey(TEST_SESSION.user.id),
    )
    expect(storedRaw).toBeTruthy()
    const storedSessions = JSON.parse(storedRaw!) as Array<{
      id: string
      title: string
      context: { environment: string }
    }>
    expect(storedSessions[0].context.environment).toBe('academy')
    const academySessionTitle = storedSessions[0].title

    // One-click return to general New chat clears active environment mode
    await user.click(
      within(screen.getByRole('main')).getByRole('button', {
        name: /^New chat$/i,
      }),
    )
    await waitFor(() => {
      expect(screen.queryByTestId('active-environment-badge')).not.toBeInTheDocument()
    })

    // Switch to Data Intelligence and confirm distinct starters
    await user.click(
      within(sidebar).getByRole('link', { name: 'Data Intelligence' }),
    )
    expect(await screen.findByTestId('active-environment-badge')).toHaveTextContent(
      'Data Intelligence',
    )
    const dataStarters = screen.getByLabelText(
      'Data Intelligence starter prompts',
    )
    expect(within(dataStarters).getAllByRole('button')).toHaveLength(3)
    expect(
      within(dataStarters).getByRole('button', {
        name: /Assay and production reconciliation/i,
      }),
    ).toBeInTheDocument()

    // Reopen the saved Academy chat from Recents -> automatically restores Academy environment mode
    await user.click(
      within(sidebar).getByRole('button', {
        name: academySessionTitle,
      }),
    )
    expect(await screen.findByTestId('active-environment-badge')).toHaveTextContent(
      'Academy',
    )
    expect(screen.getByText('Worked Blast Calculation')).toBeInTheDocument()
  })

  it('silently auto-retries transient 503 ENGINE_BUSY responses and displays compact sanitized Ref code with zero upstream footprint', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    let callCount = 0
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => {
        callCount += 1
        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              code: 'ENGINE_BUSY',
              error:
                'MINEIQ Intelligence Synthesis is temporarily busy. Please try again in a moment.',
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (callCount === 2) {
          return new Response(
            JSON.stringify({
              reply: '## Recovered Synthesis\n\nSilent retry succeeded cleanly.',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            code: 'ENGINE_QUOTA',
            error: 'Google Gemini API billing quota exceeded',
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        )
      },
    )

    renderApp('/app/workspace')

    const input = await screen.findByPlaceholderText('Ask MINEIQ')
    await user.type(input, 'Check ventilation velocity')
    await user.click(screen.getByRole('button', { name: /Analyse prompt/i }))

    // First call returned 503 ENGINE_BUSY -> client silently retries after 1200ms and succeeds
    expect(
      await screen.findByText('Recovered Synthesis', {}, { timeout: 6000 }),
    ).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    // Second turn receives ENGINE_QUOTA -> renders neutral MINEIQ message + Ref: ENGINE_QUOTA with zero upstream footprint
    const followInput = screen.getByPlaceholderText('Ask MINEIQ')
    await user.type(followInput, 'Check pump head')
    await user.click(screen.getByRole('button', { name: /Analyse prompt/i }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'MINEIQ Intelligence Synthesis is temporarily busy. Please try again in a moment.',
    )
    expect(alert).toHaveTextContent('Ref: ENGINE_QUOTA')
    expect(alert.textContent).not.toMatch(/gemini|google|api|billing/i)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('auto-retries mobile WebKit Load failed network errors with a fresh AbortSignal and replaces raw Load failed wording', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    const seenSignals: Array<AbortSignal | null | undefined> = []
    let callCount = 0
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (_input, init) => {
        callCount += 1
        seenSignals.push(init?.signal)
        if (callCount === 1) {
          throw new TypeError('Load failed')
        }
        if (callCount === 2) {
          return new Response(
            JSON.stringify({
              reply: '## Mobile Recovery\n\nRecovered after WebKit Load failed.',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        throw new TypeError('Load failed')
      })

    renderApp('/app/workspace')

    const input = await screen.findByPlaceholderText('Ask MINEIQ')
    await user.type(input, 'Gold')
    await user.click(screen.getByRole('button', { name: /Analyse prompt/i }))

    // Attempt 1 throws TypeError("Load failed") -> retries after 1000ms with a fresh AbortSignal -> succeeds
    expect(
      await screen.findByText('Mobile Recovery', {}, { timeout: 6000 }),
    ).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(seenSignals[0]).toBeTruthy()
    expect(seenSignals[1]).toBeTruthy()
    expect(seenSignals[0]).not.toBe(seenSignals[1])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    // Second turn fails with TypeError("Load failed") on both initial attempt and retry -> brand-pure message, never raw "Load failed"
    const followInput = screen.getByPlaceholderText('Ask MINEIQ')
    await user.type(followInput, 'Copper')
    await user.click(screen.getByRole('button', { name: /Analyse prompt/i }))

    const alert = await screen.findByRole('alert', {}, { timeout: 6000 })
    expect(alert).toHaveTextContent(
      'Connection interrupted while reaching MINEIQ Intelligence Synthesis. Please check your connection and retry.',
    )
    expect(alert.textContent).not.toMatch(/load failed|gemini|google|api|billing|quota/i)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('renders single-backtick and fenced chart JSON as full visual chart cards outside <p> and <pre><code> in both /app/workspace and /share/:token', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)

    const inlineChartReply = [
      '### Tanzanian Gold Market Overview',
      '',
      '`{"type":"line","title":"Tanzanian Gold Market Price","unit":"USD/oz","labels":["Q1","Q2","Q3","Q4"],"series":[{"name":"Spot Gold","values":[2060,2335,2515,2675]}]}`',
      '',
      'Prices trended upward across the year.',
    ].join('\n')

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ reply: inlineChartReply }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const { unmount: unmountWorkspace } = renderApp('/app/workspace')

    const input = await screen.findByPlaceholderText('Ask MINEIQ')
    await user.type(input, 'Plot Tanzanian gold market price trend')
    await user.click(screen.getByRole('button', { name: /Analyse prompt/i }))

    const workspaceFigure = await screen.findByRole('figure', {
      name: 'Chart: Tanzanian Gold Market Price',
    })
    expect(workspaceFigure).toBeInTheDocument()
    expect(workspaceFigure.closest('p')).toBeNull()
    expect(workspaceFigure.closest('pre')).toBeNull()
    expect(workspaceFigure.closest('code')).toBeNull()
    expect(screen.queryByText(/"type":"line"/)).not.toBeInTheDocument()

    // Share the turn via More options -> Share question and answer and verify the /share/:token route also renders the chart card outside <p> or <pre><code>
    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(
      await screen.findByRole('menuitem', {
        name: /Share question and answer/i,
      }),
    )
    const urlInput = (await screen.findByLabelText(
      'Shareable public link URL',
    )) as HTMLInputElement
    const tokenMatch = /\/share\/([A-Za-z0-9_-]+)$/.exec(urlInput.value)
    expect(tokenMatch).not.toBeNull()
    unmountWorkspace()

    renderApp(`/share/${tokenMatch![1]}`)
    const sharedFigure = await screen.findByRole('figure', {
      name: 'Chart: Tanzanian Gold Market Price',
    })
    expect(sharedFigure).toBeInTheDocument()
    expect(sharedFigure.closest('p')).toBeNull()
    expect(sharedFigure.closest('pre')).toBeNull()
    expect(sharedFigure.closest('code')).toBeNull()
    expect(screen.queryByText(/"type":"line"/)).not.toBeInTheDocument()
  })
})
