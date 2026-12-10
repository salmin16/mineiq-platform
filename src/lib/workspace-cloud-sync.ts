import { normalizeWorkspaceEnvironment } from '@/config/workspace-environments'
import {
  AUTH_EVENT,
  loadAuthSession,
  refreshSessionIfNeeded,
} from '@/lib/auth'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase'
import {
  isSafeImagePreviewSrc,
  sanitizeAttachmentName,
} from '@/lib/workspace-attachments'
import {
  clearLegacyV1LibraryAssets,
  loadLegacyV1LibraryAssets,
  loadLibraryAssets,
  registerLibraryCloudHooks,
  replaceWorkspaceLibraryFromCloud,
  type LibraryAsset,
} from '@/lib/workspace-library'
import {
  DEFAULT_WORKSPACE_CONTEXT,
  clearLegacyV1Sessions,
  loadLegacyV1Sessions,
  loadSessions,
  registerSessionCloudHooks,
  replaceWorkspaceSessionsFromCloud,
  sortSessions,
  type AttachmentKind,
  type ChatAttachmentMeta,
  type ChatMessage,
  type ConversationSession,
} from '@/lib/workspace-sessions'
import { sanitizeSharedText } from '@/lib/workspace-share'

const REST_TIMEOUT_MS = 10_000
const MAX_SYNC_SESSIONS = 50
const MAX_SYNC_LIBRARY = 40
const MAX_SYNC_MESSAGES_PER_SESSION = 80
const MAX_PREVIEW_TEXT_CHARS = 8_000
const MAX_THUMBNAIL_URL_CHARS = 180_000
const REALTIME_HEARTBEAT_MS = 25_000
const VISIBILITY_SYNC_MIN_GAP_MS = 1_500
const RECONNECT_BACKOFF_MS = [1_500, 3_000, 6_000, 12_000, 25_000] as const
const CLOUD_IDS_STORAGE_PREFIX = 'mineiq.workspace.cloudIds.v2.'
const DELETED_TOMBSTONES_PREFIX = 'mineiq.workspace.deleted.v2.'
const MAX_TOMBSTONES_PER_TYPE = 200
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000

interface KnownCloudIdsState {
  sessions: string[]
  library: string[]
}

interface DeletedTombstonesState {
  sessions: Record<string, number>
  library: Record<string, number>
}

function loadKnownCloudIds(userId: string): {
  sessions: Set<string>
  library: Set<string>
} {
  if (typeof window === 'undefined') {
    return { sessions: new Set(), library: new Set() }
  }
  try {
    const raw = window.localStorage.getItem(
      `${CLOUD_IDS_STORAGE_PREFIX}${userId}`,
    )
    if (!raw) return { sessions: new Set(), library: new Set() }
    const parsed = JSON.parse(raw) as Partial<KnownCloudIdsState>
    return {
      sessions: new Set(
        Array.isArray(parsed.sessions)
          ? parsed.sessions.filter((s): s is string => typeof s === 'string')
          : [],
      ),
      library: new Set(
        Array.isArray(parsed.library)
          ? parsed.library.filter((s): s is string => typeof s === 'string')
          : [],
      ),
    }
  } catch {
    return { sessions: new Set(), library: new Set() }
  }
}

function saveKnownCloudIds(
  userId: string,
  state: { sessions: Set<string>; library: Set<string> },
): void {
  if (typeof window === 'undefined') return
  try {
    const payload: KnownCloudIdsState = {
      sessions: Array.from(state.sessions).slice(0, MAX_SYNC_SESSIONS * 2),
      library: Array.from(state.library).slice(0, MAX_SYNC_LIBRARY * 2),
    }
    window.localStorage.setItem(
      `${CLOUD_IDS_STORAGE_PREFIX}${userId}`,
      JSON.stringify(payload),
    )
  } catch {
    // Ignore storage errors
  }
}

function pruneTombstoneMap(
  raw: Record<string, number>,
  now: number,
): Record<string, number> {
  const entries = Object.entries(raw)
    .filter(
      ([id, ts]) =>
        typeof id === 'string' &&
        id.length > 0 &&
        typeof ts === 'number' &&
        Number.isFinite(ts) &&
        now - ts <= TOMBSTONE_TTL_MS,
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_TOMBSTONES_PER_TYPE)
  return Object.fromEntries(entries)
}

function loadDeletedTombstones(userId: string): DeletedTombstonesState {
  if (typeof window === 'undefined') {
    return { sessions: {}, library: {} }
  }
  try {
    const raw = window.localStorage.getItem(
      `${DELETED_TOMBSTONES_PREFIX}${userId}`,
    )
    if (!raw) return { sessions: {}, library: {} }
    const parsed = JSON.parse(raw) as Partial<DeletedTombstonesState>
    const now = Date.now()
    return {
      sessions:
        parsed.sessions && typeof parsed.sessions === 'object'
          ? pruneTombstoneMap(parsed.sessions, now)
          : {},
      library:
        parsed.library && typeof parsed.library === 'object'
          ? pruneTombstoneMap(parsed.library, now)
          : {},
    }
  } catch {
    return { sessions: {}, library: {} }
  }
}

function saveDeletedTombstones(
  userId: string,
  state: DeletedTombstonesState,
): void {
  if (typeof window === 'undefined') return
  try {
    const now = Date.now()
    window.localStorage.setItem(
      `${DELETED_TOMBSTONES_PREFIX}${userId}`,
      JSON.stringify({
        sessions: pruneTombstoneMap(state.sessions, now),
        library: pruneTombstoneMap(state.library, now),
      }),
    )
  } catch {
    // Ignore storage errors
  }
}

