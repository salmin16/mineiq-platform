import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'

import { EnvironmentOverview } from '@/components/app/environment-overview'
import { CALCULATORS } from '@/lib/calculators'

export const Route = createFileRoute('/app/academy')({
  head: () => ({ meta: [{ title: 'Academy | MINEIQ' }] }),
  component: () => (
    <EnvironmentOverview id="academy">
      <section
        aria-labelledby="ac-ex"
        className="rounded-lg border border-border bg-card p-5"
      >
        <h2
          id="ac-ex"
          className="font-sans text-base font-semibold tracking-normal"
        >
          Worked calculation examples
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Each calculator shows its method and assumptions, so it already works
          as a worked example. Lessons will link to them directly.
        </p>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {CALCULATORS.map((c) => (
            <li key={c.id}>
              <Link
                to="/app/engineering"
                search={{ calc: c.id }}
                className="flex items-center justify-between rounded-md border border-border px-3 py-2.5 text-sm hover:border-gold/60"
              >
                <span>
                  <span className="block text-xs text-muted-foreground">
                    {c.category}
                  </span>
                  {c.name}
                </span>
                <ArrowRight
                  className="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </EnvironmentOverview>
  ),
})
