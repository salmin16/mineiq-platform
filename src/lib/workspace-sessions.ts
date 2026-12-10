import { useSyncExternalStore } from 'react'

import { AUTH_EVENT, AUTH_SESSION_STORAGE_KEY, loadAuthSession } from '@/lib/auth'

export const SESSIONS_STORAGE_KEY = 'mineiq.workspace.sessions.v1'
export const SESSIONS_STORAGE_PREFIX = 'mineiq.workspace.sessions.v2.'
export const ACTIVE_SESSION_STORAGE_KEY = 'mineiq.workspace.activeSession.v1'
export const NEW_CHAT_COUNT_STORAGE_KEY = 'mineiq.workspace.newChatCount.v1'

const SESSIONS_EVENT = 'mineiq:workspace-sessions'

export function getUserSessionsStorageKey(userId?: string | null): string {
  const clean = userId?.trim()
  return clean ? `${SESSIONS_STORAGE_PREFIX}${clean}` : SESSIONS_STORAGE_KEY
}

function resolveSessionsStorageKey(explicitUserId?: string | null): string {
  if (explicitUserId !== undefined) {
    return getUserSessionsStorageKey(explicitUserId)
  }
  return getUserSessionsStorageKey(loadAuthSession()?.user?.id)
}

export interface SessionCloudHooks {
  onUpsert?: (session: ConversationSession) => void
  onDelete?: (id: string) => void
}

let sessionCloudHooks: SessionCloudHooks = {}

export function registerSessionCloudHooks(hooks: SessionCloudHooks): void {
  sessionCloudHooks = hooks
}

export const EXPERIENCE_LEVELS = [
  'Beginner',
  'Intermediate',
  'Advanced',
  'Professional',
] as const

export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number]

export interface WorkspaceContextSnapshot {
  environment: string
  specialist: string
  project: string
  level: ExperienceLevel
}

export const DEFAULT_WORKSPACE_CONTEXT: WorkspaceContextSnapshot = {
  environment: 'auto',
  specialist: 'auto',
  project: 'none',
  level: 'Intermediate',
}

export type AttachmentKind =
  | 'image'
  | 'pdf'
  | 'spreadsheet'
  | 'document'
  | 'text'

export interface ChatAttachmentMeta {
  id: string
  name: string
  size: number
  mimeType: string
  kind: AttachmentKind
  thumbnailDataUrl?: string
  previewExcerpt?: string
}

export interface GeneratedImage {
  mimeType: string
  data: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
  safetyCritical?: boolean
  jurisdiction?: string | null
  error?: boolean
  errorCode?: string
  attachments?: ChatAttachmentMeta[]
  images?: GeneratedImage[]
  followUps?: string[]
  feedback?: 'good' | 'bad'
}

export interface ConversationSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  pinned?: boolean
  pinnedAt?: number
  context: WorkspaceContextSnapshot
  messages: ChatMessage[]
}

const MAX_SESSIONS = 50

export function createId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function generateSessionTitle(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim()
  if (!clean) return 'Untitled conversation'
  if (clean.length <= 64) return clean
  const sliced = clean.slice(0, 64)
  const lastSpace = sliced.lastIndexOf(' ')
  return `${(lastSpace > 28 ? sliced.slice(0, lastSpace) : sliced).trim()}…`
}

function isValidLevel(value: unknown): value is ExperienceLevel {
  return (
    typeof value === 'string' &&
    (EXPERIENCE_LEVELS as readonly string[]).includes(value)
  )
}

function isValidMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== 'object') return false
  const m = value as Record<string, unknown>
  return (
    typeof m.id === 'string' &&
    (m.role === 'user' || m.role === 'assistant') &&
    typeof m.content === 'string' &&
    typeof m.timestamp === 'number'
  )
}

function isValidSession(value: unknown): value is ConversationSession {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  if (
    typeof s.id !== 'string' ||
    typeof s.title !== 'string' ||
    typeof s.createdAt !== 'number' ||
    typeof s.updatedAt !== 'number' ||
    !Array.isArray(s.messages)
  ) {
    return false
  }
  const ctx = s.context as Record<string, unknown> | undefined
  if (!ctx || typeof ctx !== 'object') return false
  if (
    typeof ctx.environment !== 'string' ||
    typeof ctx.specialist !== 'string' ||
    typeof ctx.project !== 'string' ||
    !isValidLevel(ctx.level)
  ) {
    return false
  }
  return s.messages.every(isValidMessage)
}

export function sortSessions(
  sessions: ConversationSession[],
): ConversationSession[] {
  return [...sessions].sort((a, b) => {
    const aPinned = Boolean(a.pinned)
    const bPinned = Boolean(b.pinned)
    if (aPinned !== bPinned) return aPinned ? -1 : 1
    if (aPinned && bPinned) {
      const pinDiff = (b.pinnedAt ?? b.updatedAt) - (a.pinnedAt ?? a.updatedAt)
      if (pinDiff !== 0) return pinDiff
    }
    return b.updatedAt - a.updatedAt
  })
}

