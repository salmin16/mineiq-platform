'use client'

import * as React from 'react'

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

export function ActionTooltip({
  label,
  side = 'bottom',
  disabled = false,
  children,
}: {
  label: string
  side?: 'top' | 'right' | 'bottom' | 'left'
  disabled?: boolean
  children: React.ReactNode
}) {
  if (disabled) {
    return <>{children}</>
  }

  return (
    <Tooltip delayDuration={80}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side={side}
        sideOffset={6}
        className="rounded-full border border-sidebar-border/45 bg-graphite px-2.5 py-1 text-[0.72rem] font-medium text-graphite-foreground shadow-md"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
