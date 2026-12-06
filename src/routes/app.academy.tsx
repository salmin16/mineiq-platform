import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'

import { EnvironmentAssistant } from '@/components/app/environment-assistant'
import { EnvironmentOverview } from '@/components/app/environment-overview'
import { CALCULATORS } from '@/lib/calculators'

const ACADEMY_STARTERS = [
  {
    label: 'Powder factor fundamentals',
    prompt:
      'Explain bench blast powder factor from first principles, show how burden, spacing and explosive density interact, and list common pitfalls for junior engineers.',
  },
  {
    label: 'Cut-off grade economics',
    prompt:
      'Walk through how metallurgical recovery, dilution, mining cost and metal price determine an open-pit break-even cut-off grade, with a compact comparison table.',
  },
  {
    label: 'Underground ventilation basics',
    prompt:
      'Summarise the core principles of underground mine ventilation, including airflow sizing for diesel fleets, airway resistance and statutory air quality checks.',
  },
] as const

export const Route = createFileRoute('/app/academy')({
  head: () => ({ meta: [{ title: 'Academy | MINEIQ' }] }),
  component: () => (
    <EnvironmentOverview
      id="academy"
      assistant={
        <EnvironmentAssistant
          environmentId="academy"
          environmentName="MINEIQ Academy"
          routeTo="/app/academy"
          specialist="Mining Education and Technical Fundamentals"
          title="Interactive Mining Tutor and Concept Synthesis"
          description="Request clear technical explanations, worked derivations and structured study briefs tailored to your discipline and experience level."
          placeholder="Ask for a concept breakdown, worked engineering example or study checklist (include your experience level or mining method for sharper depth)..."
          starterPrompts={ACADEMY_STARTERS}
        />
      }
    >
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
