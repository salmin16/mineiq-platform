import { loadAuthSession } from '@/lib/auth'
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase'
import type { ChatMessage, ConversationSession } from '@/lib/workspace-sessions'
import {
  recordShareFootprint,
  sanitizeSharePlainText,
  sanitizeSharedText,
} from '@/lib/workspace-share'

export const SHARED_CHATS_STORAGE_KEY = 'mineiq.shared.chats.v1'
export const SHARED_SESSION_MAP_KEY = 'mineiq.shared.sessionMap.v1'

const DEFAULT_PUBLIC_ORIGIN = 'https://mineiq-platform.netlify.app'
const MAX_LOCAL_SHARES = 60
const SUPABASE_TIMEOUT_MS = 6000

export interface SharedChatMessage {
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

export interface SharedChatRecord {
  token: string
  title: string
  messages: SharedChatMessage[]
  createdAt: string
  updatedAt: string
  revoked: boolean
  revokedAt?: string | null
  storage?: 'supabase' | 'local'
}

export type SharedChatLookupResult =
  | { status: 'ready'; record: SharedChatRecord }
  | { status: 'revoked' }
  | { status: 'not-found' }

export interface SocialShareLink {
  id: 'linkedin' | 'facebook' | 'x' | 'threads' | 'reddit'
  label: string
  href: string
}

const VALID_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,64}$/

export function isValidShareToken(token: unknown): token is string {
  return typeof token === 'string' && VALID_TOKEN_PATTERN.test(token.trim())
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * Generates a high-entropy URL-safe share token (192 bits via Web Crypto).
 */
export function generateShareToken(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  ) {
    const bytes = new Uint8Array(24)
    crypto.getRandomValues(bytes)
    let binary = ''
    for (const byte of bytes) {
      binary += String.fromCharCode(byte)
    }
    return btoa(binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
  }

  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `${crypto.randomUUID().replace(/-/g, '')}`
  }

  // Fallback for constrained environments
  const partA = Math.random().toString(36).slice(2)
  const partB = Math.random().toString(36).slice(2)
  const partC = Date.now().toString(36)
  return `${partC}${partA}${partB}`.replace(/[^A-Za-z0-9]/g, '').padEnd(28, 'x')
}

export function buildPublicShareUrl(token: string): string {
  if (!isValidShareToken(token)) {
    throw new Error('Invalid share token.')
  }
  let origin = DEFAULT_PUBLIC_ORIGIN
  if (typeof window !== 'undefined' && window.location?.origin) {
    const candidate = window.location.origin
    if (isSafeHttpUrl(candidate)) {
      origin = candidate
    }
  }
  return `${origin}/share/${encodeURIComponent(token)}`
}

export function buildSocialShareLinks(params: {
  title: string
  url: string
}): SocialShareLink[] {
  if (!isSafeHttpUrl(params.url)) return []
  const cleanTitle =
    sanitizeSharedText(params.title).slice(0, 110) || 'MINEIQ shared chat'
  const shareCopy = `${cleanTitle} — MINEIQ`
  const encUrl = encodeURIComponent(params.url)
  const encTitle = encodeURIComponent(shareCopy)
  const encCombined = encodeURIComponent(`${shareCopy} ${params.url}`)

  return [
    {
      id: 'linkedin',
      label: 'LinkedIn',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encUrl}`,
    },
    {
      id: 'facebook',
      label: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encUrl}`,
    },
    {
      id: 'x',
      label: 'X',
      href: `https://x.com/intent/tweet?text=${encTitle}&url=${encUrl}`,
    },
    {
      id: 'threads',
      label: 'Threads',
      href: `https://www.threads.net/intent/post?text=${encCombined}`,
    },
    {
      id: 'reddit',
      label: 'Reddit',
      href: `https://www.reddit.com/submit?url=${encUrl}&title=${encTitle}`,
    },
  ]
}