function recordLocalDeletion(
  userId: string,
  kind: 'sessions' | 'library',
  id: string,
): void {
  const state = loadDeletedTombstones(userId)
  state[kind][id] = Date.now()
  saveDeletedTombstones(userId, state)
}

function clearLocalDeletion(
  userId: string,
  kind: 'sessions' | 'library',
  id: string,
): void {
  const state = loadDeletedTombstones(userId)
  if (id in state[kind]) {
    delete state[kind][id]
    saveDeletedTombstones(userId, state)
  }
}

const VALID_ATTACHMENT_KINDS = new Set<AttachmentKind>([
  'image',
  'pdf',
  'spreadsheet',
  'document',
  'text',
])

export interface CloudSessionRow {
  id: string
  user_id: string
  title: string
  environment: string
  pinned: boolean
  messages: ChatMessage[]
  created_at: string
  updated_at: string
}

export interface CloudLibraryRow {
  id: string
  user_id: string
  name: string
  file_type: AttachmentKind
  mime_type: string
  size_bytes: number
  preview_text: string | null
  thumbnail_url: string | null
  session_id: string | null
  created_at: string
}

interface CloudSyncConfig {
  supabaseUrl: string
  publishableKey: string | undefined
}

let customConfigOverride: CloudSyncConfig | null = null

export function configureWorkspaceCloudSyncForTests(
  config: CloudSyncConfig | null,
): void {
  customConfigOverride = config
}

function getSyncConfig(): CloudSyncConfig {
  if (customConfigOverride) return customConfigOverride
  return {
    supabaseUrl: SUPABASE_URL,
    publishableKey: SUPABASE_PUBLISHABLE_KEY,
  }
}

export function isWorkspaceCloudSyncConfigured(): boolean {
  const cfg = getSyncConfig()
  return Boolean(cfg.supabaseUrl && cfg.publishableKey)
}

function toSafeIso(timestamp: number): string {
  const ms = Number.isFinite(timestamp) && timestamp > 0 ? timestamp : Date.now()
  return new Date(ms).toISOString()
}

function parseTimestampMs(raw: unknown, fallback = Date.now()): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function sanitizeAttachmentMetaForCloud(
  raw: ChatAttachmentMeta,
): ChatAttachmentMeta {
  const safeThumb =
    raw.thumbnailDataUrl &&
    isSafeImagePreviewSrc(raw.thumbnailDataUrl) &&
    raw.thumbnailDataUrl.length <= MAX_THUMBNAIL_URL_CHARS
      ? raw.thumbnailDataUrl
      : undefined

  return {
    id: raw.id.trim().slice(0, 128),
    name: sanitizeAttachmentName(raw.name),
    size: Math.max(0, Math.round(Number.isFinite(raw.size) ? raw.size : 0)),
    mimeType:
      raw.mimeType.trim().slice(0, 120) || 'application/octet-stream',
    kind: VALID_ATTACHMENT_KINDS.has(raw.kind) ? raw.kind : 'document',
    ...(safeThumb ? { thumbnailDataUrl: safeThumb } : {}),
    ...(raw.previewExcerpt
      ? {
          previewExcerpt: sanitizeSharedText(raw.previewExcerpt).slice(0, 140),
        }
      : {}),
  }
}

function sanitizeMessageForCloud(message: ChatMessage): ChatMessage | null {
  const cleanContent = sanitizeSharedText(message.content)
  if (!cleanContent && (!message.attachments || message.attachments.length === 0)) {
    return null
  }

  const sanitized: ChatMessage = {
    id: message.id.trim().slice(0, 128),
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: cleanContent,
    timestamp: Number.isFinite(message.timestamp)
      ? message.timestamp
      : Date.now(),
  }

  if (message.safetyCritical) sanitized.safetyCritical = true
  if (typeof message.jurisdiction === 'string' && message.jurisdiction.trim()) {
    sanitized.jurisdiction = sanitizeSharedText(message.jurisdiction).slice(
      0,
      80,
    )
  }
  if (message.feedback === 'good' || message.feedback === 'bad') {
    sanitized.feedback = message.feedback
  }
  if (Array.isArray(message.followUps) && message.followUps.length > 0) {
    const safeFollowUps = message.followUps
      .filter((item): item is string => typeof item === 'string')
      .map((item) => sanitizeSharedText(item).slice(0, 140))
      .filter(Boolean)
      .slice(0, 3)
    if (safeFollowUps.length > 0) {
      sanitized.followUps = safeFollowUps
    }
  }
  if (Array.isArray(message.attachments) && message.attachments.length > 0) {
    sanitized.attachments = message.attachments
      .slice(0, 5)
      .map(sanitizeAttachmentMetaForCloud)
  }

  return sanitized
}

export function serializeSessionForCloud(
  session: ConversationSession,
  userId: string,
): CloudSessionRow {
  const cleanTitle =
    sanitizeSharedText(session.title).replace(/\s+/g, ' ').trim().slice(0, 180) ||
    'Untitled conversation'
  const cleanMessages = session.messages
    .filter((m) => !m.error)
    .slice(-MAX_SYNC_MESSAGES_PER_SESSION)
    .map(sanitizeMessageForCloud)
    .filter((m): m is ChatMessage => m !== null)

  return {
    id: session.id.trim().slice(0, 128),
    user_id: userId,
    title: cleanTitle,
    environment: normalizeWorkspaceEnvironment(session.context.environment),
    pinned: Boolean(session.pinned),
    messages: cleanMessages,
    created_at: toSafeIso(session.createdAt),
    updated_at: toSafeIso(session.updatedAt),
  }
}

