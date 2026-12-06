import { cn } from '@/lib/utils'

/** MINEIQ mark: an open-pit bench section inside a survey square. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn('size-8', className)}
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="6"
        fill="var(--graphite-2)"
        stroke="var(--gold)"
        strokeOpacity="0.55"
      />
      <path
        d="M5 11h4l2 3h10l2-3h4"
        fill="none"
        stroke="var(--gold)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M8 15.5h3.5l2 3h5l2-3H24"
        fill="none"
        stroke="var(--gold)"
        strokeOpacity="0.75"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M11.5 20.5h2.5l1.2 2.5h1.6l1.2-2.5h2.5"
        fill="none"
        stroke="var(--gold)"
        strokeOpacity="0.5"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Logo({
  className,
  tone = 'light',
}: {
  className?: string
  tone?: 'light' | 'dark'
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      <span
        className={cn(
          'font-data text-[0.95rem] font-medium tracking-[0.22em]',
          tone === 'light' ? 'text-graphite-foreground' : 'text-foreground',
        )}
      >
        MINE<span className="text-gold">IQ</span>
      </span>
    </span>
  )
}