export function buildCleanShareExcerpt(
  record: Pick<SharedChatRecord, 'title' | 'messages'>,
  maxLen = 180,
): string {
  const firstAssistant = record.messages.find((m) => m.role === 'assistant')
  const firstUser = record.messages.find((m) => m.role === 'user')
  const source = firstAssistant?.content || firstUser?.content || record.title
  const plain = sanitizeSharePlainText(source)
  if (!plain) return sanitizeSharePlainText(record.title)
  if (plain.length <= maxLen) return plain
  const sliced = plain.slice(0, maxLen)
  const lastSpace = sliced.lastIndexOf(' ')
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim()}…`
}
/**
 * Strips auth tokens, emails, system prompts, error messages, attachments, and
 * internal metadata from a conversation session, keeping only title, messages and timestamps.
 */
export function buildSanitizedSharedMessages(
  session: ConversationSession,
): SharedChatMessage[] {
  const result: SharedChatMessage[] = []
  for (const msg of session.messages) {
    if (msg.error) continue
    const clean = sanitizeSharedText(msg.content)
    if (!clean) continue
    result.push({
      role: msg.role,
      content: clean,
      timestamp:
        typeof msg.timestamp === 'number' && Number.isFinite(msg.timestamp)
          ? msg.timestamp
          : Date.now(),
    })
  }
  return result
}

function isValidSharedMessage(value: unknown): value is SharedChatMessage {
  if (!value || typeof value !== 'object') return false
  const m = value as Record<string, unknown>
  return (
    (m.role === 'user' || m.role === 'assistant') &&
    typeof m.content === 'string' &&
    typeof m.timestamp === 'number'
  )
}

function isValidSharedRecord(value: unknown): value is SharedChatRecord {
  if (!value || typeof value !== 'object') return false
  const r = value as Record<string, unknown>
  return (
    isValidShareToken(r.token) &&
    typeof r.title === 'string' &&
    Array.isArray(r.messages) &&
    r.messages.every(isValidSharedMessage) &&
    typeof r.createdAt === 'string' &&
    typeof r.updatedAt === 'string' &&
    typeof r.revoked === 'boolean'
  )
}

function loadLocalSharedMap(): Record<string, SharedChatRecord> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SHARED_CHATS_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const clean: Record<string, SharedChatRecord> = {}
    for (const [key, val] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (isValidShareToken(key) && isValidSharedRecord(val)) {
        clean[key] = val
      }
    }
    return clean
  } catch {
    return {}
  }
}

function saveLocalSharedMap(map: Record<string, SharedChatRecord>): void {
  if (typeof window === 'undefined') return
  try {
    const entries = Object.values(map)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .slice(0, MAX_LOCAL_SHARES)
    const trimmed: Record<string, SharedChatRecord> = {}
    for (const rec of entries) {
      trimmed[rec.token] = rec
    }
    window.localStorage.setItem(
      SHARED_CHATS_STORAGE_KEY,
      JSON.stringify(trimmed),
    )
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function loadSessionTokenMap(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SHARED_SESSION_MAP_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const out: Record<string, string> = {}
    for (const [sid, token] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (typeof sid === 'string' && isValidShareToken(token)) {
        out[sid] = token
      }
    }
    return out
  } catch {
    return {}
  }
}

function saveSessionTokenMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SHARED_SESSION_MAP_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage errors
  }
}

function getSupabaseRestHeaders(withAuthUser = false): Record<string, string> | null {
  if (!SUPABASE_PUBLISHABLE_KEY || !SUPABASE_URL) return null
  const authSession = withAuthUser ? loadAuthSession() : null
  const bearer = authSession?.access_token || SUPABASE_PUBLISHABLE_KEY
  return {
    'Content-Type': 'application/json',
    apikey: SUPABASE_PUBLISHABLE_KEY,
    Authorization: `Bearer ${bearer}`,
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = SUPABASE_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timerId = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    window.clearTimeout(timerId)
  }
}

/**
 * Synchronously creates or updates a sanitized local public share snapshot
 * so mobile native navigator.share can execute inside the user click gesture.
 */
export function prepareSharedChatSnapshotSync(
  session: ConversationSession,
  options?: { forceNew?: boolean },
): { record: SharedChatRecord; url: string; reused: boolean } {
  const localMap = loadLocalSharedMap()
  const sessionMap = loadSessionTokenMap()

  const existingToken = !options?.forceNew ? sessionMap[session.id] : undefined
  const existingRecord =
    existingToken && localMap[existingToken] && !localMap[existingToken].revoked
      ? localMap[existingToken]
      : null

  const nowIso = new Date().toISOString()
  const token = existingRecord ? existingRecord.token : generateShareToken()
  const cleanTitle =
    sanitizeSharePlainText(session.title).slice(0, 120) || 'MINEIQ conversation'
  const sanitizedMessages = buildSanitizedSharedMessages(session)

  const record: SharedChatRecord = {
    token,
    title: cleanTitle,
    messages: sanitizedMessages,
    createdAt: existingRecord ? existingRecord.createdAt : nowIso,
    updatedAt: nowIso,
    revoked: false,
    revokedAt: null,
    storage: existingRecord?.storage ?? 'local',
  }

  localMap[token] = record
  saveLocalSharedMap(localMap)

  sessionMap[session.id] = token
  saveSessionTokenMap(sessionMap)

  if (!existingRecord) {
    recordShareFootprint({ method: 'public-link', scope: 'full' })
  }

  return {
    record,
    url: buildPublicShareUrl(token),
    reused: Boolean(existingRecord),
  }
}

/**
 * Creates a sanitized public share snapshot containing only a single question
 * and answer turn (never auth tokens, emails, system prompts or full thread history).
 */
export function prepareSharedTurnSnapshotSync(params: {
  question?: string | null
  questionTimestamp?: number
  assistantMessage: ChatMessage
}): { record: SharedChatRecord; url: string } {
  const localMap = loadLocalSharedMap()
  const nowIso = new Date().toISOString()
  const token = generateShareToken()

  const cleanQuestion = params.question
    ? sanitizeSharedText(params.question)
    : ''
  const cleanAnswer = sanitizeSharedText(params.assistantMessage.content)

  const messages: SharedChatMessage[] = []
  if (cleanQuestion) {
    messages.push({
      role: 'user',
      content: cleanQuestion,
      timestamp:
        typeof params.questionTimestamp === 'number' &&
        Number.isFinite(params.questionTimestamp)
          ? params.questionTimestamp
          : params.assistantMessage.timestamp,
    })
  }
  if (cleanAnswer) {
    messages.push({
      role: 'assistant',
      content: cleanAnswer,
      timestamp:
        typeof params.assistantMessage.timestamp === 'number' &&
        Number.isFinite(params.assistantMessage.timestamp)
          ? params.assistantMessage.timestamp
          : Date.now(),
    })
  }

  const derivedTitle = cleanQuestion
    ? sanitizeSharePlainText(cleanQuestion).slice(0, 80)
    : 'MINEIQ question and answer'

  const record: SharedChatRecord = {
    token,
    title: derivedTitle,
    messages,
    createdAt: nowIso,
    updatedAt: nowIso,
    revoked: false,
    revokedAt: null,
    storage: 'local',
  }

  localMap[token] = record
  saveLocalSharedMap(localMap)
  recordShareFootprint({ method: 'public-link', scope: 'latest' })

  return {
    record,
    url: buildPublicShareUrl(token),
  }
}

/**
 * Persists a sanitized share snapshot to Supabase `shared_chats` when configured.
 * Falls back cleanly to localStorage without throwing if Supabase is unavailable.
 */
export async function syncSharedChatToSupabase(
  record: SharedChatRecord,
): Promise<SharedChatRecord> {
  const headers = getSupabaseRestHeaders(true)
  if (!headers) return record

  try {
    const authSession = loadAuthSession()
    const row: Record<string, unknown> = {
      token: record.token,
      title: record.title,
      messages: record.messages,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
      revoked: false,
      revoked_at: null,
    }
    if (authSession?.user?.id) {
      row.owner_id = authSession.user.id
    }

    const res = await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/shared_chats?on_conflict=token`,
      {
        method: 'POST',
        headers: {
          ...headers,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(row),
      },
    )

    if (res.ok) {
      const updated: SharedChatRecord = { ...record, storage: 'supabase' }
      const localMap = loadLocalSharedMap()
      localMap[record.token] = updated
      saveLocalSharedMap(localMap)
      return updated
    }
  } catch {
    // Graceful fallback: localStorage record remains active
  }

  return record
}