export function parseCloudSessionRow(raw: unknown): ConversationSession | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (typeof row.id !== 'string' || !row.id.trim()) return null

  const title =
    typeof row.title === 'string' && row.title.trim()
      ? sanitizeSharedText(row.title).replace(/\s+/g, ' ').trim().slice(0, 180)
      : 'Untitled conversation'

  const createdAt = parseTimestampMs(row.created_at)
  const updatedAt = parseTimestampMs(row.updated_at, createdAt)
  const environment = normalizeWorkspaceEnvironment(row.environment)
  const pinned = Boolean(row.pinned)

  const rawMessages = Array.isArray(row.messages) ? row.messages : []
  const messages: ChatMessage[] = []
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (
      typeof rec.id !== 'string' ||
      (rec.role !== 'user' && rec.role !== 'assistant') ||
      typeof rec.content !== 'string'
    ) {
      continue
    }
    const clean = sanitizeMessageForCloud({
      id: rec.id,
      role: rec.role,
      content: rec.content,
      timestamp: parseTimestampMs(rec.timestamp, updatedAt),
      safetyCritical: Boolean(rec.safetyCritical),
      jurisdiction:
        typeof rec.jurisdiction === 'string' ? rec.jurisdiction : undefined,
      feedback:
        rec.feedback === 'good' || rec.feedback === 'bad'
          ? rec.feedback
          : undefined,
      followUps: Array.isArray(rec.followUps)
        ? (rec.followUps.filter((f): f is string => typeof f === 'string') as string[])
        : undefined,
      attachments: Array.isArray(rec.attachments)
        ? (rec.attachments.filter(
            (a): a is ChatAttachmentMeta =>
              Boolean(
                a &&
                  typeof a === 'object' &&
                  typeof (a as ChatAttachmentMeta).id === 'string' &&
                  typeof (a as ChatAttachmentMeta).name === 'string',
              ),
          ) as ChatAttachmentMeta[])
        : undefined,
    })
    if (clean) messages.push(clean)
  }

  return {
    id: row.id.trim().slice(0, 128),
    title,
    createdAt,
    updatedAt,
    pinned,
    pinnedAt: pinned ? updatedAt : undefined,
    context: {
      ...DEFAULT_WORKSPACE_CONTEXT,
      environment,
    },
    messages,
  }
}

export function serializeLibraryAssetForCloud(
  asset: LibraryAsset,
  userId: string,
): CloudLibraryRow {
  const safeName = sanitizeAttachmentName(asset.name).slice(0, 180)
  const rawPreview = asset.extractedText?.trim() || asset.previewExcerpt?.trim() || ''
  const cleanPreview = rawPreview
    ? sanitizeSharedText(rawPreview).slice(0, MAX_PREVIEW_TEXT_CHARS)
    : null
  const safeThumb =
    asset.thumbnailDataUrl &&
    isSafeImagePreviewSrc(asset.thumbnailDataUrl) &&
    asset.thumbnailDataUrl.length <= MAX_THUMBNAIL_URL_CHARS
      ? asset.thumbnailDataUrl
      : null

  return {
    id: asset.id.trim().slice(0, 128),
    user_id: userId,
    name: safeName,
    file_type: VALID_ATTACHMENT_KINDS.has(asset.kind) ? asset.kind : 'document',
    mime_type:
      asset.mimeType.trim().slice(0, 120) || 'application/octet-stream',
    size_bytes: Math.max(0, Math.round(Number.isFinite(asset.size) ? asset.size : 0)),
    preview_text: cleanPreview,
    thumbnail_url: safeThumb,
    session_id: asset.sessionId?.trim().slice(0, 128) || null,
    created_at: toSafeIso(asset.uploadedAt),
  }
}

export function parseCloudLibraryRow(raw: unknown): LibraryAsset | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  if (typeof row.id !== 'string' || !row.id.trim()) return null
  if (typeof row.name !== 'string' || !row.name.trim()) return null

  const kind: AttachmentKind = VALID_ATTACHMENT_KINDS.has(
    row.file_type as AttachmentKind,
  )
    ? (row.file_type as AttachmentKind)
    : 'document'
  const rawSize =
    typeof row.size_bytes === 'number'
      ? row.size_bytes
      : typeof row.size_bytes === 'string'
        ? Number(row.size_bytes)
        : 0
  const size = Number.isFinite(rawSize) && rawSize >= 0 ? Math.round(rawSize) : 0
  const mimeType =
    typeof row.mime_type === 'string' && row.mime_type.trim()
      ? row.mime_type.trim().slice(0, 120)
      : 'application/octet-stream'
  const previewText =
    typeof row.preview_text === 'string' && row.preview_text.trim()
      ? sanitizeSharedText(row.preview_text).slice(0, MAX_PREVIEW_TEXT_CHARS)
      : undefined
  const previewExcerpt = previewText
    ? previewText.replace(/\s+/g, ' ').trim().slice(0, 140)
    : undefined
  const thumbnailDataUrl =
    typeof row.thumbnail_url === 'string' &&
    isSafeImagePreviewSrc(row.thumbnail_url)
      ? row.thumbnail_url
      : undefined

  return {
    id: row.id.trim().slice(0, 128),
    name: sanitizeAttachmentName(row.name),
    size,
    mimeType,
    kind,
    uploadedAt: parseTimestampMs(row.created_at),
    thumbnailDataUrl,
    previewExcerpt,
    extractedText: previewText,
    sessionId:
      typeof row.session_id === 'string' && row.session_id.trim()
        ? row.session_id.trim().slice(0, 128)
        : undefined,
  }
}

async function getAuthenticatedRestContext(): Promise<{
  supabaseUrl: string
  publishableKey: string
  accessToken: string
  userId: string
} | null> {
  const cfg = getSyncConfig()
  if (!cfg.supabaseUrl || !cfg.publishableKey) return null

  const session = (await refreshSessionIfNeeded()) ?? loadAuthSession()
  if (!session?.access_token || !session.user?.id) return null

  return {
    supabaseUrl: cfg.supabaseUrl.replace(/\/+$/, ''),
    publishableKey: cfg.publishableKey,
    accessToken: session.access_token,
    userId: session.user.id,
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : undefined
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    if (timer !== undefined) {
      window.clearTimeout(timer)
    }
  }
}

