import { createFileRoute } from '@tanstack/react-router'
import { Info } from 'lucide-react'

import { EnvironmentAssistant } from '@/components/app/environment-assistant'
import { EnvironmentOverview } from '@/components/app/environment-overview'

const INDUSTRY_STARTERS = [
  {
    label: 'Critical minerals value chain',
    prompt:
      'Map the upstream mining, beneficiation and refining bottlenecks for battery-grade graphite and lithium, distinguishing structural industry factors from short-term market noise.',
  },
  {
    label: 'Jurisdictional fiscal comparison',
    prompt:
      'Provide a structured framework comparing mining royalties, local content rules, environmental permitting and closure bonding across major African and Australian mining jurisdictions.',
  },
  {
    label: 'Mine decarbonisation levers',
    prompt:
      'Compare the operational readiness, capital profile and site constraints of grid renewables, battery-electric underground fleets and trolley-assist haulage in a concise table.',
  },
] as const

export const Route = createFileRoute('/app/industry')({
  head: () => ({ meta: [{ title: 'Industry Intelligence | MINEIQ' }] }),
  component: () => (
    <EnvironmentOverview
      id="industry"
      assistant={
        <EnvironmentAssistant
          environmentId="industry"
          environmentName="MINEIQ Industry Intelligence"
          routeTo="/app/industry"
          specialist="Global Mining Industry, Policy and Market Context"
          title="Industry Structure, Policy and Value-Chain Synthesis"
          description="Explore commodity value chains, jurisdictional policy frameworks and operational technology trends using the active MINEIQ Intelligence Engine without fabricated live prices."
          placeholder="Ask about commodity value chains, permitting frameworks, fleet electrification or strategic mining industry drivers..."
          starterPrompts={INDUSTRY_STARTERS}
        />
      }
    >
      <section
        role="note"
        className="flex gap-3 rounded-lg border border-border bg-card p-5 text-sm"
      >
        <Info
          className="mt-0.5 size-4 shrink-0 text-gold-strong"
          aria-hidden="true"
        />
        <div>
          <p className="font-semibold">
            Live synthesis is active; external news and price feeds are not yet
            connected.
          </p>
          <p className="mt-1 text-muted-foreground">
            You can run structural industry, policy and value-chain briefings
            above today. MINEIQ will not display live headlines or spot
            commodity prices until licensed news and market data providers are
            integrated with publisher attribution and timestamps.
          </p>
        </div>
      </section>
    </EnvironmentOverview>
  ),
})
