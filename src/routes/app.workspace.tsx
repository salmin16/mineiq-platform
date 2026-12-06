import { createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paperclip,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { StructuredReply } from '@/components/app/structured-reply'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { ENVIRONMENTS } from '@/config/environments'
import { SPECIALISTS } from '@/config/specialists'
import { EXAMPLE_PROMPTS, SAMPLE_PROJECTS } from '@/fixtures'
import { logActivity } from '@/lib/activity'
import { KIND_LABEL, analyseQuery, type IntakeResult } from '@/lib/intake'
import { SUPABASE_URL, getSupabaseFunctionHeaders } from '@/lib/supabase'
import {
  ACCEPTED_FILE_INPUT,
  MAX_ATTACHMENTS,
  formatFileSize,
  isExplicitImageRequest,
  parseAttachmentFile,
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
  countUserTurns,
  createId,
  deleteWorkspaceSession,
  formatSessionTime,
  generateSessionTitle,
  loadSessions,
  setActiveWorkspaceSessionId,
  upsertWorkspaceSession,
  useWorkspaceSessions,
  type AttachmentKind,
  type ChatMessage,
  type ConversationSession,
  type ExperienceLevel,
  type GeneratedImage,
  type WorkspaceContextSnapshot,
} from '@/lib/workspace-sessions'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app/workspace')({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    q:
      typeof search.q === 'string' && search.q.trim()
        ? search.q.slice(0, 4000)
        : undefined,
  }),
  head: () => ({ meta: [{ title: 'Intelligence Workspace | MINEIQ' }] }),
  component: WorkspacePage,
})

const TEXT_THINKING_STAGES = [
  'Analysing context…',
  'Working on technical synthesis…',
  'Structuring findings…',
  'Finishing…',
] as const

const IMAGE_THINKING_STAGES = [
  'Analysing visual brief…',
  'Generating engineering visual…',
  'Refining labels and layout…',
  'Finishing…',
] as const

const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring'

function formatLabel(value: string): string {
  return value.replace(/\s*&\s*/g, ' and ')
}

function getAttachmentIcon(kind: AttachmentKind) {
  switch (kind) {
    case 'image':
      return FileImage
    case 'spreadsheet':
      return FileSpreadsheet
    case 'pdf':
    case 'document':
    case 'text':
      return FileText
  }
}

function buildFollowUpPrompts(
  result: IntakeResult,
  jurisdiction: string | null,
): string[] {
  if (result.edse) {
    return [
      'List the top field measurements and site logs to collect first',
      'Compare short-term containment and permanent engineering options in a table',
      'Outline safety verification checks before implementing changes',
    ]
  }
  if (result.kind === 'calculation') {
    return [
      'Show a compact sensitivity table across typical SI parameter ranges',
      'List the key engineering assumptions and validity limits to check',
      'Explain how field measurements are reconciled against this design estimate',
    ]
  }
  if (result.kind === 'regulatory') {
    const place = jurisdiction ? ` in ${jurisdiction}` : ''
    return [
      `Outline the primary permitting stages and statutory authorities${place}`,
      'Summarise core environmental, safety and reporting obligations',
      'Provide a document checklist typically required for regulatory review',
    ]
  }
  return [
    'Summarise the core engineering takeaways in a structured table',
    'Compare practical implementation options and operational trade-offs',
    'Highlight critical assumptions and site inputs that would refine this brief',
  ]
}

