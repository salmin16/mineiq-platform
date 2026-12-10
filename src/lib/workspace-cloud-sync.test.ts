import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AUTH_SESSION_STORAGE_KEY,
  saveAuthSession,
  signOut,
  type AuthSession,
} from '@/lib/auth'
import {
  acquireWorkspaceCloudSync,
  configureWorkspaceCloudSyncForTests,
  serializeLibraryAssetForCloud,
  serializeSessionForCloud,
  stopWorkspaceCloudSync,
  syncWorkspaceFromCloud,
} from '@/lib/workspace-cloud-sync'
import {
  LIBRARY_STORAGE_KEY,
  addLibraryAssets,
  getUserLibraryStorageKey,
  loadLibraryAssets,
  removeLibraryAsset,
} from '@/lib/workspace-library'
import {
  ACTIVE_SESSION_STORAGE_KEY,
  DEFAULT_WORKSPACE_CONTEXT,
  SESSIONS_STORAGE_KEY,
  deleteWorkspaceSession,
  getUserSessionsStorageKey,
  loadActiveSessionId,
  loadSessions,
  renameWorkspaceSession,
  togglePinWorkspaceSession,
  upsertWorkspaceSession,
  type ConversationSession,
} from '@/lib/workspace-sessions'

const USER_ID = '11111111-2222-3333-4444-555555555555'
const OTHER_USER_ID = '99999999-8888-7777-6666-555555555555'

const AUTH_SESSION: AuthSession = {
  access_token: 'jwt-test-access-token',
  refresh_token: 'jwt-test-refresh-token',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  token_type: 'bearer',
  user: {
    id: USER_ID,
    email: 'engineer@mineiq.io',
    user_metadata: { full_name: 'Eng. Salmin' },
  },
}

const TEST_SUPABASE_URL = 'https://upmmmppddkjsitxfnqvi.supabase.co'
const TEST_PUBLISHABLE_KEY = 'sb_publishable_test_key_1234567890'

class MockWebSocket {
  static instances: MockWebSocket[] = []
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3

  readonly url: string
  readyState = MockWebSocket.OPEN
  sent: string[] = []
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null

  constructor(url: string) {
    this.url = url
    MockWebSocket.instances.push(this)
    queueMicrotask(() => {
      this.onopen?.(new Event('open'))
    })
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED
  }

  emitMessage(payload: unknown): void {
    this.onmessage?.(
      new MessageEvent('message', { data: JSON.stringify(payload) }),
    )
  }
}

