import { normalizeLatexText } from '@/lib/latex-text'
import type { SupportedLanguageCode } from '@/lib/workspace-memory'

export interface BrowserSpeechRecognitionAlternative {
  transcript: string
  confidence: number
}

export interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: BrowserSpeechRecognitionAlternative
}

export interface BrowserSpeechRecognitionResultList {
  readonly length: number
  [index: number]: BrowserSpeechRecognitionResult
}

export interface BrowserSpeechRecognitionEvent {
  readonly resultIndex: number
  readonly results: BrowserSpeechRecognitionResultList
}

export interface BrowserSpeechRecognitionErrorEvent {
  readonly error: string
  readonly message?: string
}

export interface BrowserSpeechRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

export type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition

interface WindowWithSpeech extends Window {
  SpeechRecognition?: BrowserSpeechRecognitionCtor
  webkitSpeechRecognition?: BrowserSpeechRecognitionCtor
}

export function getSpeechRecognitionConstructor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as WindowWithSpeech
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionConstructor())
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.speechSynthesis.speak === 'function' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  )
}

export function resolveVoiceLocale(code: SupportedLanguageCode): string {
  switch (code) {
    case 'sw':
      return 'sw-TZ'
    case 'fr':
      return 'fr-FR'
    case 'es':
      return 'es-ES'
    case 'pt':
      return 'pt-PT'
    case 'en':
    default:
      return 'en-US'
  }
}

export function getVoiceLanguageName(code: SupportedLanguageCode): string {
  switch (code) {
    case 'sw':
      return 'Swahili'
    case 'fr':
      return 'French'
    case 'es':
      return 'Spanish'
    case 'pt':
      return 'Portuguese'
    case 'en':
    default:
      return 'English'
  }
}

/**
 * Appends dictated speech cleanly onto an existing draft without overwriting prior text.
 */
export function appendTranscriptToDraft(
  existingDraft: string,
  transcriptChunk: string,
): string {
  const cleanChunk = transcriptChunk.replace(/\s+/g, ' ').trim()
  if (!cleanChunk) return existingDraft
  if (!existingDraft.trim()) return cleanChunk
  const needsSpace = !/[\s\n]$/.test(existingDraft)
  return `${existingDraft}${needsSpace ? ' ' : ''}${cleanChunk}`
}

export function formatSpeechErrorMessage(errorCode: string): string | null {
  switch (errorCode) {
    case 'aborted':
      return null
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Allow microphone access in your browser settings to use voice input.'
    case 'audio-capture':
      return 'No microphone was detected on this device.'
    case 'no-speech':
      return 'No speech was detected. Tap the microphone and try speaking again.'
    case 'network':
      return 'Voice dictation requires an active internet connection in this browser.'
    default:
      return 'Voice input could not start. Check your microphone and try again.'
  }
}

/**
 * Strips Markdown syntax into clean, natural spoken prose for text-to-speech playback.
 */
export function markdownToSpokenText(markdown: string): string {
  const withoutCharts = markdown.replace(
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
            return `\nChart: ${parsed.title.trim()}.\n`
          }
          return '\nChart visualization.\n'
        }
      } catch {
        // Not valid JSON; check if explicitly tagged mineiq-chart
        if (/^```mineiq-chart/i.test(full)) {
          return '\nChart visualization.\n'
        }
      }
      return full
    },
  )

  const withoutTags = normalizeLatexText(
    withoutCharts
      .replace(/<mineiq_followups>[\s\S]*?<\/mineiq_followups>/gi, '')
      .replace(/\r\n/g, '\n'),
    { forSpeech: true },
  )

  const lines = withoutTags.split('\n')
  const spokenLines: string[] = []
  let inCodeFence = false

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()

    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence
      continue
    }
    if (inCodeFence) {
      if (trimmed) spokenLines.push(trimmed)
      continue
    }

    if (!trimmed) continue

    // Skip horizontal rules and markdown table separator rows
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue
    if (
      trimmed.includes('|') &&
      trimmed
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .every((cell) => /^:?-{2,}:?$/.test(cell.trim()))
    ) {
      continue
    }

    // Format table rows cleanly as spoken clauses
    if (trimmed.includes('|')) {
      const cells = trimmed
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => cleanInlineMarkdown(c.trim()))
        .filter(Boolean)
      if (cells.length > 0) {
        spokenLines.push(`${cells.join(', ')}.`)
      }
      continue
    }

    // Strip heading markers, blockquotes and list bullets
    const stripped = trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^[-*•]\s+/, '')
      .replace(/^\d+[.)]\s+/, '')

    const cleaned = cleanInlineMarkdown(stripped)
    if (!cleaned) continue

    const endsWithPunctuation = /[.!?;:]$/.test(cleaned)
    spokenLines.push(endsWithPunctuation ? cleaned : `${cleaned}.`)
  }

  return spokenLines.join(' ').replace(/\s+/g, ' ').trim()
}

function cleanInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

export function selectVoiceForLanguage(
  voices: readonly SpeechSynthesisVoice[],
  code: SupportedLanguageCode,
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null
  const targetLocale = resolveVoiceLocale(code).toLowerCase()
  const prefix = code.toLowerCase()

  const exact = voices.find((v) => v.lang.toLowerCase() === targetLocale)
  if (exact) return exact

  const regional = voices.find((v) =>
    v.lang.toLowerCase().startsWith(`${prefix}-`),
  )
  if (regional) return regional

  const loose = voices.find((v) => v.lang.toLowerCase().startsWith(prefix))
  return loose ?? null
}

export function stopSpeaking(): void {
  if (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.speechSynthesis.cancel === 'function'
  ) {
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Ignore browser speechSynthesis cancel errors
    }
  }
}

export function speakMarkdownReply(params: {
  text: string
  languageCode: SupportedLanguageCode
  onStart?: () => void
  onEnd?: () => void
  onError?: () => void
}): boolean {
  if (!isSpeechSynthesisSupported()) return false

  const spokenText = markdownToSpokenText(params.text)
  if (!spokenText) return false

  stopSpeaking()

  const utterance = new SpeechSynthesisUtterance(spokenText)
  utterance.lang = resolveVoiceLocale(params.languageCode)
  utterance.rate = 1

  try {
    const voices =
      typeof window.speechSynthesis.getVoices === 'function'
        ? window.speechSynthesis.getVoices()
        : []
    const matched = selectVoiceForLanguage(voices, params.languageCode)
    if (matched) {
      utterance.voice = matched
    }
  } catch {
    // Use browser default voice if getVoices fails
  }

  utterance.onstart = () => {
    params.onStart?.()
  }
  utterance.onend = () => {
    params.onEnd?.()
  }
  utterance.onerror = () => {
    params.onError?.()
  }

  window.speechSynthesis.speak(utterance)
  return true
}
