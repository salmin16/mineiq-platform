import { Link } from '@tanstack/react-router'
import { ArrowRight, Check, CircleDashed } from 'lucide-react'

import { PageHeader, StatusPill } from '@/components/app/status'
import { Button } from '@/components/ui/button'
import { getEnvironment, type EnvironmentId } from '@/config/environments'
import { cn } from '@/lib/utils'

/**
 * Overview screen for an environment with live intelligence synthesis
 * and staged roadmap capabilities. Shows scope and status clearly, and
 * links to tools that can be used today.
 */
export function EnvironmentOverview({
  id,
  assistant,
  children,
}: {
  id: EnvironmentId
  /** Live environment synthesis card rendered prominently below the header. */
  assistant?: React.ReactNode
  /** Optional environment-specific content that is genuinely usable today. */
  children?: React.ReactNode
}) {
  const env = getEnvironment(id)
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`${env.code} · ${env.purpose}`}
        title={env.name}
        description={env.summary}
        actions={<StatusPill status={env.status} />}
      />

      {assistant}

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <section
          aria-labelledby={`${id}-cap`}
          className="rounded-lg border border-border bg-card p-5"
        >
          <h2
            id={`${id}-cap`}
            className="font-sans text-base font-semibold tracking-normal"
          >
            Capabilities
          </h2>
          <ul className="mt-4 divide-y divide-border">
            {env.capabilities.map((c) => (
              <li key={c.title} className="flex gap-3 py-3">
                {c.live ? (
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-success"
                    aria-label="Available"
                  />
                ) : (
                  <CircleDashed
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-label="In development"
                  />
                )}
                <div>
                  <p
                    className={cn(
                      'text-sm font-medium',
                      !c.live && 'text-foreground/80',
                    )}
                  >
                    {c.title}
                  </p>
                  <p className="text-sm text-muted-foreground">{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-muted-foreground">
            The MINEIQ Intelligence Engine (mineiq-analyse) is active in this
            environment. Additional dedicated workflows land in milestone{' '}
            {env.milestone}.{' '}
            <Link
              to="/app/roadmap"
              className="underline underline-offset-2 hover:text-foreground"
            >
              View roadmap
            </Link>
          </p>
        </section>

        <section
          aria-labelledby={`${id}-cov`}
          className="rounded-lg border border-border bg-card p-5"
        >
          <h2
            id={`${id}-cov`}
            className="font-sans text-base font-semibold tracking-normal"
          >
            Coverage
          </h2>
          <ul className="mt-4 flex flex-wrap gap-1.5">
            {env.coverage.map((c) => (
              <li
                key={c}
                className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground/80"
              >
                {c}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {children}

      <section className="flex flex-col gap-4 rounded-lg border border-dashed border-gold/50 bg-gold-soft/50 p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gold-foreground">
          Active today: MINEIQ Intelligence Engine synthesis, deterministic
          engineering calculators, browser-based dataset profiling and
          specialist intake routing.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/app/engineering">Calculators</Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/app/workspace">
              Ask MINEIQ <ArrowRight />
            </Link>
          </Button>
        </div>
      </section>
    </div>
  )
}