// Track in-flight local mutations so a concurrent initial fetch cannot overwrite brand-new writes
const inFlightSessionUpserts = new Map<string, ConversationSession>()
const inFlightSessionDeletes = new Set<string>()
const inFlightLibraryUpserts = new Map<string, LibraryAsset>()
const inFlightLibraryDeletes = new Set<string>()

export async function fetchCloudSessions(
  expectedUserId?: string,
): Promise<ConversationSession[] | null> {
  const ctx = await getAuthenticatedRestContext()
  if (!ctx) return null
  if (expectedUserId && ctx.userId !== expectedUserId) return null

  try {
    const url = `${ctx.supabaseUrl}/rest/v1/mineiq_workspace_sessions?user_id=eq.${encodeURIComponent(ctx.userId)}&order=pinned.desc,updated_at.desc&limit=${MAX_SYNC_SESSIONS}`
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: {
        apikey: ctx.publishableKey,
        Authorization: `Bearer ${ctx.accessToken}`,
        Accept: 'application/json',
      },
    })
    if (!res.ok) return null
    const data: unknown = await res.json()
    if (!Array.isArray(data)) return null
    return sortSessions(
      data
        .map(parseCloudSessionRow)
        .filter((item): item is ConversationSession => item !== null),
    )
  } catch {
    return null
  }
}

export async function fetchCloudLibraryAssets(
  expectedUserId?: string,
): Promise<LibraryAsset[] | null> {
  const ctx = await getAuthenticatedRestContext()
  if (!ctx) return null
  if (expectedUserId && ctx.userId !== expectedUserId) return null

  try {
    const url = `${ctx.supabaseUrl}/rest/v1/mineiq_workspace_library?user_id=eq.${encodeURIComponent(ctx.userId)}&order=created_at.desc&limit=${MAX_SYNC_LIBRARY}`
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: {
        apikey: ctx.publishableKey,
        Authorization: `Bearer ${ctx.accessToken}`,
        Accept: 'application/json',
      },
    })
    if (!res.ok) return null
    const data: unknown = await res.json()
    if (!Array.isArray(data)) return null
    return data
      .map(parseCloudLibraryRow)
      .filter((item): item is LibraryAsset => item !== null)
      .sort((a, b) => b.uploadedAt - a.uploadedAt)
  } catch {
    return null
  }
}

export async function upsertCloudSessions(
  sessions: readonly ConversationSession[],
): Promise<boolean> {
  if (sessions.length === 0) return true
  const ctx = await getAuthenticatedRestContext()
  if (!ctx) return false

  for (const s of sessions) {
    inFlightSessionDeletes.delete(s.id)
    inFlightSessionUpserts.set(s.id, s)
    clearLocalDeletion(ctx.userId, 'sessions', s.id)
  }

  try {
    const payload = sessions.map((s) => serializeSessionForCloud(s, ctx.userId))
    const res = await fetchWithTimeout(
      `${ctx.supabaseUrl}/rest/v1/mineiq_workspace_sessions?on_conflict=id`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: ctx.publishableKey,
          Authorization: `Bearer ${ctx.accessToken}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(payload),
      },
    )
    if (res.ok) {
      const known = loadKnownCloudIds(ctx.userId)
      for (const s of sessions) known.sessions.add(s.id)
      saveKnownCloudIds(ctx.userId, known)
    }
    return res.ok
  } catch {
    return false
  } finally {
    for (const s of sessions) {
      if (inFlightSessionUpserts.get(s.id) === s) {
        inFlightSessionUpserts.delete(s.id)
      }
    }
  }
}

export async function deleteCloudSession(sessionId: string): Promise<boolean> {
  const ctx = await getAuthenticatedRestContext()
  if (!ctx) return false

  inFlightSessionUpserts.delete(sessionId)
  inFlightSessionDeletes.add(sessionId)
  recordLocalDeletion(ctx.userId, 'sessions', sessionId)

  try {
    const url = `${ctx.supabaseUrl}/rest/v1/mineiq_workspace_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(ctx.userId)}`
    const res = await fetchWithTimeout(url, {
      method: 'DELETE',
      headers: {
        apikey: ctx.publishableKey,
        Authorization: `Bearer ${ctx.accessToken}`,
        Prefer: 'return=minimal',
      },
    })
    if (res.ok) {
      const known = loadKnownCloudIds(ctx.userId)
      known.sessions.delete(sessionId)
      saveKnownCloudIds(ctx.userId, known)
      clearLocalDeletion(ctx.userId, 'sessions', sessionId)
    }
    return res.ok
  } catch {
    return false
  } finally {
    inFlightSessionDeletes.delete(sessionId)
  }
}

export async function upsertCloudLibraryAssets(
  assets: readonly LibraryAsset[],
): Promise<boolean> {
  if (assets.length === 0) return true
  const ctx = await getAuthenticatedRestContext()
  if (!ctx) return false

  for (const a of assets) {
    inFlightLibraryDeletes.delete(a.id)
    inFlightLibraryUpserts.set(a.id, a)
    clearLocalDeletion(ctx.userId, 'library', a.id)
  }

  try {
    const payload = assets.map((a) =>
      serializeLibraryAssetForCloud(a, ctx.userId),
    )
    const res = await fetchWithTimeout(
      `${ctx.supabaseUrl}/rest/v1/mineiq_workspace_library?on_conflict=id`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: ctx.publishableKey,
          Authorization: `Bearer ${ctx.accessToken}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(payload),
      },
    )
    if (res.ok) {
      const known = loadKnownCloudIds(ctx.userId)
      for (const a of assets) known.library.add(a.id)
      saveKnownCloudIds(ctx.userId, known)
    }
    return res.ok
  } catch {
    return false
  } finally {
    for (const a of assets) {
      if (inFlightLibraryUpserts.get(a.id) === a) {
        inFlightLibraryUpserts.delete(a.id)
      }
    }
  }
}

