import { normalizeLatexText } from '@/lib/latex-text'
import type { ConversationSession } from '@/lib/workspace-sessions'

export const SHARE_FOOTPRINT_STORAGE_KEY = 'mineiq.security.shareFootprint.v1'

export type ShareScope = 'full' | 'latest'
export type ShareMethod =
  | 'native-share'
  | 'clipboard'
  | 'email'
  | 'download-txt'
  | 'public-link'
  | 'social-linkedin'
  | 'social-facebook'
  | 'social-x'
  | 'social-threads'
  | 'social-reddit'

export interface ShareSecurityFootprint {
  timestamp: string
  method: ShareMethod
  scope: 'full-sanitized' | 'latest-sanitized'
}

export interface SanitizedSharePayload {
  title: string
  text: string
  scope: ShareScope
  turnCount: number
}

const MAX_FOOTPRINT_ENTRIES = 50

const SENSITIVE_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Internal prompt markers or follow-up control tags
  {
    pattern: /<mineiq_followups>[\s\S]*?<\/mineiq_followups>/gi,
    replacement: '',
  },
  {
    pattern:
      /^(?:system_instruction|system prompt|active environment context|adaptive user memory|internal metadata|x-goog-api-key|x-client-info|authorization|apikey)\s*:.*$/gim,
    replacement: '',
  },
  // JWT tokens
  {
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: '[redacted-token]',
  },
  // Bearer headers
  {
    pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
    replacement: 'Bearer [redacted]',
  },
  // Common API keys (Google/Gemini, OpenAI, Supabase publishable/secret keys)
  {
    pattern: /\bAIza[0-9A-Za-z\-_]{25,}\b/g,
    replacement: '[redacted-key]',
  },
  {
    pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
    replacement: '[redacted-key]',
  },
  {
    pattern: /\bsb_(?:publishable|secret)_[A-Za-z0-9_-]{12,}\b/g,
    replacement: '[redacted-key]',
  },
  // Inline secret assignments
  {
    pattern:
      /\b(?:GEMINI_API_KEY|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ACCESS_TOKEN|VITE_SUPABASE_PUBLISHABLE_KEY|access_token|refresh_token|password)\s*[:=]\s*['"]?[^\s'",;]{6,}['"]?/gi,
    replacement: '[redacted-credential]',
  },
  // Private key blocks
  {
    pattern:
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replacement: '[redacted-private-key]',
  },
]

