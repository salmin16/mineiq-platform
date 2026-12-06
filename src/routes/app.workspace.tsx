import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CircleDashed,
  ClipboardList,
  CornerDownLeft,
  Gauge,
  MapPin,
  Paperclip,
  Ruler,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { PageHeader, SampleTag } from '@/components/app/status'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ENVIRONMENTS } from '@/config/environments'
import { SPECIALISTS } from '@/config/specialists'
import { EXAMPLE_PROMPTS, SAMPLE_PROJECTS } from '@/fixtures'
import { logActivity } from '@/lib/activity'
import { CALCULATORS } from '@/lib/calculators'
import { KIND_LABEL, analyseQuery, type IntakeResult } from '@/lib/intake'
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

const selectClass =
  'h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm'

function WorkspacePage() {
  const { q } = Route.useSearch()
  const navigate = useNavigate({ from: '/app/workspace' })
  const [draft, setDraft] = useState(q ?? '')
  const [environment, setEnvironment] = useState('auto')
  const [specialist, setSpecialist] = useState('auto')
  const [project, setProject] = useState('none')
  const [level, setLevel] = useState<(typeof LEVELS)[number]>('Intermediate')

  // Keep the editor in sync when the query changes via navigation (e.g. example links).
  const [syncedQ, setSyncedQ] = useState(q)
  if (q !== syncedQ) {
    setSyncedQ(q)
    setDraft(q ?? '')
  }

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
        ? `Routed to ${result.primary.specialist.name}`
        : 'No specialist matched',
      to: '/app/workspace',
    })
  }, [q, result])

  const submit = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    void navigate({ search: { q: text } })
  }

  const selectedProject = SAMPLE_PROJECTS.find((p) => p.id === project)

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Central intelligence"
        title="Intelligence Workspace"
        description="Describe a question or an operational problem. MINEIQ identifies the discipline, project jurisdiction and stated quantities, then lists the evidence a specialist needs before giving site-specific advice."
      />

      <div
        role="note"
        className="flex gap-3 rounded-lg border border-border bg-card p-4 text-sm"
      >
        <CircleDashed
          className="mt-0.5 size-4 shrink-0 text-gold-strong"
          aria-hidden="true"
        />
        <p className="text-muted-foreground">
          <strong className="font-semibold text-foreground">
            AI responses are not connected yet.
          </strong>{' '}
          This release runs transparent, on-device intake rules only — no
          generated answer is shown, and nothing leaves your browser. The AI
          engine uses this same routing when it lands (
          <Link
            to="/app/roadmap"
            className="underline underline-offset-2 hover:text-foreground"
          >
            milestone 4
          </Link>
          ).
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_17rem]">
        <form
          onSubmit={submit}
          className="rounded-xl border border-border bg-card p-3 focus-within:border-gold/60"
        >
          <Label htmlFor="ws-prompt" className="sr-only">
            Your question or problem
          </Label>
          <Textarea
            id="ws-prompt"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e)
            }}
            rows={5}
            maxLength={4000}
            placeholder="Describe the problem, the site conditions and what has changed. Include the project country if the question involves regulation or statutory safety requirements."
            className="min-h-32 resize-y border-0 bg-transparent text-[0.95rem] shadow-none focus-visible:ring-0"
          />
          <div className="flex flex-wrap items-center gap-2 border-t border-border px-1 pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled
              title="File attachments arrive with secure storage (milestone 7)"
            >
              <Paperclip /> Attach
            </Button>
            <span className="text-xs text-muted-foreground">
              Attachments arrive with secure storage · Ctrl/⌘ + Enter to analyse
            </span>
            <Button
              type="submit"
              size="sm"
              disabled={!draft.trim()}
              className="ml-auto"
            >
              Analyse <CornerDownLeft />
            </Button>
          </div>
        </form>

        <fieldset className="space-y-3 rounded-xl border border-border bg-card p-4">
          <legend className="eyebrow px-1 text-muted-foreground">
            Context
          </legend>
          <div className="space-y-1">
            <Label htmlFor="ws-env" className="text-xs">
              Environment
            </Label>
            <select
              id="ws-env"
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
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
              value={specialist}
              onChange={(e) => setSpecialist(e.target.value)}
              className={selectClass}
            >
              <option value="auto">Automatic routing</option>
              {SPECIALISTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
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
              value={project}
              onChange={(e) => setProject(e.target.value)}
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
              value={level}
              onChange={(e) =>
                setLevel(e.target.value as (typeof LEVELS)[number])
              }
              className={selectClass}
            >
              {LEVELS.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
        </fieldset>
      </div>

      {result && q ? (
        <IntakeView
          query={q}
          result={result}
          environment={environment}
          level={level}
          project={selectedProject}
        />
      ) : (
        <section aria-labelledby="ex-h">
          <h2 id="ex-h" className="text-lg font-medium">
            Try an example
          </h2>
          <ul className="mt-3 grid gap-3 md:grid-cols-2">
            {EXAMPLE_PROMPTS.map((p) => (
              <li key={p}>
                <Link
                  to="/app/workspace"
                  search={{ q: p }}
                  className="flex h-full items-start gap-3 rounded-lg border border-border bg-card p-4 text-sm text-foreground/85 transition-colors hover:border-gold/60"
                >
                  <Sparkles
                    className="mt-0.5 size-4 shrink-0 text-gold-strong"
                    aria-hidden="true"
                  />
                  {p}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function IntakeView({
  query,
  result,
  environment,
  level,
  project,
}: {
  query: string
  result: IntakeResult
  environment: string
  level: string
  project?: (typeof SAMPLE_PROJECTS)[number]
}) {
  // A selected project supplies the jurisdiction only if the question doesn't name one.
  const jurisdiction = result.jurisdiction ?? project?.country ?? null
  const jurisdictionSource = result.jurisdiction
    ? 'stated in your question'
    : project
      ? `from project “${project.name}”`
      : null
  const missing = jurisdiction
    ? result.missing.filter((m) => !m.startsWith('Project country'))
    : result.missing
  const relatedCalcs = CALCULATORS.filter((c) =>
    result.matches.slice(0, 3).some((m) => m.specialist.id === c.specialistId),
  )
  const envName = ENVIRONMENTS.find((e) => e.id === environment)?.shortName

  return (
    <section
      aria-labelledby="intake-h"
      className="space-y-5"
      aria-live="polite"
    >
      <div className="rounded-xl bg-graphite p-5 text-graphite-foreground sm:p-6">
        <p className="eyebrow text-gold">Intake analysis · rule-based</p>
        <h2
          id="intake-h"
          className="mt-2 font-sans text-base font-normal leading-relaxed tracking-normal text-white"
        >
          “{query}”
        </h2>
        <dl className="mt-5 grid gap-px overflow-hidden rounded-lg bg-graphite-foreground/10 sm:grid-cols-2 lg:grid-cols-4">
          <Fact
            icon={Gauge}
            label="Query type"
            value={KIND_LABEL[result.kind]}
          />
          <Fact
            icon={Users}
            label="Specialist"
            value={
              result.primary
                ? result.primary.specialist.name
                : 'Not identified — choose one manually'
            }
            sub={
              result.multidisciplinary
                ? `Multidisciplinary: ${result.matches
                    .filter((m) => m.score >= 2)
                    .map((m) => m.specialist.name)
                    .join(', ')}`
                : undefined
            }
          />
          <Fact
            icon={MapPin}
            label="Project jurisdiction"
            value={jurisdiction ?? 'Not stated'}
            sub={jurisdictionSource ?? 'Not inferred from your location'}
          />
          <Fact
            icon={Ruler}
            label="Stated quantities"
            value={
              result.quantities.length
                ? result.quantities.map((q) => q.raw).join(' · ')
                : 'None detected'
            }
            sub={
              result.commodity ? `Commodity: ${result.commodity}` : undefined
            }
          />
        </dl>
        <p className="mt-4 text-xs text-graphite-foreground/55">
          Response depth: {level}
          {envName ? ` · Environment: ${envName}` : ''}
          {result.primary?.matched.length
            ? ` · Matched terms: ${result.primary.matched.join(', ')}`
            : ''}
        </p>
      </div>

      {result.safetyCritical ? (
        <div
          role="note"
          className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm"
        >
          <ShieldAlert
            className="mt-0.5 size-4 shrink-0 text-warning"
            aria-hidden="true"
          />
          <p className="text-foreground/85">
            <strong className="font-semibold">
              Safety-critical discipline.
            </strong>{' '}
            Any recommendation will require site-specific assessment and review
            by a competent person under the regulations that apply in
            {jurisdiction ? ` ${jurisdiction}` : ' the project’s jurisdiction'}.
          </p>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-lg border border-border bg-card p-5">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <ClipboardList
              className="size-4 text-gold-strong"
              aria-hidden="true"
            />
            {result.edse
              ? 'EDSE step 3 — information needed before diagnosis'
              : 'Information that would sharpen the answer'}
          </p>
          {missing.length ? (
            <ol className="mt-3 space-y-2">
              {missing.map((m, i) => (
                <li key={m} className="flex gap-3 text-sm">
                  <span className="font-data text-xs text-gold-strong">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="text-foreground/85">{m}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              No specific gaps identified by the intake rules for this question
              type.
            </p>
          )}
          {result.edse ? (
            <p className="mt-4 rounded-md bg-muted p-3 text-xs leading-relaxed text-muted-foreground">
              This reads as an operational problem, so EDSE will not propose a
              cause until this evidence is supplied. Findings will then be
              classified as confirmed, probable, possible, ruled out or
              unsupported.
            </p>
          ) : null}
        </div>

        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-card p-5">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Calculator
                className="size-4 text-gold-strong"
                aria-hidden="true"
              />{' '}
              Related calculators
            </p>
            {relatedCalcs.length ? (
              <ul className="mt-3 space-y-1.5">
                {relatedCalcs.map((c) => (
                  <li key={c.id}>
                    <Link
                      to="/app/engineering"
                      search={{ calc: c.id }}
                      className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                    >
                      {c.name}{' '}
                      <ArrowRight
                        className="size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                No calculator matches this discipline yet.
              </p>
            )}
          </div>
          <div className="rounded-lg border border-border bg-card p-5">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />{' '}
              Not available yet
            </p>
            <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
              <li>Generated answer and follow-ups</li>
              <li>Citations from the knowledge base</li>
              <li>Save, export and feedback on responses</li>
            </ul>
          </div>
          {project ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <SampleTag /> Project context: {project.commodity} ·{' '}
              {project.method} · {project.stage}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}

function Fact({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Gauge
  label: string
  value: string
  sub?: string
}) {
  return (
    <div className={cn('bg-graphite p-4')}>
      <dt className="flex items-center gap-1.5 text-[0.72rem] text-graphite-foreground/55">
        <Icon className="size-3.5 text-gold" aria-hidden="true" />
        {label}
      </dt>
      <dd className="mt-1.5 text-sm font-medium text-white">{value}</dd>
      {sub ? (
        <dd className="mt-1 text-[0.72rem] text-graphite-foreground/55">
          {sub}
        </dd>
      ) : null}
    </div>
  )
}