/**
 * Revokes an active public share link locally and in Supabase `shared_chats`.
 */
export async function revokeSharedChatLink(
  token: string,
  sessionId?: string,
): Promise<void> {
  if (!isValidShareToken(token)) return
  const nowIso = new Date().toISOString()

  const localMap = loadLocalSharedMap()
  if (localMap[token]) {
    localMap[token] = {
      ...localMap[token],
      revoked: true,
      revokedAt: nowIso,
      updatedAt: nowIso,
    }
    saveLocalSharedMap(localMap)
  }

  if (sessionId) {
    const sessionMap = loadSessionTokenMap()
    if (sessionMap[sessionId] === token) {
      delete sessionMap[sessionId]
      saveSessionTokenMap(sessionMap)
    }
  }

  const headers = getSupabaseRestHeaders(true)
  if (!headers) return

  try {
    await fetchWithTimeout(
      `${SUPABASE_URL}/rest/v1/shared_chats?token=eq.${encodeURIComponent(token)}`,
      {
        method: 'PATCH',
        headers: {
          ...headers,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          revoked: true,
          revoked_at: nowIso,
          updated_at: nowIso,
        }),
      },
    )
  } catch {
    // Local revocation is already enforced
  }
}

/**
 * Resolves a public share token from Supabase `shared_chats` (when configured)
 * with resilient localStorage fallback and strict revocation enforcement.
 */
