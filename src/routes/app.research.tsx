import { createFileRoute } from '@tanstack/react-router'

import { EnvironmentOverview } from '@/components/app/environment-overview'

const SOURCE_CATEGORIES = [
  { name: 'International bodies', items: 'ICMM · ILO · ISO' },
  { name: 'Professional societies', items: 'ISRM · SME · AusIMM' },
  {
    name: 'Government',
    items:
      'National mining regulators · geological surveys · mineral departments',
  },
  {
    name: 'Academic',
    items: 'Peer-reviewed journals and conference proceedings',
  },
  { name: 'Manufacturers', items: 'Official technical documentation' },
  {
    name: 'Your organisation',
    items: 'Private documents, visible only to your project members',
  },
]

export const Route = createFileRoute('/app/research')({
  head: () => ({ meta: [{ title: 'Research | MINEIQ' }] }),
  component: () => (
    <EnvironmentOverview id="research">
      <section
        aria-labelledby="rs-src"
        className="rounded-lg border border-border bg-card p-5"
      >
        <h2
          id="rs-src"
          className="font-sans text-base font-semibold tracking-normal"
        >
          Planned source registry
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Sources are only cited once ingested and attributed. International
          guidance is not presented as binding law in any country.
        </p>
        <dl className="mt-4 grid gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {SOURCE_CATEGORIES.map((s) => (
            <div key={s.name} className="bg-card p-4">
              <dt className="text-sm font-medium">{s.name}</dt>
              <dd className="mt-1 text-xs text-muted-foreground">{s.items}</dd>
            </div>
          ))}
        </dl>
      </section>
    </EnvironmentOverview>
  ),
})
