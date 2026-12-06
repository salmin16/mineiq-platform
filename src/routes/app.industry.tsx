import { createFileRoute } from '@tanstack/react-router'
import { Info } from 'lucide-react'

import { EnvironmentOverview } from '@/components/app/environment-overview'

export const Route = createFileRoute('/app/industry')({
  head: () => ({ meta: [{ title: 'Industry Intelligence | MINEIQ' }] }),
  component: () => (
    <EnvironmentOverview id="industry">
      <section
        role="note"
        className="flex gap-3 rounded-lg border border-border bg-card p-5 text-sm"
      >
        <Info
          className="mt-0.5 size-4 shrink-0 text-gold-strong"
          aria-hidden="true"
        />
        <div>
          <p className="font-semibold">No news or market feed is connected.</p>
          <p className="mt-1 text-muted-foreground">
            MINEIQ will not show headlines or commodity prices until a licensed
            news source and market data provider are integrated. When they are,
            every item will show its publisher, publication date and — for
            prices — the observation timestamp and provider.
          </p>
        </div>
      </section>
    </EnvironmentOverview>
  ),
})