export async function fetchSharedChatByToken(
  rawToken: string,
): Promise<SharedChatLookupResult> {
  const token = rawToken.trim()
  if (!isValidShareToken(token)) {
    return { status: 'not-found' }
  }

  const localMap = loadLocalSharedMap()
  const localRecord = localMap[token] ?? null

  // If explicitly revoked locally, honour immediately
  if (localRecord?.revoked) {
    return { status: 'revoked' }
  }

  // Try Supabase first when configured so links work across devices and browsers
  const headers = getSupabaseRestHeaders(false)
  if (headers) {
    try {
      const res = await fetchWithTimeout(
        `${SUPABASE_URL}/rest/v1/shared_chats?token=eq.${encodeURIComponent(token)}&select=token,title,messages,created_at,updated_at,revoked,revoked_at&limit=1`,
        {
          method: 'GET',
          headers,
        },
      )

      if (res.ok) {
        const rows: unknown = await res.json()
        if (Array.isArray(rows) && rows.length > 0) {
          const row = rows[0] as Record<string, unknown>
          if (row.revoked === true) {
            return { status: 'revoked' }
          }
          const rawMessages = Array.isArray(row.messages) ? row.messages : []
          const safeMessages: SharedChatMessage[] = rawMessages
            .filter(isValidSharedMessage)
            .map((m) => ({
              role: m.role,
              content: sanitizeSharedText(m.content),
              timestamp: m.timestamp,
            }))
            .filter((m) => m.content.length > 0)

          return {
            status: 'ready',
            record: {
              token,
              title:
                sanitizeSharePlainText(String(row.title || '')).slice(0, 120) ||
                'MINEIQ conversation',
              messages: safeMessages,
              createdAt:
                typeof row.created_at === 'string'
                  ? row.created_at
                  : new Date().toISOString(),
              updatedAt:
                typeof row.updated_at === 'string'
                  ? row.updated_at
                  : new Date().toISOString(),
              revoked: false,
              revokedAt: null,
              storage: 'supabase',
            },
          }
        }
      }
    } catch {
      // Fall through to localStorage fallback
    }
  }

  if (localRecord) {
    return {
      status: 'ready',
      record: {
        ...localRecord,
        title:
          sanitizeSharePlainText(localRecord.title).slice(0, 120) ||
          'MINEIQ conversation',
        messages: localRecord.messages
          .map((m) => ({
            ...m,
            content: sanitizeSharedText(m.content),
          }))
          .filter((m) => m.content.length > 0),
      },
    }
  }

  return { status: 'not-found' }
}

export async function copyPublicShareUrl(url: string): Promise<boolean> {
  if (!isSafeHttpUrl(url)) return false

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url)
      recordShareFootprint({ method: 'clipboard', scope: 'full' })
      return true
    } catch {
      // Fall through to textarea copy
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const input = document.createElement('textarea')
      input.value = url
      input.setAttribute('readonly', '')
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(input)
      if (ok) {
        recordShareFootprint({ method: 'clipboard', scope: 'full' })
        return true
      }
    } catch {
      return false
    }
  }

  return false
}

export async function sharePublicLinkViaNativeBrowser(params: {
  title: string
  text?: string
  url: string
}): Promise<'shared' | 'cancelled' | 'unsupported' | 'failed'> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function'
  ) {
    return 'unsupported'
  }
  if (!isSafeHttpUrl(params.url)) {
    return 'failed'
  }

  try {
    const cleanTitle =
      sanitizeSharePlainText(params.title).slice(0, 100) ||
      'MINEIQ conversation'
    const cleanText = params.text
      ? sanitizeSharePlainText(params.text).slice(0, 220)
      : undefined
    const shareData: ShareData = {
      title: `MINEIQ — ${cleanTitle}`,
      url: params.url,
    }
    if (cleanText) {
      shareData.text = cleanText
    }
    await navigator.share(shareData)
    recordShareFootprint({ method: 'native-share', scope: 'full' })
    return 'shared'
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled'
    }
    return 'failed'
  }
}
