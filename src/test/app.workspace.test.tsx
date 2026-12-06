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
  NEW_CHAT_COUNT_STORAGE_KEY,
  SESSIONS_STORAGE_KEY,
} from '@/lib/workspace-sessions'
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
    component: () => <div>Overview</div>,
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

describe('Auth guard, minimalist auth views and personalized Intelligence Workspace', () => {
  beforeEach(() => {
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    window.sessionStorage.removeItem(NEW_CHAT_COUNT_STORAGE_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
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

  it('greets signed-in user personally, renders sidebar sections and bottom-left user profile', async () => {
    const user = userEvent.setup()
    saveAuthSession(TEST_SESSION)
    renderApp('/app/workspace')

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Welcome back, Eng. Mwenesi' }),
      ).toBeInTheDocument()
    })

    // Old static workspace marketing copy is gone
    expect(
      screen.queryByText(/MINEIQ Intelligence Engine/i),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(
        /Ask a mining question, upload reports and spreadsheets/i,
      ),
    ).not.toBeInTheDocument()

    const sidebar = screen.getByLabelText('Workspace sidebar')

    expect(
      within(sidebar).getByRole('button', { name: /New chat/i }),
    ).toBeInTheDocument()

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

    await user.click(screen.getByRole('button', { name: /Context/i }))
    await user.selectOptions(screen.getByLabelText('Project'), 'kilima-ug')
    await user.selectOptions(
      screen.getByLabelText('Experience level'),
      'Advanced',
    )
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('button', { name: 'Tanzania' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Advanced' })).toBeInTheDocument()

    await user.click(
      within(profileRegion).getByRole('button', { name: /Sign out/i }),
    )
    await waitFor(() => {
      expect(screen.getByText('Public Landing')).toBeInTheDocument()
    })
    expect(window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull()
  })

  it('appends multi-turn follow-ups, adapts New chat greeting to recent mining discipline and exports', async () => {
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

    renderApp(
      '/app/workspace?q=What%20powder%20factor%20should%20I%20expect%20for%20102%20mm%20holes%20in%20hard%20granite%3F',
    )

    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
    })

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

    await user.click(
      screen.getByRole('button', {
        name: /Summarise the core engineering takeaways in a structured table/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText('Key Takeaways')).toBeInTheDocument()
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body))
    expect(secondBody.history).toHaveLength(2)

    // Clicking New chat adapts greeting to recent drilling and blasting session
    const sidebar = screen.getByLabelText('Workspace sidebar')
    await user.click(
      within(sidebar).getByRole('button', { name: /New chat/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          name: /drilling and blasting/i,
        }),
      ).toBeInTheDocument()
    })

    await user.click(
      within(sidebar).getByRole('button', {
        name: /^What powder factor should I expect/i,
      }),
    )
    await waitFor(() => {
      expect(screen.getByText('Blast Assessment')).toBeInTheDocument()
      expect(screen.getByText('Key Takeaways')).toBeInTheDocument()
    })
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
