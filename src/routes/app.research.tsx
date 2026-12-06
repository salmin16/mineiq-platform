import { createFileRoute } from '@tanstack/react-router'

import { EnvironmentAssistant } from '@/components/app/environment-assistant'
import { EnvironmentOverview } from '@/components/app/environment-overview'

const RESEARCH_STARTERS = [
  {
    label: 'Paste fill versus cemented rockfill',
    prompt:
      'Compare cemented paste backfill and cemented rockfill for deep underground stoping in a structured table covering strength, drainage, capital cost, cycle time and key risk factors.',
  },
  {
    label: 'Tailings governance standards',
    prompt:
      'Outline the main technical and governance principles of the Global Industry Standard on Tailings Management (GISTM) and note where national mining regulations still take precedence.',
  },
  {
    label: 'Bulk ore sorting applicability',
    prompt:
      'Summarise the technical evidence and orebody prerequisites for sensor-based bulk ore sorting in copper and gold operations, including key testwork stages before feasibility.',
  },
] as const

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
    <EnvironmentOverview
      id="research"
      assistant={
        <EnvironmentAssistant
          environmentId="research"
          environmentName="MINEIQ Research"
          routeTo="/app/research"
          specialist="Mining Research, Standards and Technical Literature"
          title="Technical Literature Framing and Evidence Synthesis"
          description="Compare mining methods, map engineering standards and distinguish general scientific principles from country-specific statutory requirements."
          placeholder="Ask for a comparative technical review, testwork roadmap or standards comparison (note the project jurisdiction for regulatory questions)..."
          starterPrompts={RESEARCH_STARTERS}
        />
      }
    >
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