export function WorkspacePage() {
  const { q } = Route.useSearch()
  const navigate = useNavigate({ from: '/app/workspace' })

  const { sessions, activeSessionId } = useWorkspaceSessions()
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  )

  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [isParsingFiles, setIsParsingFiles] = useState(false)
  const [imageMode, setImageMode] = useState(false)
  const [context, setContext] = useState<WorkspaceContextSnapshot>(
    DEFAULT_WORKSPACE_CONTEXT,
  )
  const [historyOpen, setHistoryOpen] = useState(false)
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null)
  const [pendingMode, setPendingMode] = useState<'text' | 'image'>('text')
  const [stageIndex, setStageIndex] = useState(0)

  const abortRef = useRef<AbortController | null>(null)
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null)
  const handledUrlQueryRef = useRef<string | null>(null)

  const isAnalysing =
    pendingSessionId !== null && pendingSessionId === activeSession?.id

  const scrollToBottom = useCallback(() => {
    window.requestAnimationFrame(() => {
      const el = bottomAnchorRef.current
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'end' })
      }
    })
  }, [])

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  // Cycle progressively through thinking stages while awaiting synthesis
  useEffect(() => {
    if (!isAnalysing) return
    const stages =
      pendingMode === 'image' ? IMAGE_THINKING_STAGES : TEXT_THINKING_STAGES
    const intervalId = window.setInterval(() => {
      setStageIndex((prev) => (prev < stages.length - 1 ? prev + 1 : prev))
    }, 2200)
    return () => window.clearInterval(intervalId)
  }, [isAnalysing, pendingMode])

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
        setAttachments((prev) => [...prev, ...parsed].slice(0, MAX_ATTACHMENTS))
      }
      for (const msg of errors) {
        toast.error(msg)
      }
      setIsParsingFiles(false)
    },
    [attachments.length],
  )

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id))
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
        forceImageMode?: boolean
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

      const shouldGenerateImage = Boolean(
        options?.forceImageMode || isExplicitImageRequest(text),
      )
      const requestMode: 'text' | 'image' = shouldGenerateImage
        ? 'image'
        : 'text'

      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const timeoutMs = shouldGenerateImage ? 45000 : 30000
      const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

      const now = Date.now()
      const effectiveContext = options?.overrideContext ?? context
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

      // Persist immediately and show the user turn in the thread
      upsertWorkspaceSession(targetSession)
      setActiveWorkspaceSessionId(targetSession.id)
      setPendingSessionId(targetSession.id)
      setPendingMode(requestMode)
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
      const envName = ENVIRONMENTS.find(
        (e) => e.id === effectiveContext.environment,
      )?.shortName
      const specialistName = intake.primary
        ? formatLabel(intake.primary.specialist.name)
        : undefined

      logActivity({
        kind: 'intake',
        title: text.length > 70 ? `${text.slice(0, 70)}…` : text,
        detail: shouldGenerateImage
          ? 'Generated engineering visual'
          : specialistName
            ? `Routed to ${specialistName}`
            : 'Intelligence Workspace synthesis',
        to: '/app/workspace',
      })

      try {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/mineiq-analyse`, {
          method: 'POST',
          headers: getSupabaseFunctionHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            prompt: text,
            mode: requestMode,
            history: priorHistory.length > 0 ? priorHistory : undefined,
            attachments:
              turnAttachments.length > 0
                ? turnAttachments.map(toAttachmentPayload)
                : undefined,
            environment: envName || 'Central Intelligence Workspace',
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
          }),
        })

        const rawTextRes = await res.text()
        let data: {
          reply?: string
          images?: GeneratedImage[]
          error?: string
          message?: string
        } = {}
        try {
          data = JSON.parse(rawTextRes)
        } catch {
          data = { error: rawTextRes || `HTTP ${res.status}` }
        }

        if (!res.ok) {
          throw new Error(
            data?.error ||
              data?.message ||
              `Analysis request failed with status ${res.status}.`,
          )
        }

        if (!controller.signal.aborted) {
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
        if (abortRef.current !== controller) {
          return
        }
        const message =
          err instanceof DOMException && err.name === 'AbortError'
            ? `The request timed out after ${Math.round(timeoutMs / 1000)} seconds. Check your connection and try again.`
            : err instanceof Error
              ? err.message
              : 'Unable to reach the MINEIQ Intelligence Engine.'

        const errorMessage: ChatMessage = {
          id: createId(),
          role: 'assistant',
          content: message,
          timestamp: Date.now(),
          error: true,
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
        window.clearTimeout(timeoutId)
        if (abortRef.current === controller) {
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

  // Support deep links from Dashboard (/app/workspace?q=...) without re-sending on reload
  useEffect(() => {
    if (!q || handledUrlQueryRef.current === q) return
    handledUrlQueryRef.current = q
    void sendMessageRef.current(q, { startNewSession: true })
    void navigate({ search: { q: undefined }, replace: true })
  }, [q, navigate])

  const handleSubmit = () => {
    if (isAnalysing || isParsingFiles) return
    if (!draft.trim() && attachments.length === 0) return
    const nextDraft = draft
    const nextAttachments = attachments
    const nextImageMode = imageMode
    setDraft('')
    setAttachments([])
    setImageMode(false)
    void sendMessage(nextDraft, {
      turnAttachments: nextAttachments,
      forceImageMode: nextImageMode,
    })
  }

  const handleNewChat = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setPendingSessionId(null)
    setDraft('')
    setAttachments([])
    setImageMode(false)
    setActiveWorkspaceSessionId(null)
    setHistoryOpen(false)
    void navigate({ search: { q: undefined }, replace: true })
  }

  const handleSelectSession = (session: ConversationSession) => {
    abortRef.current?.abort()
    abortRef.current = null
    setPendingSessionId(null)
    setAttachments([])
    setImageMode(false)
    setContext(session.context)
    setActiveWorkspaceSessionId(session.id)
    setHistoryOpen(false)
    void navigate({ search: { q: undefined }, replace: true })
    scrollToBottom()
  }

  const handleDeleteSession = (sessionId: string) => {
    if (pendingSessionId === sessionId) {
      abortRef.current?.abort()
      abortRef.current = null
      setPendingSessionId(null)
    }
    deleteWorkspaceSession(sessionId)
    toast.success('Conversation removed from browser history')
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

  const updateContextField = <K extends keyof WorkspaceContextSnapshot>(
    key: K,
    value: WorkspaceContextSnapshot[K],
  ) => {
    setContext((prev) => {
      const next = { ...prev, [key]: value }
      if (activeSession) {
        upsertWorkspaceSession({
          ...activeSession,
          context: next,
        })
      }
      return next
    })
  }

  const resetContext = () => {
    setContext(DEFAULT_WORKSPACE_CONTEXT)
    if (activeSession) {
      upsertWorkspaceSession({
        ...activeSession,
        context: DEFAULT_WORKSPACE_CONTEXT,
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

  const followUps = useMemo(() => {
    if (!latestUserMessage) return []
    const intake = analyseQuery(
      latestUserMessage.content,
      context.specialist === 'auto' ? undefined : context.specialist,
    )
    const selectedProject = SAMPLE_PROJECTS.find(
      (p) => p.id === context.project,
    )
    const jurisdiction = intake.jurisdiction ?? selectedProject?.country ?? null
    return buildFollowUpPrompts(intake, jurisdiction)
  }, [latestUserMessage, context.specialist, context.project])

  const lastMessage =
    messages.length > 0 ? messages[messages.length - 1] : null
  const showFollowUps =
    Boolean(
      lastMessage && lastMessage.role === 'assistant' && !lastMessage.error,
    ) && !isAnalysing

  const activeThinkingStages =
    pendingMode === 'image' ? IMAGE_THINKING_STAGES : TEXT_THINKING_STAGES

  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-3xl flex-col',
        hasMessages ? 'min-h-[calc(100vh-8rem)]' : 'min-h-[calc(100vh-9rem)]',
      )}
    >
      {/* Compact top workspace bar with History and New chat controls */}
      <header
        className={cn(
          'flex items-center justify-between gap-3 pb-3.5',
          hasMessages ? 'border-b border-border/70' : 'pt-1',
        )}
      >
        <div className="min-w-0">
          {hasMessages && activeSession ? (
            <>
              <p className="eyebrow text-gold-strong">Intelligence Workspace</p>
              <h1 className="mt-0.5 truncate font-sans text-sm font-semibold tracking-normal text-foreground sm:text-base">
                {activeSession.title}
              </h1>
            </>
          ) : (
            <p className="eyebrow text-gold-strong">Central intelligence</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHistoryOpen(true)}
            aria-label={`History (${sessions.length} saved)`}
            className="h-8 gap-1.5 px-2.5 text-xs"
          >
            <History className="size-3.5 text-gold-strong" />
            <span>History</span>
            <span className="rounded-full bg-muted px-1.5 py-px font-data text-[0.68rem] text-muted-foreground tabular">
              {sessions.length}
            </span>
          </Button>
          <Button
            type="button"
            variant={hasMessages ? 'default' : 'ghost'}
            size="sm"
            onClick={handleNewChat}
            className={cn(
              'h-8 gap-1.5 px-2.5 text-xs',
              hasMessages
                ? 'bg-graphite text-graphite-foreground hover:bg-graphite-2'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <SquarePen
              className={cn('size-3.5', hasMessages && 'text-gold')}
            />
            <span>New chat</span>
          </Button>
        </div>
      </header>

      {/* Main area: centered welcome state OR chronological multi-turn thread */}
      {!hasMessages ? (
        <div className="flex flex-1 flex-col justify-center gap-8 py-8 sm:py-12">
          <div className="space-y-2.5 text-center">
            <h1 className="text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
              Intelligence Workspace
            </h1>
            <p className="mx-auto max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[0.95rem]">
              Start a continuous technical conversation, upload site reports and
              spreadsheets, or generate engineering diagrams. Specialist routing
              runs quietly in the background.
            </p>
          </div>

          <WorkspaceComposer
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={handleSubmit}
            disabled={isAnalysing}
            attachments={attachments}
            isParsingFiles={isParsingFiles}
            onAddFiles={(files) => void handleAddFiles(files)}
            onRemoveAttachment={handleRemoveAttachment}
            imageMode={imageMode}
            onToggleImageMode={() => setImageMode((v) => !v)}
            context={context}
            onEnvironmentChange={(v) => updateContextField('environment', v)}
            onSpecialistChange={(v) => updateContextField('specialist', v)}
            onProjectChange={(v) => updateContextField('project', v)}
            onLevelChange={(v) => updateContextField('level', v)}
            onResetContext={resetContext}
            placeholder={
              imageMode
                ? 'Describe the mining schematic, cross-section or engineering visual to generate…'
                : 'Describe a mining problem, drop files to analyse, or ask a technical question…'
            }
          />

          <section aria-labelledby="ws-examples-heading" className="pt-1">
            <h2
              id="ws-examples-heading"
              className="eyebrow text-center text-muted-foreground"
            >
              Suggested starting prompts
            </h2>
            <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {EXAMPLE_PROMPTS.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    disabled={isAnalysing}
                    onClick={() => void sendMessage(example)}
                    className="group flex h-full w-full items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3.5 text-left text-sm leading-relaxed text-foreground/85 transition-colors hover:border-gold/60 hover:bg-gold-soft/25 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60 motion-reduce:transition-none"
                  >
                    <Sparkles
                      className="mt-0.5 size-4 shrink-0 text-gold-strong"
                      aria-hidden="true"
                    />
                    <span>{example}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <>
          {/* Chronological multi-turn thread */}
          <div
            className="flex-1 space-y-6 py-6"
            aria-live="polite"
            aria-label="Conversation thread"
          >
            {messages.map((message, index) => {
              if (message.role === 'user') {
                return (
                  <div key={message.id} className="flex justify-end">
                    <div className="max-w-[90%] space-y-2.5 rounded-2xl border border-border/80 bg-muted/70 px-5 py-3.5 text-[0.95rem] leading-relaxed text-foreground sm:max-w-[85%]">
                      {message.attachments && message.attachments.length > 0 ? (
                        <ul
                          className="flex flex-wrap gap-1.5"
                          aria-label="Attached files"
                        >
                          {message.attachments.map((file) => {
                            const Icon = getAttachmentIcon(file.kind)
                            return (
                              <li
                                key={file.id}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs text-foreground/85"
                              >
                                <Icon
                                  className="size-3.5 shrink-0 text-gold-strong"
                                  aria-hidden="true"
                                />
                                <span className="truncate">{file.name}</span>
                                <span className="shrink-0 font-data text-[0.68rem] text-muted-foreground">
                                  {formatFileSize(file.size)}
                                </span>
                              </li>
                            )
                          })}
                        </ul>
                      ) : null}
                      <p className="whitespace-pre-wrap">{message.content}</p>
                    </div>
                  </div>
                )
              }

              const precedingUserPrompt =
                [...messages.slice(0, index)]
                  .reverse()
                  .find((m) => m.role === 'user')?.content ?? ''
              const isLatestAssistant =
                index === messages.length - 1 && showFollowUps

              return (
                <AssistantMessageCard
                  key={message.id}
                  message={message}
                  prompt={precedingUserPrompt}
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

          {/* Sticky bottom composer for continuous follow-up turns */}
          <div className="sticky bottom-0 z-20 -mx-2 bg-gradient-to-t from-background via-background/95 to-transparent px-2 pt-4 pb-2">
            <WorkspaceComposer
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={handleSubmit}
              disabled={isAnalysing}
              attachments={attachments}
              isParsingFiles={isParsingFiles}
              onAddFiles={(files) => void handleAddFiles(files)}
              onRemoveAttachment={handleRemoveAttachment}
              imageMode={imageMode}
              onToggleImageMode={() => setImageMode((v) => !v)}
              context={context}
              onEnvironmentChange={(v) => updateContextField('environment', v)}
              onSpecialistChange={(v) => updateContextField('specialist', v)}
              onProjectChange={(v) => updateContextField('project', v)}
              onLevelChange={(v) => updateContextField('level', v)}
              onResetContext={resetContext}
              placeholder={
                imageMode
                  ? 'Describe the diagram or visual to generate for this conversation…'
                  : 'Ask a follow-up question, attach files, or add site details…'
              }
            />
          </div>
        </>
      )}

      {/* Slide-over chat history drawer */}
      <HistoryDrawer
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelect={handleSelectSession}
        onDelete={handleDeleteSession}
        onNewChat={handleNewChat}
      />
    </div>
  )
}

function AssistantMessageCard({
  message,
  prompt,
  onRetry,
  followUps,
  onFollowUp,
}: {
  message: ChatMessage
  prompt: string
  onRetry?: () => void
  followUps?: string[]
  onFollowUp?: (prompt: string) => void
}) {
  const [copied, setCopied] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const cardRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content)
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
      className="rounded-2xl border border-border bg-card p-5 sm:p-7"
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
                    className="max-h-[32rem] w-full object-contain bg-background"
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

          <StructuredReply text={message.content} />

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

          {/* Subtle bottom actions and optional follow-up suggestion chips */}
          <div
            data-export-ignore="true"
            className="space-y-3 border-t border-border/70 pt-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopy()}
                className="h-7 rounded-lg px-2.5 text-xs"
              >
                {copied ? (
                  <>
                    <Check className="size-3.5 text-success" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" /> Copy
                  </>
                )}
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={exportingFormat !== null}
                    className="h-7 rounded-lg px-2.5 text-xs"
                  >
                    {exportingFormat ? (
                      <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Download className="size-3.5" />
                    )}
                    <span>Export</span>
                    <ChevronDown className="size-3 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuItem
                    onSelect={() => void runExport('docx')}
                    className="cursor-pointer text-xs"
                  >
                    <FileText className="size-3.5 text-gold-strong" />
                    Word (.docx)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void runExport('xlsx')}
                    className="cursor-pointer text-xs"
                  >
                    <FileSpreadsheet className="size-3.5 text-gold-strong" />
                    Excel (.xlsx)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void runExport('pdf')}
                    className="cursor-pointer text-xs"
                  >
                    <FileText className="size-3.5 text-gold-strong" />
                    PDF (.pdf)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void runExport('png')}
                    className="cursor-pointer text-xs"
                  >
                    <FileImage className="size-3.5 text-gold-strong" />
                    PNG Image (.png)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void runExport('md')}
                    className="cursor-pointer text-xs"
                  >
                    <FileCode2 className="size-3.5 text-gold-strong" />
                    Markdown (.md)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {followUps && followUps.length > 0 && onFollowUp ? (
              <div className="flex flex-wrap gap-2">
                {followUps.map((pill) => (
                  <button
                    key={pill}
                    type="button"
                    onClick={() => onFollowUp(pill)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-left text-xs text-foreground/85 transition-colors hover:border-gold/60 hover:bg-gold-soft/35 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
                  >
                    <Sparkles
                      className="size-3 shrink-0 text-gold-strong"
                      aria-hidden="true"
                    />
                    {pill}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </article>
  )
}

function HistoryDrawer({
  open,
  onOpenChange,
  sessions,
  activeSessionId,
  onSelect,
  onDelete,
  onNewChat,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessions: ConversationSession[]
  activeSessionId: string | null
  onSelect: (session: ConversationSession) => void
  onDelete: (sessionId: string) => void
  onNewChat: () => void
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full max-w-sm flex-col gap-0 p-0 sm:max-w-md"
      >
        <div className="border-b border-border px-5 py-4 pr-12">
          <SheetTitle className="font-display text-lg font-medium">
            Chat history
          </SheetTitle>
          <SheetDescription className="mt-0.5 text-xs">
            Saved in this browser. Select a conversation to resume.
          </SheetDescription>
        </div>

        <div className="border-b border-border/70 px-5 py-3">
          <Button
            type="button"
            size="sm"
            onClick={onNewChat}
            className="w-full bg-graphite text-graphite-foreground hover:bg-graphite-2"
          >
            <SquarePen className="size-3.5 text-gold" />
            Start new chat
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3">
          {sessions.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-12 text-center">
              <MessageSquare
                className="size-6 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-foreground">
                No saved conversations yet
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                Conversations you start in the Intelligence Workspace appear
                here automatically so you can pick up right where you left off.
              </p>
            </div>
          ) : (
            <ul className="space-y-1.5">
              {sessions.map((session) => {
                const isCurrent = session.id === activeSessionId
                const turns = countUserTurns(session.messages)
                return (
                  <li
                    key={session.id}
                    className={cn(
                      'group flex items-start gap-2 rounded-xl border p-2.5 transition-colors motion-reduce:transition-none',
                      isCurrent
                        ? 'border-gold/55 bg-gold-soft/40'
                        : 'border-transparent hover:border-border hover:bg-muted/50',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(session)}
                      className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <p className="truncate text-sm font-medium text-foreground">
                        {session.title}
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 font-data text-[0.7rem] text-muted-foreground">
                        <span>
                          {turns} {turns === 1 ? 'turn' : 'turns'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatSessionTime(session.updatedAt)}</span>
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(session.id)}
                      aria-label={`Delete conversation: ${session.title}`}
                      className="mt-0.5 rounded-md p-1.5 text-muted-foreground opacity-80 transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function WorkspaceComposer({
  draft,
  onDraftChange,
  onSubmit,
  disabled,
  attachments,
  isParsingFiles,
  onAddFiles,
  onRemoveAttachment,
  imageMode,
  onToggleImageMode,
  context,
  onEnvironmentChange,
  onSpecialistChange,
  onProjectChange,
  onLevelChange,
  onResetContext,
  placeholder,
}: {
  draft: string
  onDraftChange: (value: string) => void
  onSubmit: () => void
  disabled?: boolean
  attachments: PendingAttachment[]
  isParsingFiles: boolean
  onAddFiles: (files: FileList | File[]) => void
  onRemoveAttachment: (id: string) => void
  imageMode: boolean
  onToggleImageMode: () => void
  context: WorkspaceContextSnapshot
  onEnvironmentChange: (value: string) => void
  onSpecialistChange: (value: string) => void
  onProjectChange: (value: string) => void
  onLevelChange: (value: ExperienceLevel) => void
  onResetContext: () => void
  placeholder: string
}) {
  const [contextOpen, setContextOpen] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const activeBadges = useMemo(() => {
    const badges: { id: string; label: string; title: string }[] = []

    if (context.environment !== 'auto') {
      const env = ENVIRONMENTS.find((e) => e.id === context.environment)
      if (env) {
        badges.push({
          id: 'env',
          label: env.shortName,
          title: `Environment: ${env.name}`,
        })
      }
    }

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

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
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
        'rounded-2xl border bg-card p-3 shadow-xs transition-colors focus-within:border-gold/65 motion-reduce:transition-none',
        isDragging
          ? 'border-dashed border-gold bg-gold-soft/30'
          : 'border-border',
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

      {/* Removable attachment chips */}
      {attachments.length > 0 || isParsingFiles ? (
        <div
          className="mb-2 flex flex-wrap items-center gap-1.5 px-1"
          aria-label="Pending attachments"
        >
          {attachments.map((file) => {
            const Icon = getAttachmentIcon(file.kind)
            return (
              <span
                key={file.id}
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-muted/60 py-1 pr-1 pl-2.5 text-xs text-foreground"
              >
                <Icon
                  className="size-3.5 shrink-0 text-gold-strong"
                  aria-hidden="true"
                />
                <span className="max-w-44 truncate">{file.name}</span>
                <span className="shrink-0 font-data text-[0.68rem] text-muted-foreground">
                  {formatFileSize(file.size)}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(file.id)}
                  aria-label={`Remove attachment ${file.name}`}
                  className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </span>
            )
          })}
          {isParsingFiles ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin text-gold-strong motion-reduce:animate-none" />
              Reading files…
            </span>
          ) : null}
        </div>
      ) : null}

      <Label htmlFor="ws-prompt" className="sr-only">
        Your question or operational problem
      </Label>
      <Textarea
        id="ws-prompt"
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            onSubmit()
          }
        }}
        rows={2}
        maxLength={4000}
        placeholder={
          isDragging ? 'Drop files here to attach…' : placeholder
        }
        className="min-h-16 resize-none border-0 bg-transparent px-1.5 text-[0.95rem] leading-relaxed shadow-none focus-visible:ring-0"
      />

      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled || isParsingFiles}
          onClick={() => fileInputRef.current?.click()}
          title="Attach images, PDF, Word, Excel, CSV, TXT or Markdown (up to 10 MB each)"
          className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <Paperclip className="size-3.5" /> Attach
        </Button>

        <Popover open={contextOpen} onOpenChange={setContextOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={contextOpen}
              className={cn(
                'h-8 px-2.5 text-xs',
                hasCustomContext
                  ? 'bg-gold-soft/75 text-gold-foreground hover:bg-gold-soft'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <SlidersHorizontal className="size-3.5" />
              Context
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={8}
            className="w-80 rounded-xl border-border bg-card p-4 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Workspace context
                </p>
                <p className="text-xs text-muted-foreground">
                  Optional parameters sent with your prompt.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContextOpen(false)}
                aria-label="Close context menu"
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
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
                  value={context.environment}
                  onChange={(e) => onEnvironmentChange(e.target.value)}
                  className={selectClass}
                >
                  <option value="auto">Automatic</option>
                  {ENVIRONMENTS.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.shortName}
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
                  className="h-8 px-2 text-xs text-muted-foreground"
                >
                  <RotateCcw className="size-3.5" /> Reset
                </Button>
              ) : (
                <span />
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => setContextOpen(false)}
                className="h-8 bg-graphite px-3 text-xs text-graphite-foreground hover:bg-graphite-2"
              >
                Done
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={imageMode}
          disabled={disabled}
          onClick={onToggleImageMode}
          className={cn(
            'h-8 px-2.5 text-xs',
            imageMode
              ? 'border border-gold/45 bg-gold-soft/80 text-gold-foreground hover:bg-gold-soft'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <ImageIcon className="size-3.5" />
          Generate image
        </Button>

        {/* Compact badges for non-default context selections */}
        {hasCustomContext ? (
          <div
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Active context selections"
          >
            {activeBadges.map((badge) => (
              <button
                key={badge.id}
                type="button"
                title={badge.title}
                onClick={() => setContextOpen(true)}
                className="inline-flex items-center rounded-full border border-gold/35 bg-gold-soft/65 px-2.5 py-0.5 text-[0.7rem] font-medium text-gold-foreground transition-colors hover:bg-gold-soft motion-reduce:transition-none"
              >
                {badge.label}
              </button>
            ))}
          </div>
        ) : null}

        <Button
          type="submit"
          size="sm"
          disabled={!canSubmit}
          aria-label={imageMode ? 'Generate visual' : 'Analyse prompt'}
          className="ml-auto h-8 rounded-lg bg-graphite px-3 text-xs text-graphite-foreground hover:bg-graphite-2"
        >
          {imageMode ? 'Generate' : 'Analyse'}
          <ArrowUp className="size-3.5 text-gold" />
        </Button>
      </div>
    </form>
  )
}
