import { useSyncExternalStore } from 'react'

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/supabase'

export const AUTH_SESSION_STORAGE_KEY = 'mineiq.auth.session.v1'
export const AUTH_EVENT = 'mineiq:auth-session'

const USER_SESSIONS_CACHE_PREFIX = 'mineiq.workspace.sessions.v2.'
const USER_LIBRARY_CACHE_PREFIX = 'mineiq.workspace.library.v2.'
const USER_CLOUD_IDS_PREFIX = 'mineiq.workspace.cloudIds.v2.'
const USER_DELETED_TOMBSTONES_PREFIX = 'mineiq.workspace.deleted.v2.'
const WORKSPACE_ACTIVE_SESSION_KEY = 'mineiq.workspace.activeSession.v1'
const WORKSPACE_NEW_CHAT_COUNT_KEY = 'mineiq.workspace.newChatCount.v1'
const WORKSPACE_USE_IN_CHAT_KEY = 'mineiq.workspace.useInChat.v1'

export function clearUserScopedWorkspaceCaches(userId?: string | null): void {
  if (typeof window === 'undefined') return
  const cleanId = userId?.trim()
  try {
    if (cleanId) {
      window.localStorage.removeItem(`${USER_SESSIONS_CACHE_PREFIX}${cleanId}`)
      window.localStorage.removeItem(`${USER_LIBRARY_CACHE_PREFIX}${cleanId}`)
      window.localStorage.removeItem(`${USER_CLOUD_IDS_PREFIX}${cleanId}`)
      window.localStorage.removeItem(
        `${USER_DELETED_TOMBSTONES_PREFIX}${cleanId}`,
      )
    } else {
      const keysToRemove: string[] = []
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i)
        if (
          key &&
          (key.startsWith(USER_SESSIONS_CACHE_PREFIX) ||
            key.startsWith(USER_LIBRARY_CACHE_PREFIX) ||
            key.startsWith(USER_CLOUD_IDS_PREFIX) ||
            key.startsWith(USER_DELETED_TOMBSTONES_PREFIX))
        ) {
          keysToRemove.push(key)
        }
      }
      for (const key of keysToRemove) {
        window.localStorage.removeItem(key)
      }
    }
    window.localStorage.removeItem(WORKSPACE_ACTIVE_SESSION_KEY)
  } catch {
    // Ignore storage errors in restricted browsing modes
  }

  try {
    window.sessionStorage.removeItem(WORKSPACE_ACTIVE_SESSION_KEY)
    window.sessionStorage.removeItem(WORKSPACE_NEW_CHAT_COUNT_KEY)
    window.sessionStorage.removeItem(WORKSPACE_USE_IN_CHAT_KEY)
  } catch {
    // Ignore sessionStorage errors
  }
}

export interface AuthUserMetadata {
  full_name?: string
  name?: string
  tier?: string
}

export interface AuthUser {
  id: string
  email: string
  user_metadata?: AuthUserMetadata
  app_metadata?: {
    tier?: string
    role?: string
  }
}

export interface AuthSession {
  access_token: string
  refresh_token: string
  expires_at: number
  token_type: string
  user: AuthUser
}

export interface PasswordCheck {
  id: 'length' | 'upper' | 'lower' | 'number' | 'symbol'
  label: string
  met: boolean
}

export interface PasswordStrengthResult {
  valid: boolean
  score: number
  checks: PasswordCheck[]
}

/**
 * Enforces strict sign-up password policy:
 * more than 8 characters (9+), uppercase, lowercase, number and symbol.
 */
export function validatePasswordStrength(
  password: string,
): PasswordStrengthResult {
  const checks: PasswordCheck[] = [
    {
      id: 'length',
      label: 'More than 8 characters (minimum 9)',
      met: password.length > 8,
    },
    {
      id: 'upper',
      label: 'At least one uppercase letter (A to Z)',
      met: /[A-Z]/.test(password),
    },
    {
      id: 'lower',
      label: 'At least one lowercase letter (a to z)',
      met: /[a-z]/.test(password),
    },
    {
      id: 'number',
      label: 'At least one number (0 to 9)',
      met: /[0-9]/.test(password),
    },
    {
      id: 'symbol',
      label: 'At least one symbol (such as !, @, #, $, %)',
      met: /[^A-Za-z0-9\s]/.test(password),
    },
  ]

  const score = checks.filter((c) => c.met).length
  return {
    valid: score === checks.length,
    score,
    checks,
  }
}

/**
 * Guards post-authentication redirect targets to prevent open redirects.
 * Permits only safe internal relative paths under /app, defaulting to /app/workspace.
 */