export async function deleteCloudLibraryAsset(assetId: string): Promise<boolean> {
  const ctx = await getAuthenticatedRestContext()
  if (!ctx) return false

  inFlightLibraryUpserts.delete(assetId)
  inFlightLibraryDeletes.add(assetId)
  recordLocalDeletion(ctx.userId, 'library', assetId)

  try {
    const url = `${ctx.supabaseUrl}/rest/v1/mineiq_workspace_library?id=eq.${encodeURIComponent(assetId)}&user_id=eq.${encodeURIComponent(ctx.userId)}`
    const res = await fetchWithTimeout(url, {
      method: 'DELETE',
      headers: {
        apikey: ctx.publishableKey,
        Authorization: `Bearer ${ctx.accessToken}`,
        Prefer: 'return=minimal',
      },
    })
    if (res.ok) {
      const known = loadKnownCloudIds(ctx.userId)
      known.library.delete(assetId)
      saveKnownCloudIds(ctx.userId, known)
      clearLocalDeletion(ctx.userId, 'library', assetId)
    }
    return res.ok
  } catch {
    return false
  } finally {
    inFlightLibraryDeletes.delete(assetId)
  }
}

/**
 * Performs true two-way reconciliation between Supabase and local user-scoped
 * caches (`v2.${userId}` plus any legacy `v1` records):
 *  - Merges remote and local items by `id`.
 *  - Resolves conflicts by latest `updated_at` (or `created_at` for Library).
 *  - Upserts local-only or newer local items up to Supabase so PC and mobile
 *    converge to the exact same chats and Library items/count.
 *  - Respects cross-device deletions (via previously synced IDs and local tombstones)
 *    without resurrecting deleted items, and keeps the fresh welcoming view clean.
 */