function loadSessionsFromKey(storageKey: string): ConversationSession[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return sortSessions(parsed.filter(isValidSession))
  } catch {
    return []
  }
}

export function loadSessions(userId?: string | null): ConversationSession[] {
  return loadSessionsFromKey(resolveSessionsStorageKey(userId))
}

export function loadLegacyV1Sessions(): ConversationSession[] {
  return loadSessionsFromKey(SESSIONS_STORAGE_KEY)
}

export function clearLegacyV1Sessions(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(SESSIONS_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}

export function saveSessions(
  sessions: ConversationSession[],
  userId?: string | null,
): void {
  if (typeof window === 'undefined') return
  const storageKey = resolveSessionsStorageKey(userId)
  const trimmed = sortSessions(sessions).slice(0, MAX_SESSIONS)
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(trimmed))
  } catch {
    // If large base64 generated images or thumbnails exceed localStorage quota, persist text/metadata safely
    try {
      const compact = trimmed.map((session) => ({
        ...session,
        messages: session.messages.map((m) => ({
          ...m,
          images: undefined,
          attachments: m.attachments?.map((att) => ({
            ...att,
            thumbnailDataUrl: undefined,
          })),
        })),
      }))
      window.localStorage.setItem(storageKey, JSON.stringify(compact))
    } catch {
      // Ignore storage quota or private-browsing write errors
    }
  }
}

export function clearUserWorkspaceSessionsCache(userId?: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (userId?.trim()) {
      window.localStorage.removeItem(getUserSessionsStorageKey(userId))
    } else {
      window.localStorage.removeItem(resolveSessionsStorageKey())
    }
  } catch {
    // Ignore storage errors
  }
  saveActiveSessionId(null)
  emitStoreChange()
}

export function replaceWorkspaceSessionsFromCloud(
  sessions: ConversationSession[],
  userId?: string | null,
): void {
  saveSessions(sessions, userId)
  const activeId = loadActiveSessionId()
  if (activeId && !sessions.some((s) => s.id === activeId)) {
    saveActiveSessionId(null)
  }
  emitStoreChange()
}

export function loadActiveSessionId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)
  } catch {
    return null
  }
}

