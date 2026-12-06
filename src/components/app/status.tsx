import { CircleDashed, CircleDot, FlaskConical } from 'lucide-react'

import { STATUS_LABEL, type EnvironmentStatus } from '@/config/environments'
import { cn } from '@/lib/utils'

export function StatusPill({
  status,
  className,
}: {
  status: EnvironmentStatus
  className?: string
}) {
  const Icon = status === 'planned' ? CircleDashed : CircleDot
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.7rem] font-medium',
        status === 'planned'
          ? 'border-border text-muted-foreground'
          : 'border-gold/40 bg-gold-soft text-gold-foreground',
        className,
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  )
}

/** Marks any content that comes from src/fixtures. */
export function SampleTag({
  className,
  label = 'Sample',
}: {
  className?: string
  label?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border border-dashed border-muted-foreground/40 px-1.5 py-px font-data text-[0.62rem] uppercase tracking-[0.12em] text-muted-foreground',
        className,
      )}
    >
      <FlaskConical className="size-3" aria-hidden="true" />
      {label}
    </span>
  )
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string
  title: string
  description?: string
  actions?: React.ReactNode
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-end md:justify-between">
      <div className="max-w-3xl">
        <p className="eyebrow text-gold-strong">{eyebrow}</p>
        <h1 className="mt-2 text-3xl font-medium text-foreground md:text-[2.4rem] md:leading-tight">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 text-[0.95rem] leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
      ) : null}
    </header>
  )
}
