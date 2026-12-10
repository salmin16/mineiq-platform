import { createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  CornerDownLeft,
  Download,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import {
  AttachmentPreviewCard,
  type AttachmentCardItem,
} from '@/components/app/attachment-preview-cards'
import {
  AttachmentViewerDialog,
  type InspectableAttachment,
} from '@/components/app/attachment-viewer-dialog'
import {
  ShareChatDialog,
  type ActiveShareState,
} from '@/components/app/share-chat-dialog'
import { StructuredReply } from '@/components/app/structured-reply'
import { ActionTooltip } from '@/components/ui/action-tooltip'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import {
  WORKSPACE_ENVIRONMENTS,
  getWorkspaceEnvironmentConfig,
  normalizeWorkspaceEnvironment,
  type DedicatedEnvironmentKey,
} from '@/config/workspace-environments'
import { SPECIALISTS } from '@/config/specialists'
import { SAMPLE_PROJECTS } from '@/fixtures'
import { logActivity } from '@/lib/activity'
import { getUserDisplayProfile, useAuth } from '@/lib/auth'
import { KIND_LABEL, analyseQuery } from '@/lib/intake'
import { normalizeLatexText } from '@/lib/latex-text'
import {
  buildCleanShareExcerpt,
  prepareSharedTurnSnapshotSync,
  sharePublicLinkViaNativeBrowser,
  syncSharedChatToSupabase,
} from '@/lib/shared-chats'
import { SUPABASE_URL, getSupabaseFunctionHeaders } from '@/lib/supabase'
import { buildWorkspaceGreeting } from '@/lib/workspace-greetings'
import { acquireWorkspaceCloudSync } from '@/lib/workspace-cloud-sync'
import {
  addLibraryAssets,
  consumeQueuedLibraryAsset,
  findLibraryAssetById,
  libraryAssetToPendingAttachment,
} from '@/lib/workspace-library'
import {
  isMobileSharePreferred,
  sanitizeSharedText,
} from '@/lib/workspace-share'
import {
  buildAdaptiveUserMemory,
  buildDynamicFollowUpPrompts,
  detectPreferredLanguage,
  detectRecurringMiningInterests,
  type SupportedLanguageCode,
} from '@/lib/workspace-memory'
import {
  appendTranscriptToDraft,
  formatSpeechErrorMessage,
  getSpeechRecognitionConstructor,
  getVoiceLanguageName,
  isSpeechSynthesisSupported,
  resolveVoiceLocale,
  speakMarkdownReply,
  stopSpeaking,
  type BrowserSpeechRecognition,
} from '@/lib/workspace-voice'
import {
  ACCEPTED_FILE_INPUT,
  MAX_ATTACHMENTS,
  parseAttachmentFile,
  revokeAllAttachmentPreviewUrls,
  revokeAttachmentPreviewUrl,
  toAttachmentMeta,
  toAttachmentPayload,
  type PendingAttachment,
} from '@/lib/workspace-attachments'
import {
  downloadGeneratedImage,
  exportSynthesisAsExcel,
  exportSynthesisAsMarkdown,
  exportSynthesisAsPdf,
  exportSynthesisAsPng,
  exportSynthesisAsWord,
} from '@/lib/workspace-export'
import {
  DEFAULT_WORKSPACE_CONTEXT,
  EXPERIENCE_LEVELS,
  createId,
  generateSessionTitle,
  loadSessions,
  setActiveWorkspaceSessionId,
  startNewWorkspaceChat,
  upsertWorkspaceSession,
  useWorkspaceSessions,
  type ChatMessage,
  type ConversationSession,
  type ExperienceLevel,
  type GeneratedImage,
  type WorkspaceContextSnapshot,
} from '@/lib/workspace-sessions'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app/workspace')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { q?: string; env?: DedicatedEnvironmentKey } => {
    const normalizedEnv = normalizeWorkspaceEnvironment(search.env)
    return {
      q:
        typeof search.q === 'string' && search.q.trim()
          ? search.q.slice(0, 4000)
          : undefined,
      env: normalizedEnv === 'general' ? undefined : normalizedEnv,
    }
  },
  head: () => ({ meta: [{ title: 'Intelligence Workspace | MINEIQ' }] }),
  component: WorkspacePage,
})

const TEXT_THINKING_STAGES = [
  'Analysing context…',
  'Working on technical synthesis…',
  'Structuring findings…',
  'Finishing…',
] as const

const CLIENT_RETRY_DELAYS_MS = [1000, 2500] as const
const NETWORK_RETRY_DELAY_MS = 1000
const ATTEMPT_TIMEOUT_MS = 60000
const MAX_OUTGOING_HISTORY_TURNS = 8
const MAX_OUTGOING_TURN_CHARS = 4000
const NEUTRAL_SYNTHESIS_BUSY_MESSAGE =
  'MINEIQ Intelligence Synthesis is temporarily busy. Please try again in a moment.'
const NETWORK_INTERRUPTED_MESSAGE =
  'Connection interrupted while reaching MINEIQ Intelligence Synthesis. Please check your connection and retry.'
const NETWORK_ERROR_PATTERN =
  /load\s+failed|failed\s+to\s+fetch|networkerror|network\s+request\s+failed|fetch\s+failed|internet\s+connection\s+appears\s+to\s+be\s+offline/i
const UPSTREAM_FOOTPRINT_PATTERN =
  /gemini|google|api\b|api[_ ]?key|quota|billing|supabase|deno|stack|traceback|generativelanguage|rate\s*limit|overload|high\s*demand|http\s*\d{3}/i

type SafeDiagnosticCode = 'ENGINE_BUSY' | 'ENGINE_QUOTA' | 'ENGINE_CONFIG'

class WorkspaceAnalysisError extends Error {
  readonly diagnosticCode?: SafeDiagnosticCode
  constructor(message: string, diagnosticCode?: SafeDiagnosticCode) {
    super(message)
    this.name = 'WorkspaceAnalysisError'
    this.diagnosticCode = diagnosticCode
  }
}

function resolveSafeDiagnosticCode(
  status: number,
  rawCode?: string,
): SafeDiagnosticCode | undefined {
  const upper = rawCode?.trim().toUpperCase()
  if (upper === 'ENGINE_BUSY' || upper === 'OVERLOADED') return 'ENGINE_BUSY'
  if (upper === 'ENGINE_QUOTA' || upper === 'QUOTA_EXCEEDED')
    return 'ENGINE_QUOTA'
  if (upper === 'ENGINE_CONFIG' || upper === 'API_KEY_INVALID')
    return 'ENGINE_CONFIG'
  if (status === 503 || status === 502 || status === 504) return 'ENGINE_BUSY'
  if (status === 429) return 'ENGINE_QUOTA'
  if (status === 401 || status === 403 || status === 500) return 'ENGINE_CONFIG'
  return undefined
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'))
  }
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function isNetworkFetchError(err: unknown): boolean {
  if (err instanceof TypeError) return true
  if (err instanceof Error && NETWORK_ERROR_PATTERN.test(err.message)) {
    return true
  }
  return false
}

function sanitizeClientErrorMessage(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim()
  if (NETWORK_ERROR_PATTERN.test(cleaned)) {
    return NETWORK_INTERRUPTED_MESSAGE
  }
  if (!cleaned || UPSTREAM_FOOTPRINT_PATTERN.test(cleaned)) {
    return NEUTRAL_SYNTHESIS_BUSY_MESSAGE
  }
  return cleaned
}

function formatAnalysisErrorMessage(params: {
  status: number
  code?: string
  error?: string
  message?: string
}): string {
  const code = params.code?.toUpperCase()
  const raw = (params.error || params.message || '').trim()

  if (
    code === 'API_KEY_INVALID' ||
    code === 'QUOTA_EXCEEDED' ||
    code === 'OVERLOADED' ||
    code === 'SERVICE_UNAVAILABLE' ||
    code === 'UPSTREAM_ERROR' ||
    code === 'ENGINE_BUSY' ||
    code === 'ENGINE_QUOTA' ||
    code === 'ENGINE_CONFIG' ||
    params.status >= 500 ||
    params.status === 429 ||
    params.status === 401 ||
    params.status === 403
  ) {
    return NEUTRAL_SYNTHESIS_BUSY_MESSAGE
  }

  return sanitizeClientErrorMessage(raw)
}

const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring'

function formatLabel(value: string): string {
  return value.replace(/\s*&\s*/g, ' and ')
}

function EnvironmentModeIcon({
  envKey,
  className,
}: {
  envKey: DedicatedEnvironmentKey
  className?: string
}) {
  const config = WORKSPACE_ENVIRONMENTS.find((e) => e.key === envKey)
  if (!config) return null
  return <config.icon className={className} aria-hidden="true" />
}

