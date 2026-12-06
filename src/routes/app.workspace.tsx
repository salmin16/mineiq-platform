import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Copy,
  Download,
  Paperclip,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { StructuredReply } from '@/components/app/structured-reply'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { ENVIRONMENTS } from '@/config/environments'
import { SPECIALISTS } from '@/config/specialists'
import { EXAMPLE_PROMPTS, SAMPLE_PROJECTS } from '@/fixtures'
import { logActivity } from '@/lib/activity'
import { downloadText } from '@/lib/dataset'
import { KIND_LABEL, analyseQuery, type IntakeResult } from '@/lib/intake'
import { SUPABASE_URL, getSupabaseFunctionHeaders } from '@/lib/supabase'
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

const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Professional'] as const
type ExperienceLevel = (typeof LEVELS)[number]

const THINKING_STAGES = [
  'Analysing context…',
  'Working on technical synthesis…',
  'Structuring findings…',
  'Finishing…',
] as const

const selectClass =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring'

function formatLabel(value: string): string {
  return value.replace(/\s*&\s*/g, ' and ')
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

interface WorkspaceContextState {
  environment: string
  specialist: string
  project: string
  level: ExperienceLevel
}

export function WorkspacePage() {
  const { q } = Route.useSearch()
  const navigate = useNavigate({ from: '/app/workspace' })
  const [draft, setDraft] = useState('')
  const [environment, setEnvironment] = useState('auto')
  const [specialist, setSpecialist] = useState('auto')
  const [project, setProject] = useState('none')
  const [level, setLevel] = useState<ExperienceLevel>('Intermediate')

  // Silent background intake analysis — drives routing and payload metadata only
  const result = useMemo(
    () =>
      q
        ? analyseQuery(q, specialist === 'auto' ? undefined : specialist)
        : null,
    [q, specialist],
  )

  useEffect(() => {
    if (!q || !result) return
    logActivity({
      kind: 'intake',
      title: q.length > 70 ? `${q.slice(0, 70)}…` : q,
      detail: result.primary
        ? `Routed to ${formatLabel(result.primary.specialist.name)}`
        : 'Intelligence Workspace synthesis',
      to: '/app/workspace',
    })
  }, [q, result])

  const submitPrompt = (rawText: string) => {
    const text = rawText.trim()
    if (!text) return
    setDraft('')
    void navigate({ search: { q: text } })
  }

  const handleFollowUp = (followUpLabel: string) => {
    if (!q) {
      submitPrompt(followUpLabel)
      return
    }
    const topic = q.length > 160 ? `${q.slice(0, 160).trim()}…` : q
    submitPrompt(`${followUpLabel} (continuing from: "${topic}")`)
  }

  const handleNewQuery = () => {
    setDraft('')
    void navigate({ search: { q: undefined } })
  }

  const resetContext = () => {
    setEnvironment('auto')
    setSpecialist('auto')
    setProject('none')
    setLevel('Intermediate')
  }

  const selectedProject = SAMPLE_PROJECTS.find((p) => p.id === project)
  const isActive = Boolean(q && result)

  const contextState: WorkspaceContextState = {
    environment,
    specialist,
    project,
    level,
  }

  return (
    <div
      className={cn(
        'mx-auto flex w-full max-w-3xl flex-col',
        isActive
          ? 'min-h-[calc(100vh-8rem)] gap-6 pb-8'
          : 'min-h-[calc(100vh-10rem)] justify-center gap-8 py-6 sm:py-12',
      )}
    >
      {/* Minimal header: calm and centered when idle, ultra-compact once submitted */}
      {isActive ? (
        <header className="flex items-center justify-between gap-3 border-b border-border/70 pb-3.5">
          <div className="min-w-0">
            <p className="eyebrow text-gold-strong">Central intelligence</p>
            <h1 className="mt-0.5 truncate text-xl font-medium text-foreground">
              Intelligence Workspace
            </h1>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleNewQuery}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <SquarePen /> New query
          </Button>
        </header>
      ) : (
        <header className="space-y-2.5 text-center">
          <p className="eyebrow text-gold-strong">Central intelligence</p>
          <h1 className="text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
            Intelligence Workspace
          </h1>
          <p className="mx-auto max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[0.95rem]">
            Ask a mining question, frame an operational problem, or explore a
            technical decision. Specialist routing and engineering context run
            quietly in the background.
          </p>
        </header>
      )}

      {/* Active synthesis thread */}
      {result && q ? (
        <SynthesisThread
          query={q}
          result={result}
          environment={environment}
          level={level}
          project={selectedProject}
          onFollowUp={handleFollowUp}
        />
      ) : null}

      {/* Centered composer */}
      <div className={cn(isActive && 'mt-auto pt-2')}>
        <WorkspaceComposer
          draft={draft}
          onDraftChange={setDraft}
          onSubmit={() => submitPrompt(draft)}
          context={contextState}
          onEnvironmentChange={setEnvironment}
          onSpecialistChange={setSpecialist}
          onProjectChange={setProject}
          onLevelChange={setLevel}
          onResetContext={resetContext}
          placeholder={
            isActive
              ? 'Ask a follow-up question or start a new technical inquiry…'
              : 'Describe a mining problem, site conditions or technical question…'
          }
        />
      </div>

      {/* Subtle example prompts shown only when idle */}
      {!isActive ? (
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
                <Link
                  to="/app/workspace"
                  search={{ q: example }}
                  className="group flex h-full items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3.5 text-sm leading-relaxed text-foreground/85 transition-colors hover:border-gold/60 hover:bg-gold-soft/25 motion-reduce:transition-none"
                >
                  <Sparkles
                    className="mt-0.5 size-4 shrink-0 text-gold-strong"
                    aria-hidden="true"
                  />
                  <span>{example}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function WorkspaceComposer({
  draft,
  onDraftChange,
  onSubmit,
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
  context: WorkspaceContextState
  onEnvironmentChange: (value: string) => void
  onSpecialistChange: (value: string) => void
  onProjectChange: (value: string) => void
  onLevelChange: (value: ExperienceLevel) => void
  onResetContext: () => void
  placeholder: string
}) {
  const [contextOpen, setContextOpen] = useState(false)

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

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="rounded-2xl border border-border bg-card p-3 shadow-xs transition-colors focus-within:border-gold/65 motion-reduce:transition-none"
    >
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
        rows={3}
        maxLength={4000}
        placeholder={placeholder}
        className="min-h-20 resize-none border-0 bg-transparent px-1.5 text-[0.95rem] leading-relaxed shadow-none focus-visible:ring-0"
      />

      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled
          title="File attachments arrive with secure storage"
          className="h-8 px-2.5 text-xs text-muted-foreground"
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
                  {LEVELS.map((l) => (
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
        ) : (
          <span className="hidden text-xs text-muted-foreground/80 sm:inline">
            Ctrl/⌘ + Enter to send
          </span>
        )}

        <Button
          type="submit"
          size="sm"
          disabled={!draft.trim()}
          aria-label="Analyse prompt"
          className="ml-auto h-8 rounded-lg bg-graphite px-3 text-xs text-graphite-foreground hover:bg-graphite-2"
        >
          Analyse
          <ArrowUp className="size-3.5 text-gold" />
        </Button>
      </div>
    </form>
  )
}

function SynthesisThread({
  query,
  result,
  environment,
  level,
  project,
  onFollowUp,
}: {
  query: string
  result: IntakeResult
  environment: string
  level: ExperienceLevel
  project?: (typeof SAMPLE_PROJECTS)[number]
  onFollowUp: (prompt: string) => void
}) {
  const jurisdiction = result.jurisdiction ?? project?.country ?? null

  const missing = useMemo(
    () =>
      jurisdiction
        ? result.missing.filter((m) => !m.startsWith('Project country'))
        : result.missing,
    [jurisdiction, result.missing],
  )

  const envName = ENVIRONMENTS.find((e) => e.id === environment)?.shortName
  const specialistName = result.primary
    ? formatLabel(result.primary.specialist.name)
    : undefined

  const requestPayload = useMemo(
    () =>
      JSON.stringify({
        prompt: query,
        environment: envName || 'Central Intelligence Workspace',
        specialist: specialistName || 'Automatic Specialist Routing',
        jurisdiction: jurisdiction || undefined,
        commodity: result.commodity || project?.commodity || undefined,
        miningMethod: project?.method || undefined,
        units: 'SI',
        experienceLevel: level,
        queryType: KIND_LABEL[result.kind],
        edseRequired: result.edse,
        safetyCritical: result.safetyCritical,
        missingEvidence: missing,
      }),
    [
      query,
      envName,
      specialistName,
      jurisdiction,
      result.commodity,
      project?.commodity,
      project?.method,
      level,
      result.kind,
      result.edse,
      result.safetyCritical,
      missing,
    ],
  )

  const [aiReply, setAiReply] = useState<string | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [isAnalysing, setIsAnalysing] = useState(false)
  const [stageIndex, setStageIndex] = useState(0)
  const [retryNonce, setRetryNonce] = useState(0)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  // Cycle progressively through thinking stages while awaiting synthesis
  useEffect(() => {
    if (!isAnalysing) return
    const intervalId = window.setInterval(() => {
      setStageIndex((prev) =>
        prev < THINKING_STAGES.length - 1 ? prev + 1 : prev,
      )
    }, 2200)
    return () => window.clearInterval(intervalId)
  }, [isAnalysing])

  useEffect(() => {
    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), 25000)

    async function fetchIntelligence() {
      setIsAnalysing(true)
      setStageIndex(0)
      setAiError(null)
      setAiReply(null)
      setCopied(false)

      try {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/mineiq-analyse`, {
          method: 'POST',
          headers: getSupabaseFunctionHeaders(),
          signal: controller.signal,
          body: requestPayload,
        })

        const rawText = await res.text()
        let data: { reply?: string; error?: string; message?: string } = {}
        try {
          data = JSON.parse(rawText)
        } catch {
          data = { error: rawText || `HTTP ${res.status}` }
        }

        if (!res.ok) {
          throw new Error(
            data?.error ||
              data?.message ||
              `Analysis request failed with status ${res.status}.`,
          )
        }

        if (!controller.signal.aborted) {
          setAiReply(
            String(data?.reply || '').trim() ||
              'No response text was returned by the intelligence engine.',
          )
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setAiError(
            err instanceof Error
              ? err.message
              : 'Unable to reach the MINEIQ Intelligence Engine.',
          )
        } else if (err instanceof DOMException && err.name === 'AbortError') {
          setAiError(
            'The request timed out after 25 seconds. Check your connection and try again.',
          )
        }
      } finally {
        window.clearTimeout(timeoutId)
        setIsAnalysing(false)
      }
    }

    void fetchIntelligence()
    return () => {
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [requestPayload, retryNonce])

  const followUps = useMemo(
    () => buildFollowUpPrompts(result, jurisdiction),
    [result, jurisdiction],
  )

  const handleCopy = async () => {
    if (!aiReply) return
    try {
      await navigator.clipboard.writeText(aiReply)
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

  const handleExportMarkdown = () => {
    if (!aiReply) return
    const dateStamp = new Date().toISOString().slice(0, 10)
    const markdown = [
      '# MINEIQ Intelligence Synthesis',
      '',
      `Date: ${new Date().toISOString()}`,
      '',
      '## Prompt',
      '',
      query,
      '',
      '## Synthesis',
      '',
      aiReply,
      '',
      '---',
      'Decision support generated by MINEIQ Intelligence Engine (mineiq-analyse). Not a certified engineering report or statutory determination.',
      '',
    ].join('\n')
    downloadText(`mineiq-synthesis-${dateStamp}.md`, markdown, 'text/markdown')
    toast.success('Synthesis exported as Markdown')
  }

  return (
    <section
      aria-labelledby="synthesis-heading"
      aria-live="polite"
      className="space-y-6"
    >
      {/* Submitted user prompt */}
      <div className="flex justify-end">
        <div className="max-w-[90%] rounded-2xl border border-border/80 bg-muted/70 px-5 py-3.5 text-[0.95rem] leading-relaxed text-foreground sm:max-w-[85%]">
          {query}
        </div>
      </div>

      {/* Dedicated response surface */}
      <article className="rounded-2xl border border-border bg-card p-5 sm:p-7">
        <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3.5">
          <h2
            id="synthesis-heading"
            className="flex items-center gap-2 font-sans text-sm font-semibold tracking-normal text-foreground"
          >
            <Sparkles
              className="size-4 text-gold-strong"
              aria-hidden="true"
            />
            MINEIQ Intelligence Synthesis
          </h2>
        </div>

        {/* Progressive thinking state */}
        {isAnalysing ? (
          <div className="space-y-4 py-6" role="status">
            <div className="flex items-center gap-3">
              <span
                className="relative flex size-2.5 shrink-0"
                aria-hidden="true"
              >
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex size-2.5 rounded-full bg-gold-strong" />
              </span>
              <span className="text-sm font-medium text-foreground/85">
                {THINKING_STAGES[stageIndex]}
              </span>
            </div>
            <div className="space-y-2.5 pt-1" aria-hidden="true">
              <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
              <div className="h-3 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
              <div className="h-3 w-11/12 animate-pulse rounded bg-muted motion-reduce:animate-none" />
              <div className="h-3 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            </div>
          </div>
        ) : aiError ? (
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
                <p className="mt-1 text-muted-foreground">{aiError}</p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRetryNonce((n) => n + 1)}
              className="shrink-0"
            >
              Retry
            </Button>
          </div>
        ) : aiReply ? (
          <div className="mt-5 space-y-5">
            <StructuredReply text={aiReply} />

            {/* Understated inline compliance note for safety-critical disciplines */}
            {result.safetyCritical ? (
              <p className="flex items-start gap-2 border-t border-border/70 pt-3.5 text-xs leading-relaxed text-muted-foreground">
                <ShieldAlert
                  className="mt-0.5 size-3.5 shrink-0 text-gold-strong"
                  aria-hidden="true"
                />
                <span>
                  Safety-critical discipline: verify recommendations on site and
                  obtain review and approval from a competent person under the
                  regulations that apply in
                  {jurisdiction
                    ? ` ${jurisdiction}`
                    : ' the project jurisdiction'}
                  .
                </span>
              </p>
            ) : null}

            {/* Subtle bottom actions and follow-up prompt pills */}
            <div className="space-y-3 border-t border-border/70 pt-4">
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
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportMarkdown}
                  className="h-7 rounded-lg px-2.5 text-xs"
                >
                  <Download className="size-3.5" /> Export (.md)
                </Button>
              </div>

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
            </div>
          </div>
        ) : null}
      </article>
    </section>
  )
}