export function saveActiveSessionId(id: string | null): void {
  if (typeof window === 'undefined') return
  try {
    // Clean up any legacy localStorage active-session entry so fresh site visits always open clean
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
  try {
    if (id) {
      window.sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, id)
    } else {
      window.sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors
  }
}

export function countUserTurns(messages: ChatMessage[]): number {
  return messages.filter((m) => m.role === 'user').length
}

export function formatSessionTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - timestamp) / 1000))
  if (diffSec < 60) return 'just now'
  const diffMin = Math.round(diffSec / 60)
  if (diffMin < 60) return `${diffMin} min ago`
  const diffHr = Math.round(diffMin / 60)
  if (diffHr < 24) return `${diffHr} h ago`
  const diffDays = Math.round(diffHr / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays} days ago`
  return new Date(timestamp).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  })
}

/* -------------------------------------------------------------------------- */
/* Reactive browser-local store (SSR-safe via useSyncExternalStore)           */
/* -------------------------------------------------------------------------- */

interface StoreSnapshot {
  sessions: ConversationSession[]
  activeSessionId: string | null
  newChatCount: number
}

const SERVER_SNAPSHOT: StoreSnapshot = {
  sessions: [],
  activeSessionId: null,
  newChatCount: 0,
}

let cachedStorageKey: string | undefined = undefined
let cachedRawSessions: string | null | undefined = undefined
let cachedRawActive: string | null | undefined = undefined
let cachedRawNewChatCount: string | null | undefined = undefined
let cachedSnapshot: StoreSnapshot = SERVER_SNAPSHOT

function emitStoreChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSIONS_EVENT))
  }
}

function getClientSnapshot(): StoreSnapshot {
  if (typeof window === 'undefined') return SERVER_SNAPSHOT
  const storageKey = resolveSessionsStorageKey()
  let rawSessions: string | null
  let rawActive: string | null
  let rawNewChatCount: string | null
  try {
    rawSessions = window.localStorage.getItem(storageKey)
    rawActive = window.sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY)
    rawNewChatCount = window.sessionStorage.getItem(NEW_CHAT_COUNT_STORAGE_KEY)
  } catch {
    return SERVER_SNAPSHOT
  }

  if (
    storageKey !== cachedStorageKey ||
    rawSessions !== cachedRawSessions ||
    rawActive !== cachedRawActive ||
    rawNewChatCount !== cachedRawNewChatCount
  ) {
    cachedStorageKey = storageKey
    cachedRawSessions = rawSessions
    cachedRawActive = rawActive
    cachedRawNewChatCount = rawNewChatCount
    const sessions = loadSessionsFromKey(storageKey)
    const activeExists = rawActive
      ? sessions.some((s) => s.id === rawActive)
      : false
    const parsedCount = Number.parseInt(rawNewChatCount ?? '0', 10)
    cachedSnapshot = {
      sessions,
      activeSessionId: activeExists ? rawActive : null,
      newChatCount: Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 0,
    }
  }

  return cachedSnapshot
}

function subscribeStore(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (e: StorageEvent) => {
    if (
      e.key === null ||
      e.key === SESSIONS_STORAGE_KEY ||
      e.key.startsWith(SESSIONS_STORAGE_PREFIX) ||
      e.key === ACTIVE_SESSION_STORAGE_KEY ||
      e.key === AUTH_SESSION_STORAGE_KEY
    ) {
      onChange()
    }
  }
  window.addEventListener(SESSIONS_EVENT, onChange)
  window.addEventListener(AUTH_EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(SESSIONS_EVENT, onChange)
    window.removeEventListener(AUTH_EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

const noopSubscribe = () => () => {}

export function upsertWorkspaceSession(
  session: ConversationSession,
  options?: { skipCloudSync?: boolean },
): void {
  const existing = loadSessions()
  const prev = existing.find((s) => s.id === session.id)
  const merged: ConversationSession = prev
    ? {
        ...session,
        pinned: session.pinned ?? prev.pinned,
        pinnedAt: session.pinnedAt ?? prev.pinnedAt,
      }
    : session
  const filtered = existing.filter((s) => s.id !== session.id)
  saveSessions([merged, ...filtered])
  emitStoreChange()
  if (!options?.skipCloudSync) {
    sessionCloudHooks.onUpsert?.(merged)
  }
}

export function togglePinWorkspaceSession(
  id: string,
  options?: { skipCloudSync?: boolean },
): boolean {
  const existing = loadSessions()
  let nextPinned = false
  let changedSession: ConversationSession | null = null
  const updated = existing.map((session) => {
    if (session.id !== id) return session
    nextPinned = !session.pinned
    const now = Date.now()
    changedSession = {
      ...session,
      pinned: nextPinned,
      pinnedAt: nextPinned ? now : undefined,
      updatedAt: Math.max(session.updatedAt, now),
    }
    return changedSession
  })
  saveSessions(updated)
  emitStoreChange()
  if (!options?.skipCloudSync && changedSession) {
    sessionCloudHooks.onUpsert?.(changedSession)
  }
  return nextPinned
}

export function renameWorkspaceSession(
  id: string,
  nextTitle: string,
  options?: { skipCloudSync?: boolean },
): ConversationSession | null {
  const cleaned = nextTitle.replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!cleaned) return null
  const existing = loadSessions()
  let renamed: ConversationSession | null = null
  const updated = existing.map((session) => {
    if (session.id !== id) return session
    const now = Date.now()
    renamed = {
      ...session,
      title: cleaned,
      updatedAt: Math.max(session.updatedAt, now),
    }
    return renamed
  })
  if (!renamed) return null
  saveSessions(updated)
  emitStoreChange()
  if (!options?.skipCloudSync) {
    sessionCloudHooks.onUpsert?.(renamed)
  }
  return renamed
}

export function deleteWorkspaceSession(
  id: string,
  options?: { skipCloudSync?: boolean },
): void {
  const existing = loadSessions()
  saveSessions(existing.filter((s) => s.id !== id))
  if (loadActiveSessionId() === id) {
    saveActiveSessionId(null)
  }
  emitStoreChange()
  if (!options?.skipCloudSync) {
    sessionCloudHooks.onDelete?.(id)
  }
}

export function setActiveWorkspaceSessionId(id: string | null): void {
  saveActiveSessionId(id)
  emitStoreChange()
}

export function startNewWorkspaceChat(): void {
  saveActiveSessionId(null)
  if (typeof window !== 'undefined') {
    try {
      const prev = Number.parseInt(
        window.sessionStorage.getItem(NEW_CHAT_COUNT_STORAGE_KEY) ?? '0',
        10,
      )
      const next = Number.isFinite(prev) && prev > 0 ? prev + 1 : 1
      window.sessionStorage.setItem(NEW_CHAT_COUNT_STORAGE_KEY, String(next))
    } catch {
      // Ignore sessionStorage errors
    }
  }
  emitStoreChange()
}

export function resetNewChatGreetingCounter(): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(NEW_CHAT_COUNT_STORAGE_KEY)
    } catch {
      // Ignore sessionStorage errors
    }
  }
  emitStoreChange()
}

export function useWorkspaceSessions(): {
  sessions: ConversationSession[]
  activeSessionId: string | null
  newChatCount: number
  ready: boolean
} {
  const snapshot = useSyncExternalStore(
    subscribeStore,
    getClientSnapshot,
    () => SERVER_SNAPSHOT,
  )
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )
  return {
    sessions: snapshot.sessions,
    activeSessionId: snapshot.activeSessionId,
    newChatCount: snapshot.newChatCount,
    ready,
  }
}