export function WorkspacePage() {
  const { q, env: envParam } = Route.useSearch()
  const navigate = useNavigate({ from: '/app/workspace' })

  const { sessions, activeSessionId, newChatCount } = useWorkspaceSessions()
  const { user } = useAuth()
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  )
  const greeting = useMemo(() => {
    const profile = user ? getUserDisplayProfile(user) : null
    return buildWorkspaceGreeting({
      userName: profile?.name,
      sessions,
      newChatCount,
    })
  }, [user, sessions, newChatCount])

  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [isParsingFiles, setIsParsingFiles] = useState(false)
  const [draftContext, setDraftContext] = useState<WorkspaceContextSnapshot>(
    DEFAULT_WORKSPACE_CONTEXT,
  )
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null)
  const [stageIndex, setStageIndex] = useState(0)
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(
    null,
  )
  const [activeTurnShare, setActiveTurnShare] =
    useState<ActiveShareState | null>(null)
  const [inspectingAttachment, setInspectingAttachment] =
    useState<InspectableAttachment | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const threadRef = useRef<HTMLDivElement | null>(null)
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null)
  const handledUrlQueryRef = useRef<string | null>(null)
  const attachmentsRef = useRef<PendingAttachment[]>(attachments)
  const [showScrollToBottom, setShowScrollToBottom] = useState(false)

  useEffect(() => {
    attachmentsRef.current = attachments
  }, [attachments])

  const rawContext = activeSession ? activeSession.context : draftContext
  const activeEnvironment = activeSession
    ? normalizeWorkspaceEnvironment(activeSession.context.environment)
    : envParam
      ? envParam
      : normalizeWorkspaceEnvironment(draftContext.environment)
  const activeEnvConfig = getWorkspaceEnvironmentConfig(activeEnvironment)
  const context = useMemo<WorkspaceContextSnapshot>(
    () => ({
      ...rawContext,
      environment: activeEnvironment,
    }),
    [rawContext, activeEnvironment],
  )
  const isAnalysing =
    pendingSessionId !== null && pendingSessionId === activeSession?.id

  const updateScrollToBottomState = useCallback(() => {
    const el = threadRef.current
    if (!el) {
      setShowScrollToBottom(false)
      return
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setShowScrollToBottom(distanceFromBottom > 120)
  }, [])

  const scrollToBottom = useCallback(() => {
    window.requestAnimationFrame(() => {
      const container = threadRef.current
      if (container && typeof container.scrollTo === 'function') {
        try {
          container.scrollTo({
            top: container.scrollHeight,
            behavior: 'smooth',
          })
          return
        } catch {
          // Fallback below for environments without Element.scrollTo
        }
      }
      const el = bottomAnchorRef.current
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'end' })
      }
    })
  }, [])

  // Cross-device Supabase sync (initial fetch, one-time v1 migration, Realtime and visibilitychange)
  useEffect(() => {
    if (!user?.id) return
    return acquireWorkspaceCloudSync(user.id)
  }, [user?.id])

  // Abort any in-flight request, stop speech playback and revoke object URLs on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      stopSpeaking()
      revokeAllAttachmentPreviewUrls(attachmentsRef.current)
    }
  }, [])

  // Load any asset queued via "Use in chat" from /app/library
  useEffect(() => {
    const queued = consumeQueuedLibraryAsset()
    if (!queued) return
    const pending = libraryAssetToPendingAttachment(queued)
    void Promise.resolve().then(() => {
      setAttachments((prev) => {
        if (prev.some((item) => item.id === pending.id)) return prev
        return [...prev, pending].slice(0, MAX_ATTACHMENTS)
      })
    })
  }, [])

  // Stop speech playback cleanly when switching chats or starting a new chat
  useEffect(() => {
    stopSpeaking()
  }, [activeSessionId])

  // Cycle progressively through thinking stages while awaiting synthesis
  useEffect(() => {
    if (!isAnalysing) return
    const intervalId = window.setInterval(() => {
      setStageIndex((prev) =>
        prev < TEXT_THINKING_STAGES.length - 1 ? prev + 1 : prev,
      )
    }, 2200)
    return () => window.clearInterval(intervalId)
  }, [isAnalysing])

  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList)
      if (files.length === 0) return

      const remainingSlots = MAX_ATTACHMENTS - attachments.length
      if (remainingSlots <= 0) {
        toast.error(
          `You can attach up to ${MAX_ATTACHMENTS} files per message.`,
        )
        return
      }

      const toProcess = files.slice(0, remainingSlots)
      if (files.length > remainingSlots) {
        toast.warning(
          `Only the first ${remainingSlots} file(s) were added (limit ${MAX_ATTACHMENTS} per turn).`,
        )
      }

      setIsParsingFiles(true)
      const parsed: PendingAttachment[] = []
      const errors: string[] = []

      for (const file of toProcess) {
        try {
          const item = await parseAttachmentFile(file)
          parsed.push(item)
        } catch (err) {
          errors.push(
            err instanceof Error
              ? err.message
              : `Could not read “${file.name}”.`,
          )
        }
      }

      if (parsed.length > 0) {
        addLibraryAssets(
          parsed,
          activeSession
            ? { sessionId: activeSession.id, sessionTitle: activeSession.title }
            : undefined,
        )
        setAttachments((prev) => {
          const combined = [...prev, ...parsed]
          const kept = combined.slice(0, MAX_ATTACHMENTS)
          const dropped = combined.slice(MAX_ATTACHMENTS)
          revokeAllAttachmentPreviewUrls(dropped)
          return kept
        })
      }
      for (const msg of errors) {
        toast.error(msg)
      }
      setIsParsingFiles(false)
    },
    [attachments.length, activeSession],
  )

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((item) => item.id === id)
      if (target) {
        revokeAttachmentPreviewUrl(target)
      }
      return prev.filter((item) => item.id !== id)
    })
  }

  const sendMessage = useCallback(
    async (
      rawText: string,
      options?: {
        startNewSession?: boolean
        retrySessionId?: string
        retryPriorMessages?: ChatMessage[]
        overrideContext?: WorkspaceContextSnapshot
        turnAttachments?: PendingAttachment[]
      },
    ) => {
      const turnAttachments = options?.turnAttachments ?? []
      const trimmed = rawText.trim()
      const text =
        trimmed ||
        (turnAttachments.length > 0
          ? `Analyse the attached file${turnAttachments.length === 1 ? '' : 's'} and summarise key mining and engineering findings.`
          : '')

      if (!text) return

      abortRef.current?.abort()
      const sessionController = new AbortController()
      abortRef.current = sessionController

      const now = Date.now()
      const rawEffectiveContext = options?.overrideContext ?? context
      const effectiveEnvironment = normalizeWorkspaceEnvironment(
        rawEffectiveContext.environment,
      )
      const effectiveContext: WorkspaceContextSnapshot = {
        ...rawEffectiveContext,
        environment: effectiveEnvironment,
      }
      const existingSessions = loadSessions()

      let targetSession: ConversationSession
      let priorHistory: Array<{ role: 'user' | 'assistant'; content: string }>

      if (options?.retrySessionId && options.retryPriorMessages) {
        const existing = existingSessions.find(
          (s) => s.id === options.retrySessionId,
        )
        const baseMessages = options.retryPriorMessages
        const historySource =
          baseMessages.length > 0 &&
          baseMessages[baseMessages.length - 1].role === 'user'
            ? baseMessages.slice(0, -1)
            : baseMessages

        priorHistory = historySource
          .filter((m) => !m.error)
          .map((m) => ({ role: m.role, content: m.content }))

        targetSession = existing
          ? {
              ...existing,
              title:
                baseMessages.length === 1 &&
                existing.messages[0] &&
                existing.title ===
                  generateSessionTitle(existing.messages[0].content)
                  ? generateSessionTitle(text)
                  : existing.title,
              updatedAt: now,
              context: effectiveContext,
              messages: baseMessages,
            }
          : {
              id: options.retrySessionId,
              title: generateSessionTitle(text),
              createdAt: now,
              updatedAt: now,
              context: effectiveContext,
              messages: baseMessages,
            }
      } else {
        const currentExisting = options?.startNewSession
          ? null
          : (existingSessions.find((s) => s.id === activeSessionId) ?? null)

        const userMessage: ChatMessage = {
          id: createId(),
          role: 'user',
          content: text,
          timestamp: now,
          attachments:
            turnAttachments.length > 0
              ? turnAttachments.map(toAttachmentMeta)
              : undefined,
        }

        if (currentExisting) {
          priorHistory = currentExisting.messages
            .filter((m) => !m.error)
            .map((m) => ({ role: m.role, content: m.content }))

          targetSession = {
            ...currentExisting,
            updatedAt: now,
            context: effectiveContext,
            messages: [...currentExisting.messages, userMessage],
          }
        } else {
          priorHistory = []
          targetSession = {
            id: createId(),
            title: generateSessionTitle(text),
            createdAt: now,
            updatedAt: now,
            context: effectiveContext,
            messages: [userMessage],
          }
        }
      }

      if (turnAttachments.length > 0) {
        addLibraryAssets(turnAttachments, {
          sessionId: targetSession.id,
          sessionTitle: targetSession.title,
        })
      }

      // Persist immediately and show the user turn in the thread
      upsertWorkspaceSession(targetSession)
      setActiveWorkspaceSessionId(targetSession.id)
      setPendingSessionId(targetSession.id)
      setStageIndex(0)
      scrollToBottom()

      // Silent background intake analysis — enriches payload without UI diagnostic clutter
      const intake = analyseQuery(
        text,
        effectiveContext.specialist === 'auto'
          ? undefined
          : effectiveContext.specialist,
      )
      const selectedProject = SAMPLE_PROJECTS.find(
        (p) => p.id === effectiveContext.project,
      )
      const jurisdiction = intake.jurisdiction ?? selectedProject?.country ?? null
      const missing = jurisdiction
        ? intake.missing.filter((m) => !m.startsWith('Project country'))
        : intake.missing
      const envLabel = getWorkspaceEnvironmentConfig(effectiveEnvironment)?.name
      const specialistName = intake.primary
        ? formatLabel(intake.primary.specialist.name)
        : undefined

      logActivity({
        kind: 'intake',
        title: text.length > 70 ? `${text.slice(0, 70)}…` : text,
        detail: envLabel
          ? `${envLabel} synthesis`
          : specialistName
            ? `Routed to ${specialistName}`
            : 'Intelligence Workspace synthesis',
        to: '/app/workspace',
      })

      const userMemory = buildAdaptiveUserMemory({
        currentPrompt: text,
        sessions: existingSessions,
        activeSessionId: targetSession.id,
      })

      try {
        const trimmedHistory = priorHistory
          .slice(-MAX_OUTGOING_HISTORY_TURNS)
          .map((turn) => ({
            role: turn.role,
            content: turn.content.slice(0, MAX_OUTGOING_TURN_CHARS),
          }))

        const requestPayload = JSON.stringify({
          prompt: text,
          mode: 'text',
          history: trimmedHistory.length > 0 ? trimmedHistory : undefined,
          attachments:
            turnAttachments.length > 0
              ? turnAttachments.map(toAttachmentPayload)
              : undefined,
          environment: effectiveEnvironment,
          specialist: specialistName || 'Automatic Specialist Routing',
          jurisdiction: jurisdiction || undefined,
          commodity:
            intake.commodity || selectedProject?.commodity || undefined,
          miningMethod: selectedProject?.method || undefined,
          units: 'SI',
          experienceLevel: effectiveContext.level,
          queryType: KIND_LABEL[intake.kind],
          edseRequired: intake.edse,
          safetyCritical: intake.safetyCritical,
          missingEvidence: missing,
          userMemory,
        })

        let data: {
          reply?: string
          followUps?: unknown
          images?: GeneratedImage[]
          code?: string
          error?: string
          message?: string
        } = {}

        let networkRetryCount = 0

        for (
          let attempt = 0;
          attempt <= CLIENT_RETRY_DELAYS_MS.length;
          attempt++
        ) {
          const attemptController = new AbortController()
          let attemptTimedOut = false
          const onSessionAbort = () => attemptController.abort()
          if (sessionController.signal.aborted) {
            throw new DOMException('Aborted', 'AbortError')
          }
          sessionController.signal.addEventListener('abort', onSessionAbort, {
            once: true,
          })
          const attemptTimeoutId = window.setTimeout(() => {
            attemptTimedOut = true
            attemptController.abort()
          }, ATTEMPT_TIMEOUT_MS)

          let res: Response
          let rawTextRes: string
          try {
            res = await fetch(`${SUPABASE_URL}/functions/v1/mineiq-analyse`, {
              method: 'POST',
              mode: 'cors',
              cache: 'no-store',
              headers: getSupabaseFunctionHeaders(),
              signal: attemptController.signal,
              body: requestPayload,
            })
            rawTextRes = await res.text()
          } catch (fetchErr) {
            if (sessionController.signal.aborted) {
              throw fetchErr
            }
            if (attemptTimedOut) {
              throw new WorkspaceAnalysisError(
                `The request timed out after ${Math.round(ATTEMPT_TIMEOUT_MS / 1000)} seconds. Check your connection and try again.`,
                'ENGINE_BUSY',
              )
            }
            if (isNetworkFetchError(fetchErr)) {
              if (networkRetryCount < 1) {
                networkRetryCount += 1
                await sleepWithAbort(
                  NETWORK_RETRY_DELAY_MS,
                  sessionController.signal,
                )
                continue
              }
              throw new WorkspaceAnalysisError(
                NETWORK_INTERRUPTED_MESSAGE,
                'ENGINE_BUSY',
              )
            }
            throw fetchErr
          } finally {
            window.clearTimeout(attemptTimeoutId)
            sessionController.signal.removeEventListener(
              'abort',
              onSessionAbort,
            )
          }

          data = {}
          try {
            data = JSON.parse(rawTextRes)
          } catch {
            data = { error: rawTextRes || `HTTP ${res.status}` }
          }

          if (res.ok) {
            break
          }

          const code = data?.code?.toUpperCase()
          const isNonRetryableCode =
            code === 'ENGINE_CONFIG' ||
            code === 'ENGINE_QUOTA' ||
            code === 'API_KEY_INVALID' ||
            code === 'QUOTA_EXCEEDED'
          const isTransientOverload =
            !isNonRetryableCode &&
            (res.status === 502 ||
              res.status === 503 ||
              res.status === 504 ||
              res.status === 429 ||
              code === 'ENGINE_BUSY' ||
              code === 'OVERLOADED')

          if (isTransientOverload && attempt < CLIENT_RETRY_DELAYS_MS.length) {
            await sleepWithAbort(
              CLIENT_RETRY_DELAYS_MS[attempt],
              sessionController.signal,
            )
            continue
          }

          throw new WorkspaceAnalysisError(
            formatAnalysisErrorMessage({
              status: res.status,
              code: data?.code,
              error: data?.error,
              message: data?.message,
            }),
            resolveSafeDiagnosticCode(res.status, data?.code),
          )
        }

        if (!sessionController.signal.aborted) {
          const validImages = Array.isArray(data?.images)
            ? data.images.filter(
                (img): img is GeneratedImage =>
                  Boolean(
                    img &&
                      typeof img.mimeType === 'string' &&
                      typeof img.data === 'string' &&
                      img.data.trim(),
                  ),
              )
            : []

          const serverFollowUps = Array.isArray(data?.followUps)
            ? data.followUps
                .filter(
                  (item): item is string =>
                    typeof item === 'string' && item.trim().length > 0,
                )
                .map((item) =>
                  sanitizeSharedText(item)
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 150),
                )
                .filter(Boolean)
                .slice(0, 3)
            : []

          const replyText =
            String(data?.reply || '').trim() ||
            (validImages.length > 0
              ? 'Generated visual ready below.'
              : 'No response text was returned by the intelligence engine.')

          const assistantMessage: ChatMessage = {
            id: createId(),
            role: 'assistant',
            content: replyText,
            timestamp: Date.now(),
            safetyCritical: intake.safetyCritical,
            jurisdiction,
            images: validImages.length > 0 ? validImages : undefined,
            followUps: serverFollowUps.length > 0 ? serverFollowUps : undefined,
          }

          const latest =
            loadSessions().find((s) => s.id === targetSession.id) ??
            targetSession
          upsertWorkspaceSession({
            ...latest,
            updatedAt: assistantMessage.timestamp,
            messages: [...latest.messages, assistantMessage],
          })
          scrollToBottom()
        }
      } catch (err) {
        if (abortRef.current !== sessionController) {
          return
        }
        const isTimeout =
          err instanceof DOMException && err.name === 'AbortError'
        const message = isTimeout
          ? `The request timed out after ${Math.round(ATTEMPT_TIMEOUT_MS / 1000)} seconds. Check your connection and try again.`
          : isNetworkFetchError(err)
            ? NETWORK_INTERRUPTED_MESSAGE
            : err instanceof Error
              ? sanitizeClientErrorMessage(err.message)
              : NEUTRAL_SYNTHESIS_BUSY_MESSAGE

        const errorCode: SafeDiagnosticCode | undefined =
          err instanceof WorkspaceAnalysisError
            ? err.diagnosticCode
            : 'ENGINE_BUSY'

        const errorMessage: ChatMessage = {
          id: createId(),
          role: 'assistant',
          content: message,
          timestamp: Date.now(),
          error: true,
          errorCode,
        }
        const latest =
          loadSessions().find((s) => s.id === targetSession.id) ?? targetSession
        upsertWorkspaceSession({
          ...latest,
          updatedAt: errorMessage.timestamp,
          messages: [...latest.messages, errorMessage],
        })
        scrollToBottom()
      } finally {
        if (abortRef.current === sessionController) {
          setPendingSessionId(null)
        }
      }
    },
    [activeSessionId, context, scrollToBottom],
  )

  const sendMessageRef = useRef(sendMessage)
  useEffect(() => {
    sendMessageRef.current = sendMessage
  }, [sendMessage])

  // Support deep links from Overview (/app/workspace?q=...) without re-sending on reload
  useEffect(() => {
    if (!q || handledUrlQueryRef.current === q) return
    handledUrlQueryRef.current = q
    void sendMessageRef.current(q, { startNewSession: true })
    void navigate({
      search: (prev) => ({ ...prev, q: undefined }),
      replace: true,
    })
  }, [q, navigate])

  const handleSubmit = () => {
    if (isAnalysing || isParsingFiles) return
    if (!draft.trim() && attachments.length === 0) return
    const nextDraft = draft
    const nextAttachments = attachments
    setDraft('')
    setAttachments([])
    // Release pending blob preview URLs immediately on submit (thread renders compact thumbnails)
    revokeAllAttachmentPreviewUrls(nextAttachments)
    void sendMessage(nextDraft, {
      turnAttachments: nextAttachments,
    })
  }

  const handleRetryError = (errorIndex: number) => {
    if (!activeSession || isAnalysing) return
    const priorMessages = activeSession.messages.slice(0, errorIndex)
    const lastUserMessage = [...priorMessages]
      .reverse()
      .find((m) => m.role === 'user')
    if (!lastUserMessage) return
    void sendMessage(lastUserMessage.content, {
      retrySessionId: activeSession.id,
      retryPriorMessages: priorMessages,
      overrideContext: activeSession.context,
    })
  }

  const handleEditUserMessage = (messageIndex: number, editedText: string) => {
    if (!activeSession || isAnalysing) return
    const cleaned = editedText.trim()
    if (!cleaned) return
    const original = activeSession.messages[messageIndex]
    if (!original || original.role !== 'user') return

    const updatedUserMessage: ChatMessage = {
      ...original,
      content: cleaned,
    }
    const truncatedMessages = [
      ...activeSession.messages.slice(0, messageIndex),
      updatedUserMessage,
    ]

    void sendMessage(cleaned, {
      retrySessionId: activeSession.id,
      retryPriorMessages: truncatedMessages,
      overrideContext: activeSession.context,
    })
  }

  const handleReturnToGeneralChat = () => {
    startNewWorkspaceChat()
    setDraftContext((prev) => ({ ...prev, environment: 'general' }))
    void navigate({
      to: '/app/workspace',
      search: { q: undefined, env: undefined },
    })
  }

  const updateContextField = <K extends keyof WorkspaceContextSnapshot>(
    key: K,
    value: WorkspaceContextSnapshot[K],
  ) => {
    const normalizedValue =
      key === 'environment'
        ? (normalizeWorkspaceEnvironment(value) as WorkspaceContextSnapshot[K])
        : value
    const next = { ...context, [key]: normalizedValue }
    if (activeSession) {
      upsertWorkspaceSession({
        ...activeSession,
        context: next,
      })
    } else {
      setDraftContext(next)
      if (key === 'environment') {
        const envKey = normalizeWorkspaceEnvironment(normalizedValue)
        void navigate({
          to: '/app/workspace',
          search: {
            q: undefined,
            env: envKey === 'general' ? undefined : envKey,
          },
          replace: true,
        })
      }
    }
  }

  const resetContext = () => {
    const resetTarget: WorkspaceContextSnapshot = {
      ...DEFAULT_WORKSPACE_CONTEXT,
      environment: 'general',
    }
    if (activeSession) {
      upsertWorkspaceSession({
        ...activeSession,
        context: resetTarget,
      })
    } else {
      setDraftContext(resetTarget)
      void navigate({
        to: '/app/workspace',
        search: { q: undefined, env: undefined },
        replace: true,
      })
    }
  }

  const messages = useMemo(
    () => activeSession?.messages ?? [],
    [activeSession],
  )
  const hasMessages = messages.length > 0

  // Derive contextual follow-up chips silently from the most recent user turn
  const latestUserMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i]
    }
    return null
  }, [messages])

  const lastMessage =
    messages.length > 0 ? messages[messages.length - 1] : null

  const followUps = useMemo(() => {
    if (
      lastMessage &&
      lastMessage.role === 'assistant' &&
      !lastMessage.error &&
      lastMessage.followUps &&
      lastMessage.followUps.length > 0
    ) {
      return lastMessage.followUps
    }
    if (!latestUserMessage) return []
    const intake = analyseQuery(
      latestUserMessage.content,
      context.specialist === 'auto' ? undefined : context.specialist,
    )
    const selectedProject = SAMPLE_PROJECTS.find(
      (p) => p.id === context.project,
    )
    const jurisdiction = intake.jurisdiction ?? selectedProject?.country ?? null
    const detectedLanguage = detectPreferredLanguage(
      latestUserMessage.content,
      sessions,
    )
    const recurringInterests = detectRecurringMiningInterests(
      sessions,
      latestUserMessage.content,
    )
    return buildDynamicFollowUpPrompts({
      userPrompt: latestUserMessage.content,
      assistantReply:
        lastMessage && lastMessage.role === 'assistant' && !lastMessage.error
          ? lastMessage.content
          : undefined,
      intake,
      jurisdiction,
      languageCode: detectedLanguage.code,
      recurringInterests,
    })
  }, [
    lastMessage,
    latestUserMessage,
    context.specialist,
    context.project,
    sessions,
  ])

  const handleToggleSpeak = useCallback(
    (message: ChatMessage) => {
      if (speakingMessageId === message.id) {
        stopSpeaking()
        setSpeakingMessageId(null)
        return
      }

      if (!isSpeechSynthesisSupported()) {
        toast.error('Read aloud is not supported in this browser.')
        return
      }

      const detected = detectPreferredLanguage(message.content, sessions)
      setSpeakingMessageId(message.id)
      const started = speakMarkdownReply({
        text: message.content,
        languageCode: detected.code,
        onEnd: () => {
          setSpeakingMessageId((current) =>
            current === message.id ? null : current,
          )
        },
        onError: () => {
          setSpeakingMessageId((current) =>
            current === message.id ? null : current,
          )
        },
      })
      if (!started) {
        setSpeakingMessageId(null)
        toast.error('Nothing readable to play for this response.')
      }
    },
    [speakingMessageId, sessions],
  )

  const voiceLanguageCode = useMemo<SupportedLanguageCode>(() => {
    const sample = draft.trim() || latestUserMessage?.content || ''
    return detectPreferredLanguage(sample, sessions).code
  }, [draft, latestUserMessage, sessions])

  const handleFeedbackMessage = useCallback(
    (messageId: string, nextFeedback: 'good' | 'bad') => {
      if (!activeSession) return
      const updatedMessages = activeSession.messages.map((m) => {
        if (m.id !== messageId) return m
        const nextValue = m.feedback === nextFeedback ? undefined : nextFeedback
        return { ...m, feedback: nextValue }
      })
      upsertWorkspaceSession({
        ...activeSession,
        messages: updatedMessages,
      })
    },
    [activeSession],
  )

  const handleShareTurn = useCallback(
    (params: {
      question?: string | null
      questionTimestamp?: number
      assistantMessage: ChatMessage
    }) => {
      const prepared = prepareSharedTurnSnapshotSync(params)
      const shareState: ActiveShareState = {
        turnSource: params,
        record: prepared.record,
        url: prepared.url,
      }

      void syncSharedChatToSupabase(prepared.record).then((synced) => {
        if (synced.storage === 'supabase') {
          setActiveTurnShare((current) =>
            current && current.record.token === synced.token
              ? { ...current, record: synced }
              : current,
          )
        }
      })

      setActiveTurnShare(shareState)
      if (isMobileSharePreferred()) {
        void sharePublicLinkViaNativeBrowser({
          title: prepared.record.title,
          text: buildCleanShareExcerpt(prepared.record, 180),
          url: prepared.url,
        }).then((outcome) => {
          if (outcome === 'shared') {
            toast.success('Public link shared')
            setActiveTurnShare(null)
          }
        })
      }
    },
    [],
  )

  const handleInspectAttachment = useCallback(
    (item: AttachmentCardItem) => {
      const fromLibrary = findLibraryAssetById(item.id)
      const fromPending = attachmentsRef.current.find((a) => a.id === item.id)
      setInspectingAttachment({
        id: item.id,
        name: item.name,
        size: item.size,
        kind: item.kind,
        mimeType: fromPending?.mimeType ?? fromLibrary?.mimeType,
        uploadedAt: fromLibrary?.uploadedAt,
        previewUrl: fromPending?.previewUrl ?? item.previewUrl,
        thumbnailDataUrl:
          item.thumbnailDataUrl ??
          fromPending?.thumbnailDataUrl ??
          fromLibrary?.thumbnailDataUrl,
        previewExcerpt:
          item.previewExcerpt ??
          fromPending?.previewExcerpt ??
          fromLibrary?.previewExcerpt,
        extractedText: fromPending?.extractedText ?? fromLibrary?.extractedText,
        sessionTitle: fromLibrary?.sessionTitle ?? activeSession?.title,
      })
    },
    [activeSession?.title],
  )

  const activeSpeakingMessageId = useMemo(() => {
    if (!speakingMessageId) return null
    return messages.some((m) => m.id === speakingMessageId)
      ? speakingMessageId
      : null
  }, [speakingMessageId, messages])

  const showFollowUps =
    Boolean(
      lastMessage && lastMessage.role === 'assistant' && !lastMessage.error,
    ) && !isAnalysing

  const activeThinkingStages = TEXT_THINKING_STAGES

  return (
    <div
      className={cn(
        'mx-auto flex w-full min-w-0 max-w-3xl flex-col',
        hasMessages
          ? 'h-[calc(100dvh-4.5rem)] sm:h-[calc(100dvh-5rem)]'
          : 'min-h-[calc(100dvh-6.5rem)] justify-center',
      )}
    >
      {/* Clean personalized welcome state OR environment workspace OR chronological multi-turn thread */}
      {!hasMessages ? (
        <div className="flex min-w-0 flex-col gap-5 py-5 sm:gap-6 sm:py-10">
          {activeEnvConfig ? (
            <div className="space-y-2.5 px-0.5 text-center">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span
                  data-testid="active-environment-badge"
                  className="inline-flex items-center gap-1.5 rounded-full border border-gold/45 bg-gold-soft/75 px-3 py-1 text-xs font-medium text-gold-foreground"
                >
                  <EnvironmentModeIcon
                    envKey={activeEnvConfig.key}
                    className="size-3.5 text-gold-strong"
                  />
                  <span>{activeEnvConfig.name}</span>
                </span>
                <button
                  type="button"
                  onClick={handleReturnToGeneralChat}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-border/80 bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
                >
                  <SquarePen
                    className="size-3 text-gold-strong"
                    aria-hidden="true"
                  />
                  <span>New chat</span>
                </button>
              </div>
              <p className="mx-auto max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-[0.95rem]">
                {activeEnvConfig.purpose}
              </p>
            </div>
          ) : (
            <div className="space-y-2 px-1 text-center">
              <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-[2.25rem] sm:leading-tight">
                {greeting.heading}
              </h1>
              {greeting.subtitle ? (
                <p className="mx-auto max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-[0.95rem]">
                  {greeting.subtitle}
                </p>
              ) : null}
            </div>
          )}

          <WorkspaceComposer
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={handleSubmit}
            disabled={isAnalysing}
            attachments={attachments}
            isParsingFiles={isParsingFiles}
            onAddFiles={(files) => void handleAddFiles(files)}
            onRemoveAttachment={handleRemoveAttachment}
            onInspectAttachment={handleInspectAttachment}
            voiceLanguageCode={voiceLanguageCode}
            context={context}
            onEnvironmentChange={(v) => updateContextField('environment', v)}
            onSpecialistChange={(v) => updateContextField('specialist', v)}
            onProjectChange={(v) => updateContextField('project', v)}
            onLevelChange={(v) => updateContextField('level', v)}
            onResetContext={resetContext}
            placeholder={activeEnvConfig?.placeholder ?? 'Ask MINEIQ'}
          />

          {activeEnvConfig ? (
            <section
              aria-label={`${activeEnvConfig.name} starter prompts`}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
            >
              {activeEnvConfig.starters.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  disabled={isAnalysing}
                  onClick={() => void sendMessage(starter.prompt)}
                  className="group flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/80 bg-card/90 p-3.5 text-left transition-colors hover:border-gold/60 hover:bg-card focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 motion-reduce:transition-none"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold leading-snug text-foreground">
                        {starter.title}
                      </span>
                      <CornerDownLeft
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-gold-strong motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="text-[0.74rem] leading-relaxed text-muted-foreground">
                      {starter.summary}
                    </p>
                  </div>
                </button>
              ))}
            </section>
          ) : null}
        </div>
      ) : (
        <>
          {/* Compact active environment mode strip when inside a dedicated environment thread */}
          {activeEnvConfig ? (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
              <span
                data-testid="active-environment-badge"
                className="inline-flex items-center gap-1.5 rounded-full border border-gold/45 bg-gold-soft/75 px-2.5 py-0.5 text-xs font-medium text-gold-foreground"
              >
                <EnvironmentModeIcon
                  envKey={activeEnvConfig.key}
                  className="size-3.5 text-gold-strong"
                />
                <span>{activeEnvConfig.name}</span>
              </span>
              <button
                type="button"
                onClick={handleReturnToGeneralChat}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-border/80 bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
              >
                <SquarePen
                  className="size-3 text-gold-strong"
                  aria-hidden="true"
                />
                <span>New chat</span>
              </button>
            </div>
          ) : null}

          {/* Chronological multi-turn scrollable thread */}
          <div
            ref={threadRef}
            onScroll={updateScrollToBottomState}
            className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pt-2 pr-0.5 pb-6"
            aria-live="polite"
            aria-label="Conversation thread"
          >
            {messages.map((message, index) => {
              if (message.role === 'user') {
                return (
                  <UserMessageTurn
                    key={message.id}
                    message={message}
                    disabled={isAnalysing}
                    onInspectAttachment={handleInspectAttachment}
                    onSaveEdit={(nextText) =>
                      handleEditUserMessage(index, nextText)
                    }
                  />
                )
              }

              const precedingUserMessage = [...messages.slice(0, index)]
                .reverse()
                .find((m) => m.role === 'user')
              const precedingUserPrompt = precedingUserMessage?.content ?? ''
              const isLatestAssistant =
                index === messages.length - 1 && showFollowUps

              return (
                <AssistantMessageCard
                  key={message.id}
                  message={message}
                  prompt={precedingUserPrompt}
                  isSpeaking={activeSpeakingMessageId === message.id}
                  onToggleSpeak={() => handleToggleSpeak(message)}
                  onFeedback={(rating) =>
                    handleFeedbackMessage(message.id, rating)
                  }
                  onShareTurn={() =>
                    handleShareTurn({
                      question: precedingUserPrompt,
                      questionTimestamp: precedingUserMessage?.timestamp,
                      assistantMessage: message,
                    })
                  }
                  onRetry={
                    message.error ? () => handleRetryError(index) : undefined
                  }
                  followUps={isLatestAssistant ? followUps : undefined}
                  onFollowUp={
                    isLatestAssistant
                      ? (pill) => void sendMessage(pill)
                      : undefined
                  }
                />
              )
            })}

            {/* Progressive thinking indicator at the bottom of the thread */}
            {isAnalysing ? (
              <article
                className="rounded-2xl border border-border bg-card p-5 sm:p-7"
                role="status"
                aria-label="Synthesising response"
              >
                <div className="flex items-center gap-2 border-b border-border/70 pb-3.5">
                  <Sparkles
                    className="size-4 text-gold-strong"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-foreground">
                    MINEIQ Intelligence Synthesis
                  </span>
                </div>
                <div className="space-y-4 pt-5">
                  <div className="flex items-center gap-3">
                    <span
                      className="relative flex size-2.5 shrink-0"
                      aria-hidden="true"
                    >
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-75 motion-reduce:animate-none" />
                      <span className="relative inline-flex size-2.5 rounded-full bg-gold-strong" />
                    </span>
                    <span className="text-sm font-medium text-foreground/85">
                      {activeThinkingStages[stageIndex]}
                    </span>
                  </div>
                  <div className="space-y-2.5 pt-1" aria-hidden="true">
                    <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <div className="h-3 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <div className="h-3 w-11/12 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <div className="h-3 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  </div>
                </div>
              </article>
            ) : null}

            <div ref={bottomAnchorRef} className="h-1" aria-hidden="true" />
          </div>

          {/* Docked compact bottom composer with centered floating scroll-to-bottom button */}
          <div className="relative z-20 shrink-0 bg-gradient-to-t from-background via-background/95 to-transparent pt-2 pb-[calc(0.25rem+env(safe-area-inset-bottom))]">
            {showScrollToBottom ? (
              <button
                type="button"
                onClick={scrollToBottom}
                aria-label="Scroll to latest message"
                className="absolute -top-12 left-1/2 z-30 flex size-10 -translate-x-1/2 items-center justify-center rounded-full border border-border/80 bg-card/95 text-foreground shadow-md backdrop-blur transition-colors hover:border-gold/60 hover:bg-card focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:size-9"
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </button>
            ) : null}

            <WorkspaceComposer
              compact
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={handleSubmit}
              disabled={isAnalysing}
              attachments={attachments}
              isParsingFiles={isParsingFiles}
              onAddFiles={(files) => void handleAddFiles(files)}
              onRemoveAttachment={handleRemoveAttachment}
              onInspectAttachment={handleInspectAttachment}
              voiceLanguageCode={voiceLanguageCode}
              context={context}
              onEnvironmentChange={(v) => updateContextField('environment', v)}
              onSpecialistChange={(v) => updateContextField('specialist', v)}
              onProjectChange={(v) => updateContextField('project', v)}
              onLevelChange={(v) => updateContextField('level', v)}
              onResetContext={resetContext}
              placeholder={activeEnvConfig?.placeholder ?? 'Ask MINEIQ'}
            />
          </div>
        </>
      )}

      {/* Shareable public link modal for individual question and answer turns */}
      <ShareChatDialog
        shareState={activeTurnShare}
        onClose={() => setActiveTurnShare(null)}
        onShareStateChange={setActiveTurnShare}
      />

      {/* Click-to-preview modal for uploaded images and documents */}
      <AttachmentViewerDialog
        attachment={inspectingAttachment}
        onClose={() => setInspectingAttachment(null)}
      />
    </div>
  )
}