export async function syncWorkspaceFromCloud(
  expectedUserId?: string,
): Promise<{ sessionsSynced: boolean; librarySynced: boolean }> {
  const ctx = await getAuthenticatedRestContext()
  if (!ctx || (expectedUserId && ctx.userId !== expectedUserId)) {
    return { sessionsSynced: false, librarySynced: false }
  }

  const userId = ctx.userId
  const [remoteSessions, remoteLibrary] = await Promise.all([
    fetchCloudSessions(userId),
    fetchCloudLibraryAssets(userId),
  ])

  // Verify the same user is still signed in before mutating local cache
  if (loadAuthSession()?.user?.id !== userId) {
    return { sessionsSynced: false, librarySynced: false }
  }

  const knownCloudIds = loadKnownCloudIds(userId)
  const tombstones = loadDeletedTombstones(userId)
  let sessionsSynced = false
  let librarySynced = false

  if (remoteSessions !== null) {
    const remoteById = new Map<string, ConversationSession>()
    for (const remote of remoteSessions) {
      remoteById.set(remote.id, remote)
    }

    // Collect local candidates from both user-scoped v2 and legacy v1
    const localV2 = loadSessions(userId)
    const legacyV1 = loadLegacyV1Sessions()
    const localById = new Map<string, ConversationSession>()
    for (const item of [...legacyV1, ...localV2]) {
      const prev = localById.get(item.id)
      if (!prev || item.updatedAt > prev.updatedAt) {
        localById.set(item.id, item)
      }
    }

    const mergedById = new Map<string, ConversationSession>()
    const sessionsToUpload: ConversationSession[] = []
    const sessionsToDeleteRemote: string[] = []

    // 1. Apply remote rows (honoring any newer pending local delete tombstone)
    for (const remote of remoteSessions) {
      if (inFlightSessionDeletes.has(remote.id)) continue
      const deletedAt = tombstones.sessions[remote.id]
      if (deletedAt !== undefined && deletedAt >= remote.updatedAt) {
        sessionsToDeleteRemote.push(remote.id)
        continue
      }
      if (deletedAt !== undefined && remote.updatedAt > deletedAt) {
        delete tombstones.sessions[remote.id]
      }
      mergedById.set(remote.id, remote)
    }

    // 2. Reconcile local v2 and legacy v1 rows against remote by id + updatedAt
    for (const local of localById.values()) {
      if (inFlightSessionDeletes.has(local.id)) continue
      const deletedAt = tombstones.sessions[local.id]
      if (deletedAt !== undefined && deletedAt >= local.updatedAt) continue

      const remote = remoteById.get(local.id)
      if (remote) {
        if (local.updatedAt > remote.updatedAt) {
          mergedById.set(local.id, local)
          sessionsToUpload.push(local)
        }
      } else {
        // If previously synced to cloud and now missing remotely, another device deleted it
        const deletedRemotely =
          knownCloudIds.sessions.has(local.id) &&
          !inFlightSessionUpserts.has(local.id)
        if (!deletedRemotely) {
          mergedById.set(local.id, local)
          sessionsToUpload.push(local)
        }
      }
    }

    // 3. Preserve any brand-new local writes currently in-flight
    for (const [id, pending] of inFlightSessionUpserts.entries()) {
      const existing = mergedById.get(id)
      if (!existing || pending.updatedAt >= existing.updatedAt) {
        mergedById.set(id, pending)
      }
    }

    let uploadedOk = true
    if (sessionsToUpload.length > 0) {
      uploadedOk = await upsertCloudSessions(sessionsToUpload)
    }
    if (sessionsToDeleteRemote.length > 0) {
      await Promise.all(
        sessionsToDeleteRemote.map((id) => deleteCloudSession(id)),
      )
    }

    if (legacyV1.length > 0 && uploadedOk) {
      clearLegacyV1Sessions()
    }

    if (loadAuthSession()?.user?.id === userId) {
      const nextKnownSessions = new Set<string>(remoteById.keys())
      if (uploadedOk) {
        for (const uploaded of sessionsToUpload) {
          nextKnownSessions.add(uploaded.id)
        }
      }
      for (const deletedId of sessionsToDeleteRemote) {
        nextKnownSessions.delete(deletedId)
        delete tombstones.sessions[deletedId]
      }
      knownCloudIds.sessions = nextKnownSessions
      saveKnownCloudIds(userId, knownCloudIds)
      saveDeletedTombstones(userId, tombstones)

      replaceWorkspaceSessionsFromCloud(
        sortSessions(Array.from(mergedById.values())),
        userId,
      )
      sessionsSynced = true
    }
  }

  if (remoteLibrary !== null) {
    const remoteById = new Map<string, LibraryAsset>()
    for (const remote of remoteLibrary) {
      remoteById.set(remote.id, remote)
    }

    const localV2 = loadLibraryAssets(userId)
    const legacyV1 = loadLegacyV1LibraryAssets()
    const localById = new Map<string, LibraryAsset>()
    for (const item of [...legacyV1, ...localV2]) {
      const prev = localById.get(item.id)
      if (!prev || item.uploadedAt > prev.uploadedAt) {
        localById.set(item.id, item)
      }
    }

    const mergedById = new Map<string, LibraryAsset>()
    const libraryToUpload: LibraryAsset[] = []
    const libraryToDeleteRemote: string[] = []

    // 1. Apply remote Library rows
    for (const remote of remoteLibrary) {
      if (inFlightLibraryDeletes.has(remote.id)) continue
      const deletedAt = tombstones.library[remote.id]
      if (deletedAt !== undefined && deletedAt >= remote.uploadedAt) {
        libraryToDeleteRemote.push(remote.id)
        continue
      }
      if (deletedAt !== undefined && remote.uploadedAt > deletedAt) {
        delete tombstones.library[remote.id]
      }
      mergedById.set(remote.id, remote)
    }

    // 2. Reconcile local v2 and legacy v1 Library rows against remote
    for (const local of localById.values()) {
      if (inFlightLibraryDeletes.has(local.id)) continue
      const deletedAt = tombstones.library[local.id]
      if (deletedAt !== undefined && deletedAt >= local.uploadedAt) continue

      const remote = remoteById.get(local.id)
      if (remote) {
        if (local.uploadedAt > remote.uploadedAt) {
          mergedById.set(local.id, local)
          libraryToUpload.push(local)
        }
      } else {
        const deletedRemotely =
          knownCloudIds.library.has(local.id) &&
          !inFlightLibraryUpserts.has(local.id)
        if (!deletedRemotely) {
          mergedById.set(local.id, local)
          libraryToUpload.push(local)
        }
      }
    }

    // 3. Preserve in-flight local uploads
    for (const [id, pending] of inFlightLibraryUpserts.entries()) {
      mergedById.set(id, pending)
    }

    let uploadedOk = true
    if (libraryToUpload.length > 0) {
      uploadedOk = await upsertCloudLibraryAssets(libraryToUpload)
    }
    if (libraryToDeleteRemote.length > 0) {
      await Promise.all(
        libraryToDeleteRemote.map((id) => deleteCloudLibraryAsset(id)),
      )
    }

    if (legacyV1.length > 0 && uploadedOk) {
      clearLegacyV1LibraryAssets()
    }

    if (loadAuthSession()?.user?.id === userId) {
      const nextKnownLibrary = new Set<string>(remoteById.keys())
      if (uploadedOk) {
        for (const uploaded of libraryToUpload) {
          nextKnownLibrary.add(uploaded.id)
        }
      }
      for (const deletedId of libraryToDeleteRemote) {
        nextKnownLibrary.delete(deletedId)
        delete tombstones.library[deletedId]
      }
      knownCloudIds.library = nextKnownLibrary
      saveKnownCloudIds(userId, knownCloudIds)
      saveDeletedTombstones(userId, tombstones)

      replaceWorkspaceLibraryFromCloud(
        Array.from(mergedById.values()).sort(
          (a, b) => b.uploadedAt - a.uploadedAt,
        ),
        userId,
      )
      librarySynced = true
    }
  }

  return { sessionsSynced, librarySynced }
}

/* -------------------------------------------------------------------------- */
/* Realtime postgres_changes subscription + visibilitychange refetch          */
/* -------------------------------------------------------------------------- */

function buildRealtimeWsUrl(
  supabaseUrl: string,
  publishableKey: string,
): string {
  const wsOrigin = supabaseUrl
    .replace(/\/+$/, '')
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://')
  return `${wsOrigin}/realtime/v1/websocket?apikey=${encodeURIComponent(publishableKey)}&vsn=1.0.0`
}

interface RealtimeChangePayload {
  table: string
  eventType: 'INSERT' | 'UPDATE' | 'DELETE'
  record?: Record<string, unknown>
  oldRecord?: Record<string, unknown>
}

