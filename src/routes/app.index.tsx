import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  Calculator,
  ChartColumnBig,
  CornerDownLeft,
  History,
  Pickaxe,
  Sparkles,
  Trash2,
  Wind,
} from 'lucide-react'
import { useState } from 'react'

import { SampleTag, StatusPill } from '@/components/app/status'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ENVIRONMENTS } from '@/config/environments'
import { SAMPLE_PROJECTS } from '@/fixtures'
import { clearActivity, timeAgo, useActivity } from '@/lib/activity'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app/')({
  head: () => ({ meta: [{ title: 'Dashboard | MINEIQ' }] }),
  component: Dashboard,
})

const QUICK_STARTS = [
  {
    label: 'Bench blast powder factor',
    detail: 'Drilling and Blasting',
    icon: Pickaxe,
    calc: 'blast-powder-factor',
  },
  {
    label: 'Airflow vs diesel dilution',
    detail: 'Ventilation',
    icon: Wind,
    calc: 'vent-diesel-airflow',
  },
  {
    label: 'Two-product recovery',
    detail: 'Mineral Processing',
    icon: Calculator,
    calc: 'two-product-recovery',
  },
  {
    label: 'Gold break-even grade',
    detail: 'Mining Economics',
    icon: Calculator,
    calc: 'gold-break-even-grade',
  },
] as const

