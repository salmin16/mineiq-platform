import {
  AlertTriangle,
  Check,
  Copy,
  CornerDownLeft,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { StructuredReply } from '@/components/app/structured-reply'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { EnvironmentId } from '@/config/environments'
import { normalizeWorkspaceEnvironment } from '@/config/workspace-environments'
import { logActivity } from '@/lib/activity'
import { normalizeLatexText } from '@/lib/latex-text'
import { getSupabaseFunctionHeaders, SUPABASE_URL } from '@/lib/supabase'
import { buildAdaptiveUserMemory } from '@/lib/workspace-memory'
import { loadSessions } from '@/lib/workspace-sessions'
import { cn } from '@/lib/utils'

export interface StarterPrompt {
  label: string
  prompt: string
}

export interface EnvironmentAssistantProps {
  environmentId: EnvironmentId
  environmentName: string
  routeTo:
    | '/app/academy'
    | '/app/engineering'
    | '/app/data'
    | '/app/research'
    | '/app/consultancy'
    | '/app/industry'
  specialist: string
  eyebrow?: string
  title: string
  description: string
  placeholder: string
  starterPrompts: readonly [StarterPrompt, StarterPrompt, StarterPrompt]
  contextNote?: string
  defaultJurisdiction?: string
  defaultCommodity?: string
  defaultMiningMethod?: string
}

const ENV_ATTEMPT_TIMEOUT_MS = 60000
const ENV_RETRY_DELAY_MS = 1000
const ENV_BUSY_MESSAGE =
  'MINEIQ Intelligence Synthesis is temporarily busy. Please try again in a moment.'
const ENV_NETWORK_MESSAGE =
  'Connection interrupted while reaching MINEIQ Intelligence Synthesis. Please check your connection and retry.'
const ENV_NETWORK_ERROR_PATTERN =
  /load\s+failed|failed\s+to\s+fetch|networkerror|network\s+request\s+failed|fetch\s+failed|internet\s+connection\s+appears\s+to\s+be\s+offline/i
const ENV_UPSTREAM_PATTERN =
  /gemini|google|api\b|api[_ ]?key|quota|billing|supabase|deno|stack|http\s*\d{3}/i

function sleepWithAbortSignal(ms: number, signal: AbortSignal): Promise<void> {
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

export function EnvironmentAssistant({
  environmentId,
  environmentName,
  routeTo,
  specialist,
  eyebrow = 'MINEIQ Intelligence Engine · Active',
  title,
  description,
  placeholder,
  starterPrompts,
  contextNote,
  defaultJurisdiction,
  defaultCommodity,
  defaultMiningMethod,
}: EnvironmentAssistantProps) {
  const [prompt, setPrompt] = useState('')
  const [lastSubmitted, setLastSubmitted] = useState<string | null>(null)
  const [reply, setReply] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [copied, setCopied] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const runSynthesis = async (rawPrompt: string) => {
    const trimmed = rawPrompt.trim()
    if (!trimmed) return

    abortRef.current?.abort()
    const sessionController = new AbortController()
    abortRef.current = sessionController

    setIsLoading(true)
    setError(null)
    setReply(null)
    setCopied(false)
    setLastSubmitted(trimmed)

    const enrichedPrompt = contextNote
      ? `Active environment context: ${contextNote}\n\nRequest: ${trimmed}`
      : trimmed

    const userMemory = buildAdaptiveUserMemory({
      currentPrompt: trimmed,
      sessions: loadSessions(),
    })

    const requestBody = JSON.stringify({
      prompt: enrichedPrompt,
      environment: normalizeWorkspaceEnvironment(environmentId),
      specialist,
      jurisdiction: defaultJurisdiction,
      commodity: defaultCommodity,
      miningMethod: defaultMiningMethod,
      units: 'SI',
      userMemory,
    })

    try {
      const headers = getSupabaseFunctionHeaders()
      let data: { reply?: string; error?: string; message?: string } = {}

      for (let attempt = 0; attempt <= 1; attempt++) {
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
        }, ENV_ATTEMPT_TIMEOUT_MS)

        let res: Response
        let rawText: string
        try {
          res = await fetch(`${SUPABASE_URL}/functions/v1/mineiq-analyse`, {
            method: 'POST',
            mode: 'cors',
            cache: 'no-store',
            headers,
            signal: attemptController.signal,
            body: requestBody,
          })
          rawText = await res.text()
        } catch (fetchErr) {
          if (sessionController.signal.aborted) {
            throw fetchErr
          }
          if (attemptTimedOut) {
            throw new Error(
              'The request timed out after 60 seconds. Check your connection and try again.',
              { cause: fetchErr },
            )
          }
          const isNetworkErr =
            fetchErr instanceof TypeError ||
            (fetchErr instanceof Error &&
              ENV_NETWORK_ERROR_PATTERN.test(fetchErr.message))
          if (isNetworkErr) {
            if (attempt === 0) {
              await sleepWithAbortSignal(
                ENV_RETRY_DELAY_MS,
                sessionController.signal,
              )
              continue
            }
            throw new Error(ENV_NETWORK_MESSAGE, { cause: fetchErr })
          }
          throw fetchErr
        } finally {
          window.clearTimeout(attemptTimeoutId)
          sessionController.signal.removeEventListener('abort', onSessionAbort)
        }

        data = {}
        try {
          data = JSON.parse(rawText)
        } catch {
          data = { error: rawText || `HTTP ${res.status}` }
        }

        if (res.ok) {
          break
        }

        const isTransient =
          res.status === 502 ||
          res.status === 503 ||
          res.status === 504 ||
          res.status === 429
        if (isTransient && attempt === 0) {
          await sleepWithAbortSignal(
            ENV_RETRY_DELAY_MS,
            sessionController.signal,
          )
          continue
        }

        const rawErr = (data?.error || data?.message || '').trim()
        throw new Error(
          res.status >= 500 ||
            res.status === 429 ||
            res.status === 401 ||
            res.status === 403 ||
            !rawErr ||
            ENV_UPSTREAM_PATTERN.test(rawErr)
            ? ENV_BUSY_MESSAGE
            : rawErr,
        )
      }

      if (!sessionController.signal.aborted) {
        const text =
          String(data?.reply || '').trim() ||
          'No response text was returned by the intelligence engine.'
        setReply(text)
        logActivity({
          kind: 'intake',
          title: trimmed.length > 70 ? `${trimmed.slice(0, 70)}…` : trimmed,
          detail: `${environmentName} synthesis`,
          to: routeTo,
        })
      }
    } catch (err) {
      if (abortRef.current !== sessionController) {
        return
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError(
          'The request timed out after 60 seconds. Check your connection and try again.',
        )
      } else {
        const rawMsg = err instanceof Error ? err.message : ''
        const safeMsg = ENV_NETWORK_ERROR_PATTERN.test(rawMsg)
          ? ENV_NETWORK_MESSAGE
          : !rawMsg || ENV_UPSTREAM_PATTERN.test(rawMsg)
            ? ENV_BUSY_MESSAGE
            : rawMsg
        setError(safeMsg)
      }
    } finally {
      if (abortRef.current === sessionController) {
        setIsLoading(false)
      }
    }
  }

  const handleSubmit = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    void runSynthesis(prompt)
  }

  const handleStarterClick = (starter: StarterPrompt) => {
    setPrompt(starter.prompt)
    void runSynthesis(starter.prompt)
  }

  const handleCopy = async () => {
    if (!reply) return
    try {
      await navigator.clipboard.writeText(normalizeLatexText(reply))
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

  const handleReset = () => {
    abortRef.current?.abort()
    setIsLoading(false)
    setPrompt('')
    setReply(null)
    setError(null)
    setLastSubmitted(null)
    setCopied(false)
  }

  const inputId = `${environmentId}-assistant-prompt`
  const headingId = `${environmentId}-assistant-heading`

  return (
    <section
      aria-labelledby={headingId}
      className="overflow-hidden rounded-xl border border-gold/35 bg-card"
    >
      {/* Graphite header bar */}
      <div className="relative overflow-hidden bg-graphite px-5 py-5 text-graphite-foreground sm:px-6">
        <div
          className="pointer-events-none absolute inset-0 survey-grid opacity-55"
          aria-hidden="true"
        />
        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow flex items-center gap-2 text-gold">
              <span
                className="inline-block size-1.5 rounded-full bg-success"
                aria-hidden="true"
              />
              {eyebrow}
            </p>
            <h2
              id={headingId}
              className="mt-1.5 text-xl font-medium text-white sm:text-2xl"
            >
              {title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-graphite-foreground/75">
              {description}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/35 bg-graphite-2 px-2.5 py-1 font-data text-[0.68rem] text-gold">
              <Sparkles className="size-3" aria-hidden="true" />
              mineiq-analyse
            </span>
          </div>
        </div>
      </div>

      {/* Interactive body */}
      <div className="space-y-5 p-5 sm:p-6">
        {/* Starter prompts */}
        <div>
          <p className="eyebrow text-muted-foreground">
            Starter prompts for {environmentName}
          </p>
          <div className="mt-2.5 grid gap-2.5 md:grid-cols-3">
            {starterPrompts.map((starter) => (
              <button
                key={starter.label}
                type="button"
                disabled={isLoading}
                onClick={() => handleStarterClick(starter)}
                className={cn(
                  'group flex flex-col items-start rounded-lg border border-border bg-background p-3.5 text-left transition-colors hover:border-gold/70 hover:bg-gold-soft/35 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
                )}
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles
                    className="size-3.5 shrink-0 text-gold-strong"
                    aria-hidden="true"
                  />
                  {starter.label}
                </span>
                <span className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {starter.prompt}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Focused prompt form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-lg border border-input bg-background p-2.5 transition-colors focus-within:border-gold/70 motion-reduce:transition-none"
        >
          <Label htmlFor={inputId} className="sr-only">
            Prompt for {environmentName}
          </Label>
          <Textarea
            id={inputId}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                handleSubmit(e)
              }
            }}
            rows={3}
            maxLength={4000}
            placeholder={placeholder}
            className="min-h-20 resize-y border-0 bg-transparent text-sm shadow-none focus-visible:ring-0"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-1 pt-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {contextNote ? (
                <span className="truncate rounded bg-gold-soft px-2 py-0.5 font-data text-[0.7rem] text-gold-foreground">
                  Context: {contextNote}
                </span>
              ) : null}
              <span className="hidden sm:inline">
                Specialist: {specialist} · Ctrl/⌘ + Enter to run
              </span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {prompt || reply || error ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleReset}
                  disabled={isLoading}
                >
                  <RotateCcw /> Clear
                </Button>
              ) : null}
              <Button
                type="submit"
                size="sm"
                disabled={isLoading || !prompt.trim()}
                className="bg-graphite text-graphite-foreground hover:bg-graphite-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="animate-spin motion-reduce:animate-none" />
                    Synthesising…
                  </>
                ) : (
                  <>
                    <Sparkles className="text-gold" />
                    Synthesise
                    <CornerDownLeft />
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>

        {/* Output area */}
        <div aria-live="polite">
          {isLoading ? (
            <div className="space-y-3 rounded-lg border border-border bg-background p-5">
              <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
                <Loader2
                  className="size-4 animate-spin text-gold-strong motion-reduce:animate-none"
                  aria-hidden="true"
                />
                <span>
                  Synthesising structured guidance for {environmentName}…
                </span>
              </div>
              <div className="space-y-2 pt-1" aria-hidden="true">
                <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                <div className="h-3 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
                <div className="h-3 w-5/6 animate-pulse rounded bg-muted motion-reduce:animate-none" />
              </div>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/8 p-4 text-sm sm:flex-row sm:items-start sm:justify-between"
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
                  <p className="mt-1 text-muted-foreground">{error}</p>
                </div>
              </div>
              {lastSubmitted ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void runSynthesis(lastSubmitted)}
                  className="shrink-0"
                >
                  Retry
                </Button>
              ) : null}
            </div>
          ) : reply ? (
            <div className="overflow-hidden rounded-lg border border-border bg-background">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Sparkles
                    className="size-4 text-gold-strong"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-foreground">
                    Structured synthesis
                  </span>
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    · {specialist}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopy()}
                >
                  {copied ? (
                    <>
                      <Check className="text-success" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy /> Copy
                    </>
                  )}
                </Button>
              </div>
              <div className="space-y-3.5 px-4 py-4 sm:px-5 sm:py-5">
                <StructuredReply text={reply} />
              </div>
              <div className="border-t border-border bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
                Decision support generated by the MINEIQ Intelligence Engine
                (mineiq-analyse). Confirm site-specific parameters, statutory
                rules and safety-critical actions with a qualified professional.
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