function extractRealtimeChange(rawMessage: string): RealtimeChangePayload | null {
  let msg: unknown
  try {
    msg = JSON.parse(rawMessage)
  } catch {
    return null
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return null
  const frame = msg as Record<string, unknown>
  if (frame.event !== 'postgres_changes') return null

  const payload = frame.payload as Record<string, unknown> | undefined
  if (!payload || typeof payload !== 'object') return null

  // Supabase Realtime v2 nested shape: { payload: { data: { table, type, record, old_record } } }
  const nested =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : payload

  const rawTable =
    typeof nested.table === 'string'
      ? nested.table
      : typeof payload.table === 'string'
        ? payload.table
        : ''
  const rawType = String(
    nested.type ?? nested.eventType ?? payload.eventType ?? '',
  ).toUpperCase()

  if (
    rawTable !== 'mineiq_workspace_sessions' &&
    rawTable !== 'mineiq_workspace_library'
  ) {
    return null
  }
  if (rawType !== 'INSERT' && rawType !== 'UPDATE' && rawType !== 'DELETE') {
    return null
  }

  const record =
    (nested.record as Record<string, unknown> | undefined) ??
    (nested.new as Record<string, unknown> | undefined)
  const oldRecord =
    (nested.old_record as Record<string, unknown> | undefined) ??
    (nested.old as Record<string, unknown> | undefined)

  return {
    table: rawTable,
    eventType: rawType,
    record: record && typeof record === 'object' ? record : undefined,
    oldRecord: oldRecord && typeof oldRecord === 'object' ? oldRecord : undefined,
  }
}

export function applyRealtimeWorkspaceChange(
  userId: string,
  change: RealtimeChangePayload,
): boolean {
  if (loadAuthSession()?.user?.id !== userId) return false

  if (change.table === 'mineiq_workspace_sessions') {
    const known = loadKnownCloudIds(userId)
    if (change.eventType === 'DELETE') {
      const deletedId =
        typeof change.oldRecord?.id === 'string'
          ? change.oldRecord.id
          : typeof change.record?.id === 'string'
            ? change.record.id
            : ''
      if (!deletedId) return false
      known.sessions.delete(deletedId)
      saveKnownCloudIds(userId, known)
      const current = loadSessions(userId)
      const next = current.filter((s) => s.id !== deletedId)
      replaceWorkspaceSessionsFromCloud(next, userId)
      return true
    }

    const parsed = parseCloudSessionRow(change.record)
    if (!parsed) return false
    known.sessions.add(parsed.id)
    saveKnownCloudIds(userId, known)
    clearLocalDeletion(userId, 'sessions', parsed.id)
    const current = loadSessions(userId)
    const filtered = current.filter((s) => s.id !== parsed.id)
    replaceWorkspaceSessionsFromCloud(sortSessions([parsed, ...filtered]), userId)
    return true
  }

  if (change.table === 'mineiq_workspace_library') {
    const known = loadKnownCloudIds(userId)
    if (change.eventType === 'DELETE') {
      const deletedId =
        typeof change.oldRecord?.id === 'string'
          ? change.oldRecord.id
          : typeof change.record?.id === 'string'
            ? change.record.id
            : ''
      if (!deletedId) return false
      known.library.delete(deletedId)
      saveKnownCloudIds(userId, known)
      const current = loadLibraryAssets(userId)
      const next = current.filter((item) => item.id !== deletedId)
      replaceWorkspaceLibraryFromCloud(next, userId)
      return true
    }

    const parsed = parseCloudLibraryRow(change.record)
    if (!parsed) return false
    known.library.add(parsed.id)
    saveKnownCloudIds(userId, known)
    clearLocalDeletion(userId, 'library', parsed.id)
    const current = loadLibraryAssets(userId)
    const filtered = current.filter((item) => item.id !== parsed.id)
    replaceWorkspaceLibraryFromCloud(
      [parsed, ...filtered].sort((a, b) => b.uploadedAt - a.uploadedAt),
      userId,
    )
    return true
  }

  return false
}

class WorkspaceCloudSyncController {
  private readonly userId: string
  private closed = false
  private ws: WebSocket | null = null
  private heartbeatTimer: number | null = null
  private reconnectTimer: number | null = null
  private reconnectAttempt = 0
  private refCounter = 1
  private lastVisibilitySyncAt = 0

  constructor(userId: string) {
    this.userId = userId
  }

  start(): void {
    if (typeof window === 'undefined' || !isWorkspaceCloudSyncConfigured()) {
      return
    }
    this.closed = false
    void syncWorkspaceFromCloud(this.userId)
    void this.connectRealtime()

    document.addEventListener('visibilitychange', this.handleVisibilityChange)
    window.addEventListener('focus', this.handleWindowFocus)
    window.addEventListener('online', this.handleOnline)
    window.addEventListener(AUTH_EVENT, this.handleAuthChange)
  }

  stop(): void {
    this.closed = true
    if (typeof document !== 'undefined') {
      document.removeEventListener(
        'visibilitychange',
        this.handleVisibilityChange,
      )
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', this.handleWindowFocus)
      window.removeEventListener('online', this.handleOnline)
      window.removeEventListener(AUTH_EVENT, this.handleAuthChange)
    }
    this.teardownSocket()
  }

  private nextRef(): string {
    const val = String(this.refCounter)
    this.refCounter += 1
    return val
  }

  private clearTimers(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private teardownSocket(): void {
    this.clearTimers()
    if (this.ws) {
      const sock = this.ws
      this.ws = null
      try {
        sock.onopen = null
        sock.onmessage = null
        sock.onerror = null
        sock.onclose = null
        sock.close()
      } catch {
        // Ignore close errors
      }
    }
  }

  private handleVisibilityChange = (): void => {
    if (this.closed || document.visibilityState !== 'visible') return
    this.triggerResyncAndEnsureSocket()
  }

  private handleWindowFocus = (): void => {
    if (this.closed) return
    this.triggerResyncAndEnsureSocket()
  }

  private handleOnline = (): void => {
    if (this.closed) return
    this.triggerResyncAndEnsureSocket()
  }

  private handleAuthChange = (): void => {
    const current = loadAuthSession()
    if (!current || current.user.id !== this.userId) {
      this.stop()
      return
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({
            topic: `realtime:mineiq-workspace-${this.userId}`,
            event: 'access_token',
            payload: { access_token: current.access_token },
            ref: this.nextRef(),
          }),
        )
      } catch {
        // Ignore send errors; reconnect path will refresh
      }
    }
  }

  private triggerResyncAndEnsureSocket(): void {
    const now = Date.now()
    if (now - this.lastVisibilitySyncAt >= VISIBILITY_SYNC_MIN_GAP_MS) {
      this.lastVisibilitySyncAt = now
      void syncWorkspaceFromCloud(this.userId)
    }
    if (
      !this.ws ||
      this.ws.readyState === WebSocket.CLOSED ||
      this.ws.readyState === WebSocket.CLOSING
    ) {
      this.reconnectAttempt = 0
      void this.connectRealtime()
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer !== null) return
    const delay =
      RECONNECT_BACKOFF_MS[
        Math.min(this.reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)
      ]
    this.reconnectAttempt += 1
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null
      if (!this.closed) {
        void this.connectRealtime()
      }
    }, delay)
  }

  private async connectRealtime(): Promise<void> {
    if (
      this.closed ||
      typeof window === 'undefined' ||
      typeof WebSocket === 'undefined'
    ) {
      return
    }
    const ctx = await getAuthenticatedRestContext()
    if (this.closed || !ctx || ctx.userId !== this.userId) return

    this.teardownSocket()

    const wsUrl = buildRealtimeWsUrl(ctx.supabaseUrl, ctx.publishableKey)
    let socket: WebSocket
    try {
      socket = new WebSocket(wsUrl)
    } catch {
      this.scheduleReconnect()
      return
    }

    this.ws = socket
    const topic = `realtime:mineiq-workspace-${this.userId}`

    socket.onopen = () => {
      if (this.closed || this.ws !== socket) return
      this.reconnectAttempt = 0

      try {
        socket.send(
          JSON.stringify({
            topic,
            event: 'phx_join',
            payload: {
              config: {
                broadcast: { ack: false, self: false },
                presence: { key: '' },
                postgres_changes: [
                  {
                    event: '*',
                    schema: 'public',
                    table: 'mineiq_workspace_sessions',
                    filter: `user_id=eq.${this.userId}`,
                  },
                  {
                    event: '*',
                    schema: 'public',
                    table: 'mineiq_workspace_library',
                    filter: `user_id=eq.${this.userId}`,
                  },
                ],
              },
              access_token: ctx.accessToken,
            },
            ref: this.nextRef(),
          }),
        )
      } catch {
        this.scheduleReconnect()
        return
      }

      this.heartbeatTimer = window.setInterval(() => {
        if (this.closed || this.ws !== socket) return
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.send(
              JSON.stringify({
                topic: 'phoenix',
                event: 'heartbeat',
                payload: {},
                ref: this.nextRef(),
              }),
            )
          } catch {
            // Let onclose trigger reconnect
          }
        }
      }, REALTIME_HEARTBEAT_MS)
    }

    socket.onmessage = (event) => {
      if (this.closed || typeof event.data !== 'string') return
      const change = extractRealtimeChange(event.data)
      if (!change) return
      const applied = applyRealtimeWorkspaceChange(this.userId, change)
      if (!applied) {
        // Fallback: if a DELETE event lacked old_record.id, refetch cleanly
        void syncWorkspaceFromCloud(this.userId)
      }
    }

    socket.onerror = () => {
      // onclose will handle cleanup and reconnect
    }

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null
      }
      this.clearTimers()
      if (!this.closed && loadAuthSession()?.user?.id === this.userId) {
        this.scheduleReconnect()
      }
    }
  }
}