function Dashboard() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const { items, ready } = useActivity()

  const submit = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    if (!q.trim()) return
    void navigate({ to: '/app/workspace', search: { q: q.trim() } })
  }

  return (
    <div className="space-y-10">
      {/* Welcome + central prompt */}
      <section className="relative overflow-hidden rounded-xl bg-graphite p-6 text-graphite-foreground sm:p-9">
        <div
          className="pointer-events-none absolute inset-0 survey-grid opacity-70"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-0 contour-lines"
          aria-hidden="true"
        />
        <div className="relative">
          <p className="eyebrow text-gold">Welcome to MINEIQ</p>
          <h1 className="mt-2 max-w-2xl text-3xl font-medium text-white md:text-[2.5rem] md:leading-tight">
            What are you working on today?
          </h1>
          <form onSubmit={submit} className="mt-7 max-w-3xl">
            <label htmlFor="dash-prompt" className="sr-only">
              Describe a mining question or problem
            </label>
            <div className="rounded-lg border border-graphite-foreground/15 bg-graphite-2/80 p-2 focus-within:border-gold/60">
              <Textarea
                id="dash-prompt"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) submit(e)
                }}
                rows={2}
                placeholder="e.g. Our decline development advance fell from 4.2 m to 3.1 m per blast in Zambia — what should we check first?"
                className="min-h-16 resize-none border-0 bg-transparent text-[0.95rem] text-white shadow-none placeholder:text-graphite-foreground/45 focus-visible:ring-0"
              />
              <div className="flex items-center justify-between gap-3 px-2 pb-1">
                <p className="hidden text-xs text-graphite-foreground/50 sm:block">
                  Routed to the right specialist · jurisdiction detected from
                  your question, not your location
                </p>
                <Button
                  type="submit"
                  size="sm"
                  disabled={!q.trim()}
                  className="ml-auto bg-gold text-gold-foreground hover:bg-gold/90"
                >
                  Analyse <CornerDownLeft />
                </Button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Quick starts */}
      <section aria-labelledby="qs-h">
        <div className="flex items-end justify-between">
          <h2 id="qs-h" className="text-xl font-medium">
            Quick start
          </h2>
          <Link
            to="/app/engineering"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            All calculators →
          </Link>
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-5">
          {QUICK_STARTS.map((qs) => (
            <li key={qs.calc}>
              <Link
                to="/app/engineering"
                search={{ calc: qs.calc }}
                className="group flex h-full flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 transition-colors hover:border-gold/60"
              >
                <qs.icon
                  className="size-5 text-gold-strong"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {qs.label}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {qs.detail}
                  </p>
                </div>
              </Link>
            </li>
          ))}
          <li>
            <Link
              to="/app/data"
              search={{ sample: true }}
              className="group flex h-full flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 transition-colors hover:border-gold/60"
            >
              <ChartColumnBig
                className="size-5 text-gold-strong"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-medium text-foreground">
                  Profile a production log
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Data Intelligence
                </p>
              </div>
            </Link>
          </li>
        </ul>
      </section>

      <div className="grid gap-10 xl:grid-cols-[1.55fr_1fr]">
        {/* Environments */}
        <section aria-labelledby="env-h">
          <h2 id="env-h" className="text-xl font-medium">
            Environments
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {ENVIRONMENTS.map((env) => (
              <li key={env.id}>
                <Link
                  to={env.to}
                  className={cn(
                    'group flex h-full flex-col rounded-lg border bg-card p-5 transition-colors hover:border-gold/60',
                    env.status === 'planned'
                      ? 'border-border'
                      : 'border-gold/35',
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex size-9 items-center justify-center rounded-md bg-graphite text-gold">
                      <env.icon className="size-4.5" aria-hidden="true" />
                    </span>
                    <StatusPill status={env.status} />
                  </div>
                  <p className="mt-4 font-display text-lg text-foreground">
                    {env.shortName}
                  </p>
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                    {env.summary}
                  </p>
                  <span className="mt-auto flex items-center gap-1 pt-4 text-xs font-medium text-muted-foreground group-hover:text-gold-strong">
                    Open{' '}
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-10">
          {/* Recent activity */}
          <section aria-labelledby="act-h">
            <div className="flex items-center justify-between">
              <h2 id="act-h" className="text-xl font-medium">
                Recent activity
              </h2>
              {items.length > 0 ? (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={clearActivity}
                  className="text-muted-foreground"
                >
                  <Trash2 /> Clear
                </Button>
              ) : null}
            </div>
            <div className="mt-4 rounded-lg border border-border bg-card">
              {!ready ? (
                <div className="space-y-3 p-4" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-10 animate-pulse rounded bg-muted motion-reduce:animate-none"
                    />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="flex flex-col items-center px-6 py-10 text-center">
                  <History
                    className="size-6 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <p className="mt-3 text-sm font-medium">Nothing here yet</p>
                  <p className="mt-1 max-w-xs text-sm text-muted-foreground">
                    Calculations, dataset analyses and workspace questions you
                    run appear here. They are stored in this browser only.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {items.slice(0, 6).map((a) => (
                    <li key={a.id}>
                      <Link
                        to={a.to}
                        className="flex items-start gap-3 px-4 py-3 hover:bg-muted/60"
                      >
                        <span
                          className="mt-1 size-1.5 shrink-0 rounded-full bg-gold"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {a.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {a.detail}
                          </p>
                        </div>
                        <span className="shrink-0 font-data text-[0.68rem] text-muted-foreground">
                          {timeAgo(a.at)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Sample projects */}
          <section aria-labelledby="proj-h">
            <div className="flex items-center justify-between">
              <h2 id="proj-h" className="text-xl font-medium">
                Projects
              </h2>
              <SampleTag label="Sample workspaces" />
            </div>
            <ul className="mt-4 space-y-2.5">
              {SAMPLE_PROJECTS.map((p) => (
                <li
                  key={p.id}
                  className="rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">{p.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {p.type} · {p.country}
                      </p>
                    </div>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-data text-[0.65rem] text-muted-foreground">
                      {p.stage}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Saved projects with their own jurisdiction, files and history
              arrive with accounts —{' '}
              <Link
                to="/app/roadmap"
                className="underline underline-offset-2 hover:text-foreground"
              >
                see roadmap
              </Link>
              .
            </p>
          </section>

          <Link
            to="/app/workspace"
            className="flex items-center justify-between rounded-lg border border-dashed border-gold/50 bg-gold-soft/60 p-4 text-sm hover:bg-gold-soft"
          >
            <span className="flex items-center gap-2 font-medium text-gold-foreground">
              <Sparkles
                className="size-4 text-gold-strong"
                aria-hidden="true"
              />{' '}
              Open the Intelligence Workspace
            </span>
            <ArrowRight
              className="size-4 text-gold-strong"
              aria-hidden="true"
            />
          </Link>
        </div>
      </div>
    </div>
  )
}