function UserMessageTurn({
  message,
  disabled,
  onInspectAttachment,
  onSaveEdit,
}: {
  message: ChatMessage
  disabled?: boolean
  onInspectAttachment: (item: AttachmentCardItem) => void
  onSaveEdit: (nextContent: string) => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [editDraft, setEditDraft] = useState(message.content)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!isEditing) return
    const frameId = window.requestAnimationFrame(() => {
      editTextareaRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [isEditing])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(normalizeLatexText(message.content))
      setCopied(true)
      toast.success('Question copied to clipboard')
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy automatically. Select and copy the text.')
    }
  }

  const handleBeginEdit = () => {
    setEditDraft(message.content)
    setIsEditing(true)
  }

  const handleCancelEdit = () => {
    setIsEditing(false)
    setEditDraft(message.content)
  }

  const handleSubmitEdit = () => {
    const cleaned = editDraft.trim()
    if (!cleaned || disabled) return
    setIsEditing(false)
    onSaveEdit(cleaned)
  }

  if (isEditing) {
    return (
      <div className="flex justify-end">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleSubmitEdit()
          }}
          className="w-full min-w-0 rounded-2xl border border-border bg-card p-3 shadow-xs sm:max-w-[90%] sm:p-4"
        >
          <Label htmlFor={`edit-msg-${message.id}`} className="sr-only">
            Edit your question
          </Label>
          <Textarea
            ref={editTextareaRef}
            id={`edit-msg-${message.id}`}
            aria-label="Edit your question"
            value={editDraft}
            onChange={(e) => setEditDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                handleCancelEdit()
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                handleSubmitEdit()
              }
            }}
            rows={3}
            maxLength={4000}
            className="min-h-20 resize-none border-0 bg-transparent px-1 text-base leading-relaxed shadow-none focus-visible:ring-0 sm:text-[0.94rem]"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-2.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleCancelEdit}
              className="min-h-[38px] text-xs sm:min-h-8 sm:h-8"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={disabled || !editDraft.trim()}
              className="min-h-[38px] bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-8 sm:h-8"
            >
              Save and regenerate
              <ArrowUp className="size-3.5 text-gold" />
            </Button>
          </div>
        </form>
      </div>
    )
  }

  return (
    <div className="group flex flex-col items-end gap-1">
      <div className="min-w-0 max-w-[92%] space-y-2.5 rounded-2xl border border-border/60 bg-muted/60 px-4 py-3 text-[0.94rem] leading-relaxed break-words text-foreground sm:max-w-[85%] sm:px-5 sm:py-3.5">
        {message.attachments && message.attachments.length > 0 ? (
          <ul
            className="flex flex-wrap items-start gap-2"
            aria-label="Attached files"
          >
            {message.attachments.map((file) => (
              <li key={file.id} className="max-w-full">
                <AttachmentPreviewCard
                  item={file}
                  variant="message"
                  onInspect={onInspectAttachment}
                />
              </li>
            ))}
          </ul>
        ) : null}
        <p className="whitespace-pre-wrap">{message.content}</p>
      </div>

      <div className="flex items-center gap-1 pr-1 opacity-90 transition-opacity focus-within:opacity-100 motion-reduce:transition-none sm:opacity-0 sm:group-hover:opacity-100">
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy question"
          className="inline-flex min-h-[34px] items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring sm:min-h-7"
        >
          {copied ? (
            <>
              <Check className="size-3.5 text-success" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="size-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={handleBeginEdit}
          aria-label="Edit question"
          className="inline-flex min-h-[34px] items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 sm:min-h-7"
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          <span>Edit</span>
        </button>
      </div>
    </div>
  )
}

function AssistantMessageCard({
  message,
  prompt,
  isSpeaking,
  onToggleSpeak,
  onFeedback,
  onShareTurn,
  onRetry,
  followUps,
  onFollowUp,
}: {
  message: ChatMessage
  prompt: string
  isSpeaking: boolean
  onToggleSpeak: () => void
  onFeedback: (rating: 'good' | 'bad') => void
  onShareTurn: () => void
  onRetry?: () => void
  followUps?: string[]
  onFollowUp?: (prompt: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<string | null>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const [moreView, setMoreView] = useState<'menu' | 'export'>('menu')
  const copyTimerRef = useRef<number | null>(null)
  const cardRef = useRef<HTMLElement | null>(null)

  const handleMoreOpenChange = (open: boolean) => {
    setMoreOpen(open)
    if (!open) {
      setMoreView('menu')
    }
  }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(normalizeLatexText(message.content))
      setCopied(true)
      toast.success('Synthesis copied to clipboard')
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy automatically. Select and copy the text.')
    }
  }

  const runExport = async (
    format: 'docx' | 'xlsx' | 'pdf' | 'png' | 'md',
  ) => {
    setExportingFormat(format)
    const exportOpts = {
      prompt,
      content: message.content,
      timestamp: message.timestamp,
    }
    try {
      switch (format) {
        case 'docx':
          await exportSynthesisAsWord(exportOpts)
          toast.success('Exported as Word (.docx)')
          break
        case 'xlsx':
          await exportSynthesisAsExcel(exportOpts)
          toast.success('Exported as Excel (.xlsx)')
          break
        case 'pdf':
          await exportSynthesisAsPdf(exportOpts)
          toast.success('Exported as PDF (.pdf)')
          break
        case 'png':
          if (!cardRef.current) {
            throw new Error('Synthesis card is not ready to capture.')
          }
          await exportSynthesisAsPng(cardRef.current, message.timestamp)
          toast.success('Exported as PNG image (.png)')
          break
        case 'md':
          exportSynthesisAsMarkdown(exportOpts)
          toast.success('Exported as Markdown (.md)')
          break
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Could not export this synthesis right now.',
      )
    } finally {
      setExportingFormat(null)
    }
  }

  return (
    <article
      ref={cardRef}
      className="min-w-0 rounded-2xl border border-border/75 bg-card p-4 sm:p-7"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3.5">
        <h2 className="flex items-center gap-2 font-sans text-sm font-semibold tracking-normal text-foreground">
          <Sparkles
            className="size-4 text-gold-strong"
            aria-hidden="true"
          />
          MINEIQ Intelligence Synthesis
        </h2>
      </div>

      {message.error ? (
        <div
          role="alert"
          className="mt-4 flex flex-col gap-3 rounded-xl border border-destructive/35 bg-destructive/8 p-4 text-sm sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="flex gap-3">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-foreground">
                Intelligence synthesis unavailable
              </p>
              <p className="mt-1 text-muted-foreground">{message.content}</p>
              {message.errorCode ? (
                <p className="mt-2 inline-flex items-center rounded-md border border-border/75 bg-background/80 px-2 py-0.5 font-data text-[0.68rem] font-medium tracking-wider text-muted-foreground uppercase">
                  Ref: {message.errorCode}
                </p>
              ) : null}
            </div>
          </div>
          {onRetry ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRetry}
              className="shrink-0"
            >
              Retry
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          {/* Generated images (when returned by gemini-3.1-flash-image-preview) */}
          {message.images && message.images.length > 0 ? (
            <div className="space-y-4">
              {message.images.map((img, imgIdx) => (
                <figure
                  key={imgIdx}
                  className="overflow-hidden rounded-xl border border-border bg-background"
                >
                  <img
                    src={`data:${img.mimeType};base64,${img.data}`}
                    alt={`MINEIQ generated engineering visual ${imgIdx + 1}`}
                    className="max-h-[32rem] w-full bg-background object-contain"
                  />
                  <figcaption
                    data-export-ignore="true"
                    className="flex items-center justify-between gap-2 border-t border-border/70 bg-muted/35 px-3.5 py-2 text-xs text-muted-foreground"
                  >
                    <span>Generated visual {imgIdx + 1}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        downloadGeneratedImage(img, imgIdx)
                        toast.success('Visual downloaded as PNG')
                      }}
                      className="h-7 rounded-md px-2.5 text-xs"
                    >
                      <Download className="size-3.5" /> Download PNG
                    </Button>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : null}

          <StructuredReply text={message.content} prompt={prompt} />

          {/* Understated inline compliance note for safety-critical disciplines */}
          {message.safetyCritical ? (
            <p className="flex items-start gap-2 border-t border-border/70 pt-3.5 text-xs leading-relaxed text-muted-foreground">
              <ShieldAlert
                className="mt-0.5 size-3.5 shrink-0 text-gold-strong"
                aria-hidden="true"
              />
              <span>
                Safety-critical discipline: verify recommendations on site and
                obtain review and approval from a competent person under the
                regulations that apply in
                {message.jurisdiction
                  ? ` ${message.jurisdiction}`
                  : ' the project jurisdiction'}
                .
              </span>
            </p>
          ) : null}

          {/* Context-aware follow-up suggestion cards above the response action bar */}
          <div
            data-export-ignore="true"
            className="space-y-3 border-t border-border/70 pt-4"
          >
            {followUps && followUps.length > 0 && onFollowUp ? (
              <div
                aria-label="Follow-up suggestions"
                className="space-y-2"
              >
                {followUps.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => onFollowUp(question)}
                    className="group flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/85 px-3.5 py-2.5 text-left text-xs leading-snug text-foreground/90 transition-colors hover:border-gold/60 hover:bg-gold-soft/30 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-0 sm:text-[0.8125rem]"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      {question}
                    </span>
                    <CornerDownLeft
                      className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-gold-strong motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            ) : null}

            {/* Clean response action bar positioned below follow-up cards */}
            <div
              role="toolbar"
              aria-label="Response actions"
              className="flex flex-wrap items-center gap-1"
            >
              {/* Copy */}
              <ActionTooltip label={copied ? 'Copied' : 'Copy'} side="top">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  title={copied ? 'Copied' : 'Copy'}
                  aria-label={copied ? 'Copied' : 'Copy'}
                  className={cn(
                    'inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-8',
                    copied
                      ? 'bg-muted/75 text-foreground'
                      : 'text-muted-foreground hover:bg-muted/65 hover:text-foreground',
                  )}
                >
                  {copied ? (
                    <>
                      <Check
                        className="size-4 text-success"
                        aria-hidden="true"
                      />
                      <span>Copied</span>
                    </>
                  ) : (
                    <Copy className="size-4" aria-hidden="true" />
                  )}
                </button>
              </ActionTooltip>

              {/* Listen / Stop listening */}
              <ActionTooltip
                label={isSpeaking ? 'Stop listening' : 'Listen'}
                side="top"
              >
                <button
                  type="button"
                  onClick={onToggleSpeak}
                  title={isSpeaking ? 'Stop listening' : 'Listen'}
                  aria-label={isSpeaking ? 'Stop listening' : 'Listen'}
                  aria-pressed={isSpeaking}
                  className={cn(
                    'inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-8',
                    isSpeaking
                      ? 'border border-gold/50 bg-gold-soft/80 text-gold-foreground hover:bg-gold-soft'
                      : 'text-muted-foreground hover:bg-muted/65 hover:text-foreground',
                  )}
                >
                  {isSpeaking ? (
                    <>
                      <VolumeX
                        className="size-4 text-gold-strong"
                        aria-hidden="true"
                      />
                      <span>Listening</span>
                    </>
                  ) : (
                    <Volume2 className="size-4" aria-hidden="true" />
                  )}
                </button>
              </ActionTooltip>

              {/* Good response (icon-color toggle only, no text pill) */}
              <ActionTooltip label="Good response" side="top">
                <button
                  type="button"
                  onClick={() => onFeedback('good')}
                  title="Good response"
                  aria-label="Good response"
                  aria-pressed={message.feedback === 'good'}
                  className={cn(
                    'inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-8 sm:min-w-8',
                    message.feedback === 'good'
                      ? 'text-gold-strong hover:bg-muted/55'
                      : 'text-muted-foreground hover:bg-muted/65 hover:text-foreground',
                  )}
                >
                  <ThumbsUp
                    className={cn(
                      'size-4',
                      message.feedback === 'good' ? 'fill-current' : '',
                    )}
                    aria-hidden="true"
                  />
                </button>
              </ActionTooltip>

              {/* Bad response (icon-color toggle only, no text pill) */}
              <ActionTooltip label="Bad response" side="top">
                <button
                  type="button"
                  onClick={() => onFeedback('bad')}
                  title="Bad response"
                  aria-label="Bad response"
                  aria-pressed={message.feedback === 'bad'}
                  className={cn(
                    'inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-8 sm:min-w-8',
                    message.feedback === 'bad'
                      ? 'text-destructive hover:bg-muted/55'
                      : 'text-muted-foreground hover:bg-muted/65 hover:text-foreground',
                  )}
                >
                  <ThumbsDown
                    className={cn(
                      'size-4',
                      message.feedback === 'bad' ? 'fill-current' : '',
                    )}
                    aria-hidden="true"
                  />
                </button>
              </ActionTooltip>

              {/* More (...) menu: Share question and answer + Export */}
              <Popover open={moreOpen} onOpenChange={handleMoreOpenChange}>
                <ActionTooltip
                  label="More options"
                  side="top"
                  disabled={moreOpen}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      disabled={exportingFormat !== null}
                      title="More options"
                      aria-label="More options"
                      aria-expanded={moreOpen}
                      className={cn(
                        'inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:min-h-8 sm:min-w-8',
                        moreOpen
                          ? 'bg-muted/80 text-foreground'
                          : 'text-muted-foreground hover:bg-muted/65 hover:text-foreground',
                      )}
                    >
                      {exportingFormat ? (
                        <Loader2
                          className="size-4 animate-spin text-gold-strong motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                      ) : (
                        <MoreHorizontal className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </PopoverTrigger>
                </ActionTooltip>
                <PopoverContent
                  align="start"
                  sideOffset={6}
                  collisionPadding={12}
                  className="w-56 max-w-[calc(100vw-2rem)] rounded-xl border-border/80 bg-card p-1.5 shadow-md"
                >
                  {moreView === 'menu' ? (
                    <div
                      role="menu"
                      aria-label="Response options"
                      className="space-y-0.5"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleMoreOpenChange(false)
                          onShareTurn()
                        }}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9"
                      >
                        <Share2
                          className="size-3.5 shrink-0 text-gold-strong"
                          aria-hidden="true"
                        />
                        <span className="flex-1">
                          Share question and answer
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => setMoreView('export')}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9"
                      >
                        <Download
                          className="size-3.5 shrink-0 text-gold-strong"
                          aria-hidden="true"
                        />
                        <span className="flex-1">Export</span>
                        <ChevronRight
                          className="size-3.5 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  ) : (
                    <div
                      role="menu"
                      aria-label="Export format"
                      className="space-y-0.5"
                    >
                      <div className="mb-1 flex items-center gap-1 border-b border-border/70 px-1.5 pb-1.5">
                        <button
                          type="button"
                          onClick={() => setMoreView('menu')}
                          aria-label="Back to more options"
                          className="flex min-h-[30px] min-w-[30px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <ArrowLeft className="size-3.5" aria-hidden="true" />
                        </button>
                        <span className="text-xs font-semibold text-foreground">
                          Export format
                        </span>
                      </div>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleMoreOpenChange(false)
                          void runExport('docx')
                        }}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/70 sm:min-h-8"
                      >
                        <FileText className="size-3.5 text-gold-strong" />
                        Word (.docx)
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleMoreOpenChange(false)
                          void runExport('xlsx')
                        }}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/70 sm:min-h-8"
                      >
                        <FileSpreadsheet className="size-3.5 text-gold-strong" />
                        Excel (.xlsx)
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleMoreOpenChange(false)
                          void runExport('pdf')
                        }}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/70 sm:min-h-8"
                      >
                        <FileText className="size-3.5 text-gold-strong" />
                        PDF (.pdf)
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleMoreOpenChange(false)
                          void runExport('png')
                        }}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/70 sm:min-h-8"
                      >
                        <FileImage className="size-3.5 text-gold-strong" />
                        PNG Image (.png)
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleMoreOpenChange(false)
                          void runExport('md')
                        }}
                        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/70 sm:min-h-8"
                      >
                        <FileCode2 className="size-3.5 text-gold-strong" />
                        Markdown (.md)
                      </button>
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </div>
      )}
    </article>
  )
}