export function sanitizeSharedText(raw: string): string {
  let clean = raw
  for (const { pattern, replacement } of SENSITIVE_PATTERNS) {
    clean = clean.replace(pattern, replacement)
  }

  // Normalize line endings first so per-line HTML cleanup preserves Markdown tables
  clean = clean.replace(/\r\n/g, '\n')

  const cleanedLines = clean.split('\n').map((line) => {
    const isTableLine = /^\s*\|.*\|\s*$/.test(line)
    let next = line
      // Convert <br> inside table cells to a clean separator so table structure stays intact
      .replace(/<br\s*\/?>/gi, isTableLine ? '; ' : '\n')
      .replace(/<\/(?:p|div|li|h[1-6])>/gi, isTableLine ? '; ' : '\n')
      .replace(/<\/?(?:tr|thead|tbody|table)[^>]*>/gi, '\n')
      .replace(/<\/?(?:td|th)[^>]*>/gi, ' ')
      // Strip all remaining raw HTML tags cleanly
      .replace(/<\/?[a-zA-Z][^>]*>/g, '')
      // Decode common HTML entities into clean text (React JSX escapes safely on render)
      .replace(/&nbsp;/gi, ' ')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')

    if (isTableLine) {
      next = next.replace(/[ \t]{2,}/g, ' ')
    }
    return next
  })

  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Produces clean, readable plain text with zero raw HTML or Markdown syntax
 * for share titles, modal preview excerpts and native navigator.share descriptions.
 */
export function sanitizeSharePlainText(raw: string): string {
  const withoutCharts = sanitizeSharedText(raw).replace(
    /```(?:mineiq-chart|json)?\s*\n?(\{[\s\S]*?\})\s*```/gi,
    (full, rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson.trim()) as {
          type?: unknown
          title?: unknown
          series?: unknown
          data?: unknown
        }
        const isChart =
          (parsed.type === 'line' ||
            parsed.type === 'area' ||
            parsed.type === 'bar') &&
          (Array.isArray(parsed.series) || Array.isArray(parsed.data))
        if (isChart) {
          if (typeof parsed.title === 'string' && parsed.title.trim()) {
            return `Chart: ${parsed.title.trim()}.`
          }
          return ''
        }
      } catch {
        if (/^```mineiq-chart/i.test(full)) {
          return ''
        }
      }
      return full
    },
  )

  return normalizeLatexText(withoutCharts)
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildSanitizedSharePayload(
  session: ConversationSession,
  scope: ShareScope = 'full',
): SanitizedSharePayload {
  const cleanTitle =
    sanitizeSharedText(session.title).slice(0, 100) || 'MINEIQ conversation'

  const validMessages = session.messages.filter(
    (m) => !m.error && m.content.trim().length > 0,
  )

  let selectedMessages = validMessages
  if (scope === 'latest') {
    const lastAssistantIdx = [...validMessages]
      .reverse()
      .findIndex((m) => m.role === 'assistant')
    if (lastAssistantIdx !== -1) {
      const actualIdx = validMessages.length - 1 - lastAssistantIdx
      const prevUser =
        actualIdx > 0 && validMessages[actualIdx - 1].role === 'user'
          ? [validMessages[actualIdx - 1]]
          : []
      selectedMessages = [...prevUser, validMessages[actualIdx]]
    } else {
      selectedMessages = validMessages.slice(-2)
    }
  }

  const sections: string[] = [`MINEIQ — ${cleanTitle}`]

  for (const msg of selectedMessages) {
    const body = sanitizeSharedText(msg.content)
    if (!body) continue
    const heading = msg.role === 'user' ? 'Question' : 'MINEIQ Synthesis'
    sections.push(`${heading}:\n${body}`)
  }

  sections.push(
    'Shared from MINEIQ Intelligence Workspace. Verify safety-critical engineering recommendations on site with a competent person.',
  )

  return {
    title: `MINEIQ — ${cleanTitle}`,
    text: sections.join('\n\n'),
    scope,
    turnCount: selectedMessages.length,
  }
}

export function loadShareFootprints(): ShareSecurityFootprint[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(SHARE_FOOTPRINT_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is ShareSecurityFootprint =>
        Boolean(
          entry &&
            typeof entry === 'object' &&
            typeof (entry as ShareSecurityFootprint).timestamp === 'string' &&
            typeof (entry as ShareSecurityFootprint).method === 'string' &&
            typeof (entry as ShareSecurityFootprint).scope === 'string',
        ),
    )
  } catch {
    return []
  }
}

/**
 * Logs strictly non-sensitive audit metadata (timestamp, share method and sanitized scope only).
 * Never persists chat contents, titles, tokens, emails or session identifiers.
 */
export function recordShareFootprint(params: {
  method: ShareMethod
  scope: ShareScope
}): ShareSecurityFootprint {
  const entry: ShareSecurityFootprint = {
    timestamp: new Date().toISOString(),
    method: params.method,
    scope: params.scope === 'latest' ? 'latest-sanitized' : 'full-sanitized',
  }

  if (typeof window !== 'undefined') {
    try {
      const existing = loadShareFootprints()
      const next = [entry, ...existing].slice(0, MAX_FOOTPRINT_ENTRIES)
      window.localStorage.setItem(
        SHARE_FOOTPRINT_STORAGE_KEY,
        JSON.stringify(next),
      )
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  return entry
}

export function canUseNativeShare(): boolean {
  return (
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  )
}

export function isMobileSharePreferred(): boolean {
  if (!canUseNativeShare() || typeof window === 'undefined') return false
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(
    navigator.userAgent || '',
  )
  return coarsePointer || mobileUa
}

export async function shareViaNativeBrowser(
  payload: SanitizedSharePayload,
): Promise<'shared' | 'cancelled' | 'unsupported' | 'failed'> {
  if (!canUseNativeShare()) return 'unsupported'
  try {
    await navigator.share({
      title: payload.title,
      text: payload.text,
    })
    recordShareFootprint({ method: 'native-share', scope: payload.scope })
    return 'shared'
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled'
    }
    return 'failed'
  }
}

export async function copySanitizedShareText(
  payload: SanitizedSharePayload,
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(payload.text)
      recordShareFootprint({ method: 'clipboard', scope: payload.scope })
      return true
    } catch {
      // Fall through to legacy textarea copy
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const area = document.createElement('textarea')
      area.value = payload.text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(area)
      if (ok) {
        recordShareFootprint({ method: 'clipboard', scope: payload.scope })
        return true
      }
    } catch {
      return false
    }
  }

  return false
}

export function buildMailtoShareHref(payload: SanitizedSharePayload): string {
  const subject = encodeURIComponent(payload.title)
  const maxBodyChars = 1800
  const bodyText =
    payload.text.length > maxBodyChars
      ? `${payload.text.slice(0, maxBodyChars).trim()}\n\n[Truncated for email length — use Copy text for the full brief.]`
      : payload.text
  return `mailto:?subject=${subject}&body=${encodeURIComponent(bodyText)}`
}

export function downloadSanitizedShareText(
  payload: SanitizedSharePayload,
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const slug =
    payload.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'mineiq-conversation'
  const blob = new Blob([payload.text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${slug}.txt`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
  recordShareFootprint({ method: 'download-txt', scope: payload.scope })
}
