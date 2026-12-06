import { createFileRoute } from '@tanstack/react-router'

import { EnvironmentAssistant } from '@/components/app/environment-assistant'
import { EnvironmentOverview } from '@/components/app/environment-overview'

const CONSULTANCY_STARTERS = [
  {
    label: 'Technical due diligence scope',
    prompt:
      'Draft a structured scope of work and data-room request table for a preliminary technical due diligence review of a mid-tier open-pit gold operation.',
  },
  {
    label: 'Production debottlenecking brief',
    prompt:
      'Outline a preliminary consultancy assessment structure for an underground mine experiencing declining development advance and haulage congestion, including key risks and assumptions.',
  },
  {
    label: 'Surface-to-underground risk matrix',
    prompt:
      'Create a structured preliminary technical risk matrix for transitioning a surface gold pit to underground sublevel stoping, covering geotechnical, hydrogeological, ventilation and capital risks.',
  },
] as const

const REPORT_SECTIONS = [
  'Title and project information',
  'Scope of work',
  'Objectives',
  'Data and information received',
  'Methodology',
  'Assumptions',
  'Findings',
  'Technical analysis',
  'Calculations',
  'Risks and limitations',
  'Recommendations',
  'Implementation considerations',
  'References',
  'Review and approval status',
]

export const Route = createFileRoute('/app/consultancy')({
  head: () => ({ meta: [{ title: 'Consultancy | MINEIQ' }] }),
  component: () => (
    <EnvironmentOverview
      id="consultancy"
      assistant={
        <EnvironmentAssistant
          environmentId="consultancy"
          environmentName="MINEIQ Consultancy"
          routeTo="/app/consultancy"
          specialist="Mining Consultancy and Technical Advisory"
          title="Preliminary Assessment and Deliverable Synthesis"
          description="Generate structured scopes of work, preliminary risk registers, audit checklists and draft technical briefing sections ready for qualified review."
          placeholder="Specify the project type, assessment objective, jurisdiction and scope boundaries to draft a preliminary technical deliverable..."
          starterPrompts={CONSULTANCY_STARTERS}
        />
      }
    >
      <section
        aria-labelledby="cs-rep"
        className="grid gap-6 rounded-lg border border-border bg-card p-5 md:grid-cols-[1fr_1.4fr]"
      >
        <div>
          <h2
            id="cs-rep"
            className="font-sans text-base font-semibold tracking-normal"
          >
            Report structure
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Every deliverable carries a “Preliminary — AI-assisted draft” label
            until a named reviewer approves it. MINEIQ reports are not certified
            engineering reports or statutory documents.
          </p>
        </div>
        <ol className="grid gap-1.5 sm:grid-cols-2">
          {REPORT_SECTIONS.map((s, i) => (
            <li key={s} className="flex gap-2 text-sm">
              <span className="font-data text-xs text-gold-strong">
                {String(i + 1).padStart(2, '0')}
              </span>
              {s}
            </li>
          ))}
        </ol>
      </section>
    </EnvironmentOverview>
  ),
})