export function sanitizeRedirectPath(raw: unknown): string {
  const fallback = '/app/workspace'
  if (typeof raw !== 'string') return fallback

  const trimmed = raw.trim()
  if (!trimmed) return fallback

  // Reject protocol-relative URLs, backslashes, control characters, schemes or traversal
  const hasControlChar = Array.from(trimmed).some((ch) => {
    const code = ch.charCodeAt(0)
    return code < 32 || code === 127
  })
  if (
    !trimmed.startsWith('/app') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    hasControlChar ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return fallback
  }

  // Exact /app or /app/ goes straight into the main workspace
  if (trimmed === '/app' || trimmed === '/app/') {
    return fallback
  }

  // Must be a clean /app/... path (with optional safe query string)
  const validPattern =
    /^\/app(\/[a-zA-Z0-9._-]+)+(\?[a-zA-Z0-9._~=&%-]*)?$/
  if (!validPattern.test(trimmed)) {
    return fallback
  }

  return trimmed
}

export function getUserDisplayProfile(user: AuthUser): {
  name: string
  email: string
  tier: string
  initials: string
} {
  const rawName =
    user.user_metadata?.full_name?.trim() ||
    user.user_metadata?.name?.trim() ||
    ''

  const derivedFromEmail = user.email
    ? user.email
        .split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase())
    : 'MINEIQ Member'

  const name = rawName || derivedFromEmail
  const tier =
    user.user_metadata?.tier?.trim() ||
    user.app_metadata?.tier?.trim() ||
    'Member'

  const words = name.split(/\s+/).filter(Boolean)
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
      : name.slice(0, 2).toUpperCase()

  return {
    name,
    email: user.email,
    tier,
    initials: initials || 'MQ',
  }
}

function isValidAuthSession(value: unknown): value is AuthSession {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  if (
    typeof s.access_token !== 'string' ||
    !s.access_token ||
    typeof s.refresh_token !== 'string' ||
    typeof s.expires_at !== 'number' ||
    !s.user ||
    typeof s.user !== 'object'
  ) {
    return false
  }
  const u = s.user as Record<string, unknown>
  return typeof u.id === 'string' && typeof u.email === 'string'
}

function emitAuthChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_EVENT))
  }
}

export function loadAuthSession(): AuthSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isValidAuthSession(parsed)) return null
    return parsed
  } catch {
    return null
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  if (typeof window === 'undefined') return
  try {
    if (session) {
      window.localStorage.setItem(
        AUTH_SESSION_STORAGE_KEY,
        JSON.stringify(session),
      )
    } else {
      window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    }
  } catch {
    // Ignore storage write errors in restricted browsing modes
  }
  emitAuthChange()
}