function WorkspaceComposer({
  compact = false,
  draft,
  onDraftChange,
  onSubmit,
  disabled,
  attachments,
  isParsingFiles,
  onAddFiles,
  onRemoveAttachment,
  onInspectAttachment,
  voiceLanguageCode,
  context,
  onEnvironmentChange,
  onSpecialistChange,
  onProjectChange,
  onLevelChange,
  onResetContext,
  placeholder,
}: {
  compact?: boolean
  draft: string
  onDraftChange: (value: string) => void
  onSubmit: () => void
  disabled?: boolean
  attachments: PendingAttachment[]
  isParsingFiles: boolean
  onAddFiles: (files: FileList | File[]) => void
  onRemoveAttachment: (id: string) => void
  onInspectAttachment: (item: AttachmentCardItem) => void
  voiceLanguageCode: SupportedLanguageCode
  context: WorkspaceContextSnapshot
  onEnvironmentChange: (value: string) => void
  onSpecialistChange: (value: string) => void
  onProjectChange: (value: string) => void
  onLevelChange: (value: ExperienceLevel) => void
  onResetContext: () => void
  placeholder: string
}) {
  const [toolsOpen, setToolsOpen] = useState(false)
  const [toolsView, setToolsView] = useState<'menu' | 'context'>('menu')
  const [isDragging, setIsDragging] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null)
  const draftRef = useRef(draft)

  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  const stopVoiceInput = useCallback(() => {
    const active = recognitionRef.current
    recognitionRef.current = null
    if (active) {
      active.onstart = null
      active.onresult = null
      active.onerror = null
      active.onend = null
      try {
        active.stop()
      } catch {
        try {
          active.abort()
        } catch {
          // Ignore stop/abort errors when already stopped
        }
      }
    }
    setIsListening(false)
    setInterimTranscript('')
  }, [])

  // Release microphone access immediately on unmount
  useEffect(() => {
    return () => {
      stopVoiceInput()
    }
  }, [stopVoiceInput])

  const handleToggleVoiceInput = () => {
    if (isListening) {
      stopVoiceInput()
      return
    }

    setVoiceNotice(null)
    const SpeechRecognitionCtor = getSpeechRecognitionConstructor()
    if (!SpeechRecognitionCtor) {
      const msg =
        'Voice input is not supported in this browser. Try Chrome, Edge or Safari on a supported device.'
      setVoiceNotice(msg)
      toast.error(msg)
      return
    }

    try {
      const recognition = new SpeechRecognitionCtor()
      recognition.continuous = true
      recognition.interimResults = true
      recognition.lang = resolveVoiceLocale(voiceLanguageCode)

      recognition.onstart = () => {
        setIsListening(true)
        setVoiceNotice(null)
      }

      recognition.onresult = (event) => {
        let finalChunk = ''
        let interimChunk = ''
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i]
          const transcript = res?.[0]?.transcript ?? ''
          if (res?.isFinal) {
            finalChunk += transcript
          } else {
            interimChunk += transcript
          }
        }

        if (finalChunk.trim()) {
          const nextDraft = appendTranscriptToDraft(
            draftRef.current,
            finalChunk,
          )
          draftRef.current = nextDraft
          onDraftChange(nextDraft)
        }
        setInterimTranscript(interimChunk.trim())
      }

      recognition.onerror = (event) => {
        const message = formatSpeechErrorMessage(event.error)
        stopVoiceInput()
        if (message) {
          setVoiceNotice(message)
          toast.error(message)
        }
      }

      recognition.onend = () => {
        recognitionRef.current = null
        setIsListening(false)
        setInterimTranscript('')
      }

      recognitionRef.current = recognition
      recognition.start()
      setIsListening(true)
    } catch {
      stopVoiceInput()
      const msg =
        'Voice input could not start. Check your microphone permissions and try again.'
      setVoiceNotice(msg)
      toast.error(msg)
    }
  }

  const handleFormSubmit = () => {
    if (isListening) {
      stopVoiceInput()
    }
    onSubmit()
  }

  useEffect(() => {
    const el = textareaRef.current
    if (!el || !compact) return
    el.style.height = 'auto'
    const maxHeight = 144
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`
  }, [draft, compact])

  const handleToolsOpenChange = (open: boolean) => {
    setToolsOpen(open)
    if (!open) {
      setToolsView('menu')
    }
  }

  const activeBadges = useMemo(() => {
    const badges: { id: string; label: string; title: string }[] = []

    if (context.specialist !== 'auto') {
      const spec = SPECIALISTS.find((s) => s.id === context.specialist)
      if (spec) {
        const cleanName = formatLabel(spec.name)
        badges.push({
          id: 'spec',
          label: cleanName,
          title: `Specialist: ${cleanName}`,
        })
      }
    }

    if (context.project !== 'none') {
      const proj = SAMPLE_PROJECTS.find((p) => p.id === context.project)
      if (proj) {
        badges.push({
          id: 'proj',
          label: proj.country,
          title: `Project: ${proj.name} (${proj.country})`,
        })
      }
    }

    if (context.level !== 'Intermediate') {
      badges.push({
        id: 'level',
        label: context.level,
        title: `Experience level: ${context.level}`,
      })
    }

    return badges
  }, [context])

  const hasCustomContext = activeBadges.length > 0
  const canSubmit =
    !disabled &&
    !isParsingFiles &&
    (Boolean(draft.trim()) || attachments.length > 0)

  const toolsPopover = (
    <Popover open={toolsOpen} onOpenChange={handleToolsOpenChange}>
      <ActionTooltip
        label="Add files and more"
        side="top"
        disabled={toolsOpen}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            title="Add files and more"
            aria-label="Add files and more"
            aria-expanded={toolsOpen}
            className={cn(
              'relative shrink-0 rounded-lg border transition-colors',
              compact
                ? 'min-h-[38px] min-w-[38px] sm:min-h-8 sm:min-w-8 sm:size-8'
                : 'min-h-[40px] min-w-[40px] sm:min-h-8 sm:min-w-8 sm:size-8',
              hasCustomContext
                ? 'border-gold/50 bg-gold-soft/75 text-gold-foreground hover:bg-gold-soft'
                : 'border-border/75 bg-background text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground',
            )}
          >
            <Plus className="size-4" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
      </ActionTooltip>
      <PopoverContent
        align="start"
        sideOffset={8}
        collisionPadding={12}
        className={cn(
          'rounded-xl border-border/80 bg-card shadow-md',
          toolsView === 'context'
            ? 'w-[min(20rem,calc(100vw-2rem))] p-4'
            : 'w-56 max-w-[calc(100vw-2rem)] p-1.5',
        )}
      >
        {toolsView === 'menu' ? (
          <div role="menu" aria-label="Workspace tools" className="space-y-0.5">
            <button
              type="button"
              role="menuitem"
              disabled={disabled || isParsingFiles}
              onClick={() => {
                handleToolsOpenChange(false)
                fileInputRef.current?.click()
              }}
              className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 sm:min-h-9"
            >
              <Paperclip
                className="size-4 shrink-0 text-gold-strong"
                aria-hidden="true"
              />
              <span className="flex-1">Attach</span>
              <span className="text-[0.68rem] text-muted-foreground">
                Files
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => setToolsView('context')}
              className="flex min-h-[42px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring sm:min-h-9"
            >
              <SlidersHorizontal
                className="size-4 shrink-0 text-gold-strong"
                aria-hidden="true"
              />
              <span className="flex-1">Context</span>
              {hasCustomContext ? (
                <span className="rounded-full bg-gold-soft px-1.5 py-0.5 font-data text-[0.65rem] text-gold-foreground">
                  {activeBadges.length}
                </span>
              ) : null}
              <ChevronRight
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </button>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setToolsView('menu')}
                  aria-label="Back to workspace tools"
                  className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                </button>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Workspace context
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Optional parameters sent with your prompt.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleToolsOpenChange(false)}
                aria-label="Close context menu"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-3.5 space-y-3">
              <div className="space-y-1">
                <Label htmlFor="ws-env" className="text-xs">
                  Environment
                </Label>
                <select
                  id="ws-env"
                  value={normalizeWorkspaceEnvironment(context.environment)}
                  onChange={(e) => onEnvironmentChange(e.target.value)}
                  className={selectClass}
                >
                  <option value="general">General workspace</option>
                  {WORKSPACE_ENVIRONMENTS.map((e) => (
                    <option key={e.key} value={e.key}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="ws-spec" className="text-xs">
                  Specialist
                </Label>
                <select
                  id="ws-spec"
                  value={context.specialist}
                  onChange={(e) => onSpecialistChange(e.target.value)}
                  className={selectClass}
                >
                  <option value="auto">Automatic routing</option>
                  {SPECIALISTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatLabel(s.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="ws-proj" className="text-xs">
                  Project
                </Label>
                <select
                  id="ws-proj"
                  value={context.project}
                  onChange={(e) => onProjectChange(e.target.value)}
                  className={selectClass}
                >
                  <option value="none">No project</option>
                  {SAMPLE_PROJECTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (sample)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="ws-level" className="text-xs">
                  Experience level
                </Label>
                <select
                  id="ws-level"
                  value={context.level}
                  onChange={(e) =>
                    onLevelChange(e.target.value as ExperienceLevel)
                  }
                  className={selectClass}
                >
                  {EXPERIENCE_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
              {hasCustomContext ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onResetContext}
                  className="h-9 px-2 text-xs text-muted-foreground sm:h-8"
                >
                  <RotateCcw className="size-3.5" /> Reset
                </Button>
              ) : (
                <span />
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => handleToolsOpenChange(false)}
                className="h-9 bg-graphite px-3 text-xs text-graphite-foreground hover:bg-graphite-2 sm:h-8"
              >
                Done
              </Button>
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )

  const voiceButton = (
    <ActionTooltip
      label={isListening ? 'Stop voice input' : 'Voice input'}
      side="top"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={disabled}
        onClick={handleToggleVoiceInput}
        title={isListening ? 'Stop voice input' : 'Voice input'}
        aria-label={isListening ? 'Stop voice input' : 'Voice input'}
        aria-pressed={isListening}
        className={cn(
          'relative shrink-0 rounded-xl border transition-colors',
          compact
            ? 'min-h-[38px] min-w-[38px] sm:min-h-8 sm:min-w-8 sm:size-8'
            : 'min-h-[40px] min-w-[40px] sm:min-h-8 sm:min-w-8 sm:size-8',
          isListening
            ? 'border-gold bg-gold-soft text-gold-foreground hover:bg-gold-soft/90'
            : 'border-border/75 bg-background text-muted-foreground hover:border-border hover:bg-muted/60 hover:text-foreground',
        )}
      >
        {isListening ? (
          <Square className="size-3.5 fill-current text-gold-strong" aria-hidden="true" />
        ) : (
          <Mic className="size-4" aria-hidden="true" />
        )}
      </Button>
    </ActionTooltip>
  )

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        handleFormSubmit()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (!isDragging) setIsDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        setIsDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setIsDragging(false)
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onAddFiles(e.dataTransfer.files)
        }
      }}
      className={cn(
        'min-w-0 rounded-2xl border bg-card transition-colors focus-within:border-foreground/30 motion-reduce:transition-none',
        compact ? 'px-2 py-1.5 sm:px-2.5' : 'p-2.5 sm:p-3',
        isDragging
          ? 'border-dashed border-gold bg-gold-soft/30'
          : 'border-border/80',
      )}
    >
      {/* Hidden file input for Attach button */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_INPUT}
        aria-label="Upload files"
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onAddFiles(e.target.files)
          }
          e.target.value = ''
        }}
      />

      {/* Rich image thumbnails and structured document preview cards above Ask MINEIQ */}
      {attachments.length > 0 || isParsingFiles ? (
        <div
          className="mb-2 flex flex-wrap items-start gap-2 px-1"
          aria-label="Attached files preview"
        >
          {attachments.map((file) => (
            <AttachmentPreviewCard
              key={file.id}
              item={file}
              variant="composer"
              onRemove={onRemoveAttachment}
              onInspect={onInspectAttachment}
            />
          ))}
          {isParsingFiles ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin text-gold-strong motion-reduce:animate-none" />
              Reading files…
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Removable active context chips in compact mode */}
      {compact && hasCustomContext ? (
        <div
          className="mb-1.5 flex flex-wrap items-center gap-1.5 px-1"
          aria-label="Active tools and context"
        >
          {activeBadges.map((badge) => (
            <button
              key={badge.id}
              type="button"
              title={badge.title}
              onClick={() => {
                setToolsView('context')
                setToolsOpen(true)
              }}
              className="inline-flex items-center rounded-full border border-border bg-muted/70 px-2 py-0.5 text-[0.68rem] font-medium text-foreground/85 transition-colors hover:bg-muted motion-reduce:transition-none"
            >
              {badge.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Active voice dictation status or fallback notice */}
      {isListening ? (
        <div
          role="status"
          aria-live="polite"
          className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-gold/45 bg-gold-soft/55 px-2.5 py-1 text-xs text-gold-foreground"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className="relative flex size-2 shrink-0"
              aria-hidden="true"
            >
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold-strong opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex size-2 rounded-full bg-gold-strong" />
            </span>
            <span className="truncate">
              Listening ({getVoiceLanguageName(voiceLanguageCode)})
              {interimTranscript ? `: “${interimTranscript}”` : '…'}
            </span>
          </span>
          <button
            type="button"
            onClick={stopVoiceInput}
            className="shrink-0 rounded px-1.5 py-0.5 text-[0.7rem] font-semibold text-foreground hover:bg-background/70"
          >
            Stop
          </button>
        </div>
      ) : voiceNotice ? (
        <div
          role="status"
          className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-border/75 bg-muted/45 px-2.5 py-1 text-xs text-muted-foreground"
        >
          <span className="min-w-0 flex-1">{voiceNotice}</span>
          <button
            type="button"
            onClick={() => setVoiceNotice(null)}
            aria-label="Dismiss voice notice"
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}

      <Label htmlFor="ws-prompt" className="sr-only">
        Your question or operational problem
      </Label>

      {compact ? (
        /* Sleek low-profile single-row typing bar for active chats */
        <div className="flex items-end gap-1.5">
          <div className="pb-0.5">{toolsPopover}</div>
          <Textarea
            ref={textareaRef}
            id="ws-prompt"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                handleFormSubmit()
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder={
              isDragging ? 'Drop files here to attach…' : placeholder
            }
            className="min-h-[44px] max-h-36 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-1.5 py-2.5 text-base leading-snug shadow-none focus-visible:ring-0 sm:min-h-[38px] sm:py-2 sm:text-[0.94rem]"
          />
          <div className="flex items-center gap-1 pb-0.5">
            {voiceButton}
            <Button
              type="submit"
              size="icon"
              disabled={!canSubmit}
              aria-label="Analyse prompt"
              className="min-h-[38px] min-w-[38px] shrink-0 rounded-xl bg-graphite text-graphite-foreground hover:bg-graphite-2 sm:min-h-8 sm:min-w-8 sm:size-8"
            >
              <ArrowUp className="size-4 text-gold" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : (
        /* Balanced welcoming composer on the fresh workspace canvas */
        <>
          <Textarea
            ref={textareaRef}
            id="ws-prompt"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                handleFormSubmit()
              }
            }}
            rows={2}
            maxLength={4000}
            placeholder={
              isDragging ? 'Drop files here to attach…' : placeholder
            }
            className="min-h-16 resize-none border-0 bg-transparent px-1.5 text-base leading-relaxed shadow-none focus-visible:ring-0 sm:text-[0.95rem]"
          />

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {toolsPopover}

              {/* Compact badges for non-default context selections */}
              {hasCustomContext ? (
                <div
                  className="flex flex-wrap items-center gap-1"
                  aria-label="Active context selections"
                >
                  {activeBadges.map((badge) => (
                    <button
                      key={badge.id}
                      type="button"
                      title={badge.title}
                      onClick={() => {
                        setToolsView('context')
                        setToolsOpen(true)
                      }}
                      className="inline-flex items-center rounded-full border border-border bg-muted/70 px-2.5 py-0.5 text-[0.7rem] font-medium text-foreground/85 transition-colors hover:bg-muted motion-reduce:transition-none"
                    >
                      {badge.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {voiceButton}
              <Button
                type="submit"
                size="sm"
                disabled={!canSubmit}
                aria-label="Analyse prompt"
                className="min-h-[40px] shrink-0 rounded-lg bg-graphite px-3.5 text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-8 sm:h-8 sm:px-3"
              >
                Analyse
                <ArrowUp className="size-3.5 text-gold" />
              </Button>
            </div>
          </div>
        </>
      )}
    </form>
  )
}