let activeController: WorkspaceCloudSyncController | null = null
let activeControllerUserId: string | null = null
let activeControllerRefCount = 0

/**
 * Acquires a ref-counted cloud sync and Realtime subscription for the signed-in user.
 * Safe to invoke from both AppLayout and WorkspacePage without duplicating sockets or fetches.
 */
export function acquireWorkspaceCloudSync(userId: string): () => void {
  const cleanUserId = userId.trim()
  if (!cleanUserId) return () => {}

  if (activeController && activeControllerUserId !== cleanUserId) {
    activeController.stop()
    activeController = null
    activeControllerUserId = null
    activeControllerRefCount = 0
  }

  if (!activeController) {
    activeController = new WorkspaceCloudSyncController(cleanUserId)
    activeControllerUserId = cleanUserId
    activeControllerRefCount = 0
    activeController.start()
  }

  activeControllerRefCount += 1
  let released = false

  return () => {
    if (released) return
    released = true
    activeControllerRefCount = Math.max(0, activeControllerRefCount - 1)
    if (activeControllerRefCount === 0 && activeController) {
      activeController.stop()
      activeController = null
      activeControllerUserId = null
    }
  }
}

export function stopWorkspaceCloudSync(): void {
  if (activeController) {
    activeController.stop()
    activeController = null
    activeControllerUserId = null
    activeControllerRefCount = 0
  }
}

// Register automatic background cloud persistence hooks for Recents and Library mutations
registerSessionCloudHooks({
  onUpsert: (session) => {
    if (isWorkspaceCloudSyncConfigured()) {
      void upsertCloudSessions([session])
    }
  },
  onDelete: (id) => {
    if (isWorkspaceCloudSyncConfigured()) {
      void deleteCloudSession(id)
    }
  },
})

registerLibraryCloudHooks({
  onAdd: (assets) => {
    if (isWorkspaceCloudSyncConfigured()) {
      void upsertCloudLibraryAssets(assets)
    }
  },
  onRemove: (id) => {
    if (isWorkspaceCloudSyncConfigured()) {
      void deleteCloudLibraryAsset(id)
    }
  },
})