function getAuthHeaders(accessToken?: string): Record<string, string> {
  if (!SUPABASE_PUBLISHABLE_KEY) {
    throw new Error(
      'Authentication is not configured in this environment. Set VITE_SUPABASE_PUBLISHABLE_KEY in your deployment settings.',
    )
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: SUPABASE_PUBLISHABLE_KEY,
  }
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`
  }
  return headers
}

function normalizeSupabaseSession(
  raw: Record<string, unknown>,
): AuthSession | null {
  const accessToken =
    typeof raw.access_token === 'string' ? raw.access_token : null
  const refreshToken =
    typeof raw.refresh_token === 'string' ? raw.refresh_token : ''
  const expiresIn = typeof raw.expires_in === 'number' ? raw.expires_in : 3600
  const expiresAt =
    typeof raw.expires_at === 'number'
      ? raw.expires_at
      : Math.floor(Date.now() / 1000) + expiresIn
  const userObj = raw.user as Record<string, unknown> | undefined

  if (
    !accessToken ||
    !userObj ||
    typeof userObj.id !== 'string' ||
    typeof userObj.email !== 'string'
  ) {
    return null
  }

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: expiresAt,
    token_type: typeof raw.token_type === 'string' ? raw.token_type : 'bearer',
    user: {
      id: userObj.id,
      email: userObj.email,
      user_metadata:
        (userObj.user_metadata as AuthUserMetadata | undefined) ?? undefined,
      app_metadata:
        (userObj.app_metadata as AuthUser['app_metadata'] | undefined) ??
        undefined,
    },
  }
}

function extractAuthError(data: Record<string, unknown>, status: number): string {
  const raw =
    (typeof data.msg === 'string' && data.msg) ||
    (typeof data.error_description === 'string' && data.error_description) ||
    (typeof data.message === 'string' && data.message) ||
    (typeof data.error === 'string' && data.error) ||
    ''

  if (/invalid login credentials/i.test(raw)) {
    return 'Incorrect email address or password. Please check your details and try again.'
  }
  if (/email not confirmed/i.test(raw)) {
    return 'Please confirm your email address using the verification link sent to your inbox before signing in.'
  }
  if (/user already registered/i.test(raw)) {
    return 'An account with this email address already exists. Please switch to Sign in.'
  }
  if (/rate limit/i.test(raw) || status === 429) {
    return 'Too many authentication attempts. Please wait a moment and try again.'
  }

  return raw || `Authentication request failed (HTTP ${status}).`
}

export async function signUpWithPassword(params: {
  fullName: string
  email: string
  password: string
  captchaToken?: string
}): Promise<{ session: AuthSession | null; requiresEmailConfirmation: boolean }> {
  const strength = validatePasswordStrength(params.password)
  if (!strength.valid) {
    throw new Error(
      'Password must be more than 8 characters and include uppercase letters, lowercase letters, numbers and symbols.',
    )
  }

  const body: Record<string, unknown> = {
    email: params.email.trim().toLowerCase(),
    password: params.password,
    data: {
      full_name: params.fullName.trim(),
    },
  }
  if (params.captchaToken) {
    body.gotrue_meta_security = { captcha_token: params.captchaToken }
  }

  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(body),
  })

  const rawText = await res.text()
  let data: Record<string, unknown>
  try {
    data = JSON.parse(rawText) as Record<string, unknown>
  } catch {
    data = { message: rawText }
  }

  if (!res.ok) {
    throw new Error(extractAuthError(data, res.status))
  }

  const session = normalizeSupabaseSession(data)
  if (session) {
    saveAuthSession(session)
    return { session, requiresEmailConfirmation: false }
  }

  return { session: null, requiresEmailConfirmation: true }
}

export async function signInWithPassword(params: {
  email: string
  password: string
  captchaToken?: string
}): Promise<AuthSession> {
  const body: Record<string, unknown> = {
    email: params.email.trim().toLowerCase(),
    password: params.password,
  }
  if (params.captchaToken) {
    body.gotrue_meta_security = { captcha_token: params.captchaToken }
  }

  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(body),
  })

  const rawText = await res.text()
  let data: Record<string, unknown>
  try {
    data = JSON.parse(rawText) as Record<string, unknown>
  } catch {
    data = { message: rawText }
  }

  if (!res.ok) {
    throw new Error(extractAuthError(data, res.status))
  }

  const session = normalizeSupabaseSession(data)
  if (!session) {
    throw new Error('Authentication succeeded without a valid session payload.')
  }

  saveAuthSession(session)
  return session
}

export async function signOut(): Promise<void> {
  const current = loadAuthSession()
  clearUserScopedWorkspaceCaches(current?.user?.id)
  saveAuthSession(null)

  if (current?.access_token && SUPABASE_PUBLISHABLE_KEY) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: getAuthHeaders(current.access_token),
      })
    } catch {
      // Local session is already cleared; ignore network logout errors
    }
  }
}

export async function refreshSessionIfNeeded(): Promise<AuthSession | null> {
  const current = loadAuthSession()
  if (!current) return null

  const nowSec = Math.floor(Date.now() / 1000)
  // Refresh if token expires within the next 60 seconds
  if (current.expires_at > nowSec + 60) {
    return current
  }

  if (!current.refresh_token || !SUPABASE_PUBLISHABLE_KEY) {
    saveAuthSession(null)
    return null
  }

  try {
    const res = await fetch(
      `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
      {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      },
    )
    if (!res.ok) {
      saveAuthSession(null)
      return null
    }
    const data = (await res.json()) as Record<string, unknown>
    const refreshed = normalizeSupabaseSession(data)
    if (!refreshed) {
      saveAuthSession(null)
      return null
    }
    saveAuthSession(refreshed)
    return refreshed
  } catch {
    return current
  }
}

/* -------------------------------------------------------------------------- */
/* Reactive SSR-safe Auth Hook (useSyncExternalStore)                         */
/* -------------------------------------------------------------------------- */

let cachedRawAuth: string | null | undefined = undefined
let cachedAuthSession: AuthSession | null = null

function getClientAuthSnapshot(): AuthSession | null {
  if (typeof window === 'undefined') return null
  let raw: string | null
  try {
    raw = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY)
  } catch {
    return null
  }

  if (raw !== cachedRawAuth) {
    cachedRawAuth = raw
    cachedAuthSession = loadAuthSession()
  }
  return cachedAuthSession
}

function subscribeAuth(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === AUTH_SESSION_STORAGE_KEY) {
      onChange()
    }
  }
  window.addEventListener(AUTH_EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(AUTH_EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

const noopSubscribe = () => () => {}

export function useAuth(): {
  session: AuthSession | null
  user: AuthUser | null
  isAuthenticated: boolean
  ready: boolean
} {
  const session = useSyncExternalStore(
    subscribeAuth,
    getClientAuthSnapshot,
    () => null,
  )
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )
  return {
    session,
    user: session?.user ?? null,
    isAuthenticated: Boolean(session?.access_token && session.user),
    ready,
  }
}
