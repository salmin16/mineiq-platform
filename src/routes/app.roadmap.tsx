import { createFileRoute } from '@tanstack/react-router'
import { Check, CircleDashed, CircleDot } from 'lucide-react'

import { PageHeader } from '@/components/app/status'
import { MILESTONES } from '@/config/roadmap'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app/roadmap')({
  head: () => ({ meta: [{ title: 'Product roadmap | MINEIQ' }] }),
  component: Roadmap,
})

const STATE = {
  done: { icon: Check, label: 'Delivered', tone: 'bg-success text-white' },
  next: {
    icon: CircleDot,
    label: 'Next',
    tone: 'bg-gold text-gold-foreground',
  },
  planned: {
    icon: CircleDashed,
    label: 'Planned',
    tone: 'bg-muted text-muted-foreground',
  },
} as const

function Roadmap() {
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Product roadmap"
        title="Built in controlled milestones"
        description="Each milestone is complete only when its functionality is implemented and tested. Features appear as “In development” in the app until then."
      />
      <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[1.05rem] before:w-px before:bg-border">
        {MILESTONES.map((m) => {
          const s = STATE[m.state]
          return (
            <li
              key={m.n}
              className="relative grid grid-cols-[2.2rem_1fr] gap-4"
            >
              <span
                className={cn(
                  'relative z-10 flex size-9 items-center justify-center rounded-full font-data text-xs',
                  s.tone,
                )}
              >
                {m.state === 'done' ? (
                  <s.icon className="size-4" aria-hidden="true" />
                ) : (
                  m.n
                )}
              </span>
              <div
                className={cn(
                  'rounded-lg border bg-card p-5',
                  m.state === 'next' ? 'border-gold/50' : 'border-border',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-sans text-base font-semibold tracking-normal">
                    {m.n}. {m.title}
                  </h2>
                  <span className="eyebrow text-muted-foreground">
                    · {s.label}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {m.outcome}
                </p>
                <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                  {m.items.map((i) => (
                    <li key={i} className="flex gap-2 text-foreground/80">
                      <span
                        aria-hidden="true"
                        className="mt-2 size-1 shrink-0 rounded-full bg-gold"
                      />
                      {i}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