describe('Cross-device Supabase cloud sync for Recents and Library', () => {
  const originalWebSocket = globalThis.WebSocket

  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    MockWebSocket.instances = []
    stopWorkspaceCloudSync()
    configureWorkspaceCloudSyncForTests({
      supabaseUrl: TEST_SUPABASE_URL,
      publishableKey: TEST_PUBLISHABLE_KEY,
    })
  })

  afterEach(() => {
    stopWorkspaceCloudSync()
    configureWorkspaceCloudSyncForTests(null)
    vi.restoreAllMocks()
    globalThis.WebSocket = originalWebSocket
    window.localStorage.clear()
    window.sessionStorage.clear()
  })

  it('scopes local caches by user.id and clears user-scoped caches cleanly on signOut', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 200 }),
    )

    saveAuthSession(AUTH_SESSION)
    expect(getUserSessionsStorageKey(USER_ID)).toBe(
      `mineiq.workspace.sessions.v2.${USER_ID}`,
    )
    expect(getUserLibraryStorageKey(USER_ID)).toBe(
      `mineiq.workspace.library.v2.${USER_ID}`,
    )

    upsertWorkspaceSession(
      {
        id: 'sess-user-a',
        title: 'Geita pit slope audit',
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_001_000,
        context: { ...DEFAULT_WORKSPACE_CONTEXT, environment: 'engineering' },
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: 'Check bench slope angle',
            timestamp: 1_700_000_000_000,
          },
        ],
      },
      { skipCloudSync: true },
    )

    addLibraryAssets(
      [
        {
          id: 'lib-user-a',
          name: 'slope_survey.csv',
          size: 512,
          mimeType: 'text/csv',
          kind: 'spreadsheet',
          previewExcerpt: 'Bench,Angle',
        },
      ],
      { skipCloudSync: true },
    )

    expect(
      window.localStorage.getItem(`mineiq.workspace.sessions.v2.${USER_ID}`),
    ).toContain('Geita pit slope audit')
    expect(
      window.localStorage.getItem(`mineiq.workspace.library.v2.${USER_ID}`),
    ).toContain('slope_survey.csv')

    // Switching to another account does not expose user A's cached chats or files
    saveAuthSession({
      ...AUTH_SESSION,
      user: { id: OTHER_USER_ID, email: 'other@mineiq.io' },
    })
    expect(loadSessions()).toHaveLength(0)
    expect(loadLibraryAssets()).toHaveLength(0)

    // Switch back to user A and sign out -> clears user A's local caches
    saveAuthSession(AUTH_SESSION)
    expect(loadSessions()).toHaveLength(1)
    expect(loadLibraryAssets()).toHaveLength(1)

    await signOut()
    expect(window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull()
    expect(
      window.localStorage.getItem(`mineiq.workspace.sessions.v2.${USER_ID}`),
    ).toBeNull()
    expect(
      window.localStorage.getItem(`mineiq.workspace.library.v2.${USER_ID}`),
    ).toBeNull()
    expect(window.sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)).toBeNull()
  })

  it('fetches cloud Recents and Library, migrates legacy v1 items once without duplicates, and keeps welcome view clean', async () => {
    saveAuthSession(AUTH_SESSION)

    // Seed legacy v1 items (one duplicate with cloud, one local-only)
    const legacySessions: ConversationSession[] = [
      {
        id: 'sess-cloud-1',
        title: 'Old local title that cloud already has',
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_500,
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [],
      },
      {
        id: 'sess-legacy-only',
        title: 'Legacy offline haulage note',
        createdAt: 1_700_000_002_000,
        updatedAt: 1_700_000_002_500,
        context: { ...DEFAULT_WORKSPACE_CONTEXT, environment: 'consultancy' },
        messages: [
          {
            id: 'lm1',
            role: 'user',
            content: 'Haul road grade check',
            timestamp: 1_700_000_002_000,
          },
        ],
      },
    ]
    window.localStorage.setItem(
      SESSIONS_STORAGE_KEY,
      JSON.stringify(legacySessions),
    )
    window.localStorage.setItem(
      LIBRARY_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'lib-legacy-only',
          name: 'legacy_assay.csv',
          size: 800,
          mimeType: 'text/csv',
          kind: 'spreadsheet',
          uploadedAt: 1_700_000_003_000,
          previewExcerpt: 'Sample,Au_gt',
        },
      ]),
    )

    const postedBodies: Array<{ url: string; body: unknown }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = (init?.method || 'GET').toUpperCase()

      if (method === 'GET' && url.includes('/rest/v1/mineiq_workspace_sessions')) {
        return new Response(
          JSON.stringify([
            {
              id: 'sess-cloud-1',
              user_id: USER_ID,
              title: 'Synced cloud blast study',
              environment: 'engineering',
              pinned: true,
              messages: [
                {
                  id: 'cm1',
                  role: 'user',
                  content: 'Compute powder factor',
                  timestamp: 1_700_000_005_000,
                },
              ],
              created_at: '2026-12-08T08:00:00.000Z',
              updated_at: '2026-12-09T10:00:00.000Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }

      if (method === 'GET' && url.includes('/rest/v1/mineiq_workspace_library')) {
        return new Response(
          JSON.stringify([
            {
              id: 'lib-cloud-1',
              user_id: USER_ID,
              name: 'pit_map.png',
              file_type: 'image',
              mime_type: 'image/png',
              size_bytes: 2048,
              preview_text: 'North pit bench map',
              thumbnail_url: 'data:image/png;base64,AAAA',
              session_id: 'sess-cloud-1',
              created_at: '2026-12-09T11:00:00.000Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }

      if (method === 'POST') {
        postedBodies.push({
          url,
          body: JSON.parse(String(init?.body || '[]')),
        })
        return new Response(null, { status: 201 })
      }

      return new Response(null, { status: 200 })
    })

    const result = await syncWorkspaceFromCloud(USER_ID)
    expect(result).toEqual({ sessionsSynced: true, librarySynced: true })

    // Only local-only v1 items were uploaded to Supabase (deduplicated by id)
    const sessionUploads = postedBodies.filter((p) =>
      p.url.includes('mineiq_workspace_sessions'),
    )
    expect(sessionUploads).toHaveLength(1)
    expect(sessionUploads[0].body).toHaveLength(1)
    expect((sessionUploads[0].body as Array<{ id: string }>)[0].id).toBe(
      'sess-legacy-only',
    )

    const libraryUploads = postedBodies.filter((p) =>
      p.url.includes('mineiq_workspace_library'),
    )
    expect(libraryUploads).toHaveLength(1)
    expect((libraryUploads[0].body as Array<{ id: string }>)[0].id).toBe(
      'lib-legacy-only',
    )

    // Legacy v1 keys were cleared after successful one-time migration
    expect(window.localStorage.getItem(SESSIONS_STORAGE_KEY)).toBeNull()
    expect(window.localStorage.getItem(LIBRARY_STORAGE_KEY)).toBeNull()

    // User-scoped v2 cache now contains cloud + migrated items, pinned first
    const sessions = loadSessions(USER_ID)
    expect(sessions.map((s) => s.id)).toEqual([
      'sess-cloud-1',
      'sess-legacy-only',
    ])
    expect(sessions[0].title).toBe('Synced cloud blast study')
    expect(sessions[0].pinned).toBe(true)

    const library = loadLibraryAssets(USER_ID)
    expect(library.map((a) => a.id)).toEqual(['lib-cloud-1', 'lib-legacy-only'])

    // Fresh visit still opens on welcome dashboard (no auto-opened active session)
    expect(loadActiveSessionId()).toBeNull()
  })

  it('scrubs auth tokens, raw secrets and unsafe HTML before syncing sessions or library rows to Supabase', () => {
    const dirtySession: ConversationSession = {
      id: 'sess-sec-1',
      title: '<script>alert(1)</script>Audit with Bearer secret_token_abcdef1234567890',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_001_000,
      context: { ...DEFAULT_WORKSPACE_CONTEXT, environment: 'invalid-env' },
      messages: [
        {
          id: 'm-sec-1',
          role: 'user',
          content:
            'Check GEMINI_API_KEY=AIzaSyDummySecretValue123456789012345 <img src=x onerror=alert(1)>',
          timestamp: 1_700_000_000_000,
        },
      ],
    }

    const cloudSession = serializeSessionForCloud(dirtySession, USER_ID)
    expect(cloudSession.environment).toBe('general')
    expect(cloudSession.title).not.toContain('<script>')
    expect(cloudSession.title).not.toContain('secret_token_abcdef1234567890')
    expect(cloudSession.messages[0].content).not.toContain('AIzaSyDummy')
    expect(cloudSession.messages[0].content).not.toContain('<img')

    const cloudAsset = serializeLibraryAssetForCloud(
      {
        id: 'lib-sec-1',
        name: '../../<script>x</script>report.pdf',
        size: 1000,
        mimeType: 'application/pdf',
        kind: 'pdf',
        uploadedAt: 1_700_000_000_000,
        thumbnailDataUrl: 'javascript:alert(1)',
        extractedText: 'Bearer secret_token_abcdef1234567890 <b>assay</b>',
      },
      USER_ID,
    )
    expect(cloudAsset.name).not.toContain('..')
    expect(cloudAsset.name).not.toContain('<script>')
    expect(cloudAsset.thumbnail_url).toBeNull()
    expect(cloudAsset.preview_text).not.toContain('secret_token_abcdef1234567890')
    expect(cloudAsset.preview_text).not.toContain('<b>')
  })

  it('persists session and library mutations to Supabase, receives Realtime postgres_changes, and refetches on visibilitychange', async () => {
    saveAuthSession(AUTH_SESSION)
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket

    const calls: Array<{ method: string; url: string }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = (init?.method || 'GET').toUpperCase()
      calls.push({ method, url })
      if (method === 'GET') {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(null, { status: 200 })
    })

    const release = acquireWorkspaceCloudSync(USER_ID)
    await new Promise((r) => setTimeout(r, 10))

    // Verify Realtime socket joined with user_id=eq.<USER_ID> filters for both tables
    expect(MockWebSocket.instances).toHaveLength(1)
    const ws = MockWebSocket.instances[0]
    expect(ws.url).toContain('/realtime/v1/websocket')
    expect(ws.sent.length).toBeGreaterThanOrEqual(1)
    const joinFrame = JSON.parse(ws.sent[0]) as {
      event: string
      payload: {
        access_token: string
        config: { postgres_changes: Array<{ table: string; filter: string }> }
      }
    }
    expect(joinFrame.event).toBe('phx_join')
    expect(joinFrame.payload.access_token).toBe('jwt-test-access-token')
    expect(joinFrame.payload.config.postgres_changes).toEqual([
      {
        event: '*',
        schema: 'public',
        table: 'mineiq_workspace_sessions',
        filter: `user_id=eq.${USER_ID}`,
      },
      {
        event: '*',
        schema: 'public',
        table: 'mineiq_workspace_library',
        filter: `user_id=eq.${USER_ID}`,
      },
    ])

    // Realtime INSERT from another device updates Recents immediately
    ws.emitMessage({
      event: 'postgres_changes',
      payload: {
        data: {
          table: 'mineiq_workspace_sessions',
          type: 'INSERT',
          record: {
            id: 'sess-from-pc',
            user_id: USER_ID,
            title: 'Created on PC',
            environment: 'research',
            pinned: false,
            messages: [
              {
                id: 'pc-1',
                role: 'user',
                content: 'Gold recovery kinetics',
                timestamp: 1_700_000_100_000,
              },
            ],
            created_at: '2026-12-10T09:00:00.000Z',
            updated_at: '2026-12-10T09:00:00.000Z',
          },
        },
      },
    })
    expect(loadSessions(USER_ID).map((s) => s.title)).toContain('Created on PC')

    // Realtime INSERT + DELETE for Library updates Library immediately
    ws.emitMessage({
      event: 'postgres_changes',
      payload: {
        data: {
          table: 'mineiq_workspace_library',
          type: 'INSERT',
          record: {
            id: 'lib-from-mobile',
            user_id: USER_ID,
            name: 'mobile_core.jpg',
            file_type: 'image',
            mime_type: 'image/jpeg',
            size_bytes: 4096,
            preview_text: 'Core tray',
            thumbnail_url: 'data:image/jpeg;base64,BBBB',
            session_id: 'sess-from-pc',
            created_at: '2026-12-10T09:05:00.000Z',
          },
        },
      },
    })
    expect(loadLibraryAssets(USER_ID).map((a) => a.id)).toContain(
      'lib-from-mobile',
    )

    ws.emitMessage({
      event: 'postgres_changes',
      payload: {
        data: {
          table: 'mineiq_workspace_library',
          type: 'DELETE',
          old_record: { id: 'lib-from-mobile', user_id: USER_ID },
        },
      },
    })
    expect(loadLibraryAssets(USER_ID)).toHaveLength(0)

    // Local rename, pin, delete and library upload/remove trigger direct Supabase REST writes
    renameWorkspaceSession('sess-from-pc', 'Renamed on tablet')
    togglePinWorkspaceSession('sess-from-pc')
    deleteWorkspaceSession('sess-from-pc')
    addLibraryAssets([
      {
        id: 'lib-local-new',
        name: 'haul_sheet.xlsx',
        size: 1024,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        kind: 'spreadsheet',
      },
    ])
    removeLibraryAsset('lib-local-new')

    await new Promise((r) => setTimeout(r, 20))

    expect(
      calls.some(
        (c) =>
          c.method === 'POST' &&
          c.url.includes('/rest/v1/mineiq_workspace_sessions?on_conflict=id'),
      ),
    ).toBe(true)
    expect(
      calls.some(
        (c) =>
          c.method === 'DELETE' &&
          c.url.includes('/rest/v1/mineiq_workspace_sessions?id=eq.sess-from-pc'),
      ),
    ).toBe(true)
    expect(
      calls.some(
        (c) =>
          c.method === 'POST' &&
          c.url.includes('/rest/v1/mineiq_workspace_library?on_conflict=id'),
      ),
    ).toBe(true)
    expect(
      calls.some(
        (c) =>
          c.method === 'DELETE' &&
          c.url.includes('/rest/v1/mineiq_workspace_library?id=eq.lib-local-new'),
      ),
    ).toBe(true)

    // visibilitychange -> visible and window focus trigger fresh Supabase refetches
    const getsBefore = calls.filter((c) => c.method === 'GET').length
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    })
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise((r) => setTimeout(r, 20))
    const getsAfter = calls.filter((c) => c.method === 'GET').length
    expect(getsAfter).toBeGreaterThan(getsBefore)

    release()
    expect(ws.readyState).toBe(MockWebSocket.CLOSED)
  })

  it('performs true two-way reconciliation between v2 local items and Supabase, resolving conflicts by latest updated_at and converging Library counts', async () => {
    saveAuthSession(AUTH_SESSION)

    // Seed user-scoped v2 items on PC:
    // 1. A local-only session created offline / before sync
    // 2. A shared session whose local copy has a NEWER updatedAt than remote
    // 3. A shared session whose remote copy has a NEWER updatedAt than local
    // 4. A local-only Library upload
    upsertWorkspaceSession(
      {
        id: 'sess-pc-only',
        title: 'PC local pit design',
        createdAt: 1_700_000_010_000,
        updatedAt: 1_700_000_010_000,
        context: { ...DEFAULT_WORKSPACE_CONTEXT, environment: 'engineering' },
        messages: [
          {
            id: 'pc-m1',
            role: 'user',
            content: 'Pit slope factor of safety',
            timestamp: 1_700_000_010_000,
          },
        ],
      },
      { skipCloudSync: true },
    )
    upsertWorkspaceSession(
      {
        id: 'sess-conflict-local-newer',
        title: 'Updated locally on PC',
        createdAt: 1_700_000_001_000,
        updatedAt: Date.parse('2026-12-10T10:30:00.000Z'),
        context: { ...DEFAULT_WORKSPACE_CONTEXT, environment: 'academy' },
        messages: [],
      },
      { skipCloudSync: true },
    )
    upsertWorkspaceSession(
      {
        id: 'sess-conflict-remote-newer',
        title: 'Stale local title',
        createdAt: 1_700_000_001_000,
        updatedAt: Date.parse('2026-12-10T08:00:00.000Z'),
        context: DEFAULT_WORKSPACE_CONTEXT,
        messages: [],
      },
      { skipCloudSync: true },
    )
    addLibraryAssets(
      [
        {
          id: 'lib-pc-only',
          name: 'pc_drill_plan.pdf',
          size: 2048,
          mimeType: 'application/pdf',
          kind: 'pdf',
          previewExcerpt: 'Bench 4 drill holes',
        },
      ],
      { skipCloudSync: true },
    )

    const uploadedSessionIds: string[] = []
    const uploadedLibraryIds: string[] = []
    let remoteDeletedSessionIds = new Set<string>()

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = (init?.method || 'GET').toUpperCase()

      if (method === 'GET' && url.includes('/rest/v1/mineiq_workspace_sessions')) {
        const rows = [
          {
            id: 'sess-mobile-only',
            user_id: USER_ID,
            title: 'Created on mobile',
            environment: 'general',
            pinned: false,
            messages: [],
            created_at: '2026-12-10T09:00:00.000Z',
            updated_at: '2026-12-10T09:00:00.000Z',
          },
          {
            id: 'sess-conflict-local-newer',
            user_id: USER_ID,
            title: 'Older cloud title',
            environment: 'academy',
            pinned: false,
            messages: [],
            created_at: '2026-12-10T07:00:00.000Z',
            updated_at: '2026-12-10T09:00:00.000Z',
          },
          {
            id: 'sess-conflict-remote-newer',
            user_id: USER_ID,
            title: 'Newer cloud title from mobile',
            environment: 'research',
            pinned: true,
            messages: [],
            created_at: '2026-12-10T07:00:00.000Z',
            updated_at: '2026-12-10T10:45:00.000Z',
          },
        ].filter((r) => !remoteDeletedSessionIds.has(r.id))
        return new Response(JSON.stringify(rows), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      if (method === 'GET' && url.includes('/rest/v1/mineiq_workspace_library')) {
        return new Response(
          JSON.stringify([
            {
              id: 'lib-mobile-only',
              user_id: USER_ID,
              name: 'mobile_assay.csv',
              file_type: 'spreadsheet',
              mime_type: 'text/csv',
              size_bytes: 512,
              preview_text: 'Au g/t',
              thumbnail_url: null,
              session_id: null,
              created_at: '2026-12-10T09:15:00.000Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }

      if (method === 'POST' && url.includes('/rest/v1/mineiq_workspace_sessions')) {
        const rows = JSON.parse(String(init?.body || '[]')) as Array<{ id: string }>
        uploadedSessionIds.push(...rows.map((r) => r.id))
        return new Response(null, { status: 201 })
      }

      if (method === 'POST' && url.includes('/rest/v1/mineiq_workspace_library')) {
        const rows = JSON.parse(String(init?.body || '[]')) as Array<{ id: string }>
        uploadedLibraryIds.push(...rows.map((r) => r.id))
        return new Response(null, { status: 201 })
      }

      return new Response(null, { status: 200 })
    })

    await syncWorkspaceFromCloud(USER_ID)

    // Local-only PC session and newer-local conflict session were pushed up to Supabase
    expect(uploadedSessionIds).toContain('sess-pc-only')
    expect(uploadedSessionIds).toContain('sess-conflict-local-newer')
    expect(uploadedSessionIds).not.toContain('sess-conflict-remote-newer')

    // Local-only PC library item was pushed up to Supabase
    expect(uploadedLibraryIds).toEqual(['lib-pc-only'])

    // Merged local cache now has all 4 sessions with conflict winners by latest updated_at
    const mergedSessions = loadSessions(USER_ID)
    expect(mergedSessions).toHaveLength(4)
    expect(
      mergedSessions.find((s) => s.id === 'sess-conflict-local-newer')?.title,
    ).toBe('Updated locally on PC')
    expect(
      mergedSessions.find((s) => s.id === 'sess-conflict-remote-newer')?.title,
    ).toBe('Newer cloud title from mobile')
    expect(mergedSessions.some((s) => s.id === 'sess-mobile-only')).toBe(true)

    // Merged Library has both PC and mobile items (converged count = 2)
    expect(loadLibraryAssets(USER_ID).map((a) => a.id).sort()).toEqual([
      'lib-mobile-only',
      'lib-pc-only',
    ])

    // Subsequent sync after mobile deletes `sess-mobile-only` removes it cleanly without resurrecting it
    remoteDeletedSessionIds = new Set(['sess-mobile-only'])
    await syncWorkspaceFromCloud(USER_ID)
    expect(
      loadSessions(USER_ID).some((s) => s.id === 'sess-mobile-only'),
    ).toBe(false)
  })
})
