import {
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  X,
} from 'lucide-react'

import {
  formatFileSize,
  getAttachmentBadge,
  isSafeImagePreviewSrc,
  sanitizeAttachmentName,
} from '@/lib/workspace-attachments'
import type { AttachmentKind } from '@/lib/workspace-sessions'
import { cn } from '@/lib/utils'

export interface AttachmentCardItem {
  id: string
  name: string
  size: number
  kind: AttachmentKind
  previewUrl?: string
  thumbnailDataUrl?: string
  previewExcerpt?: string
}

function getBadgeTone(badge: string, kind: AttachmentKind): string {
  if (badge === 'PDF' || kind === 'pdf') {
    return 'border-destructive/25 bg-destructive/10 text-destructive'
  }
  if (
    badge === 'XLSX' ||
    badge === 'XLS' ||
    badge === 'CSV' ||
    kind === 'spreadsheet'
  ) {
    return 'border-success/30 bg-success/10 text-success'
  }
  if (badge === 'DOCX' || badge === 'DOC' || kind === 'document') {
    return 'border-gold/45 bg-gold-soft/80 text-gold-foreground'
  }
  return 'border-border bg-muted text-foreground/80'
}

function DocumentBadgeIcon({
  badge,
  kind,
}: {
  badge: string
  kind: AttachmentKind
}) {
  if (kind === 'image') {
    return <FileImage className="size-3 shrink-0" aria-hidden="true" />
  }
  if (
    kind === 'spreadsheet' ||
    badge === 'CSV' ||
    badge === 'XLSX' ||
    badge === 'XLS'
  ) {
    return <FileSpreadsheet className="size-3 shrink-0" aria-hidden="true" />
  }
  if (badge === 'MD') {
    return <FileCode2 className="size-3 shrink-0" aria-hidden="true" />
  }
  return <FileText className="size-3 shrink-0" aria-hidden="true" />
}

function getFallbackSubtitle(badge: string, kind: AttachmentKind): string {
  switch (kind) {
    case 'pdf':
      return 'PDF document'
    case 'spreadsheet':
      return badge === 'CSV' ? 'CSV dataset' : 'Spreadsheet workbook'
    case 'document':
      return 'Word document'
    case 'text':
      return badge === 'MD' ? 'Markdown note' : 'Text document'
    case 'image':
      return 'Image'
  }
}

export function AttachmentPreviewCard({
  item,
  variant = 'composer',
  onRemove,
  onInspect,
}: {
  item: AttachmentCardItem
  variant?: 'composer' | 'message'
  onRemove?: (id: string) => void
  onInspect?: (item: AttachmentCardItem) => void
}) {
  const safeName = sanitizeAttachmentName(item.name)
  const badge = getAttachmentBadge(safeName, item.kind)
  const imageSrc = isSafeImagePreviewSrc(item.previewUrl)
    ? item.previewUrl
    : isSafeImagePreviewSrc(item.thumbnailDataUrl)
      ? item.thumbnailDataUrl
      : undefined

  const interactiveProps = onInspect
    ? {
        role: 'button' as const,
        tabIndex: 0,
        'aria-label': `Preview attachment ${safeName}`,
        onClick: () => onInspect(item),
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onInspect(item)
          }
        },
      }
    : {}

  // Rich rounded thumbnail preview for uploaded images
  if (item.kind === 'image' && imageSrc) {
    return (
      <div
        {...interactiveProps}
        className={cn(
          'group/att relative shrink-0 overflow-hidden rounded-2xl border border-border/80 bg-muted/40 shadow-xs transition-colors motion-reduce:transition-none',
          onInspect
            ? 'cursor-pointer hover:border-gold/70 focus-visible:outline-2 focus-visible:outline-ring'
            : '',
          variant === 'composer'
            ? 'size-20 sm:size-24'
            : 'size-24 sm:size-28',
        )}
      >
        <img
          src={imageSrc}
          alt={safeName}
          title={`${safeName} (${formatFileSize(item.size)})`}
          className="h-full w-full object-cover"
        />
        {onRemove ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onRemove(item.id)
            }}
            aria-label={`Remove attachment ${safeName}`}
            title={`Remove ${safeName}`}
            className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full border border-white/20 bg-graphite/85 text-graphite-foreground shadow-sm transition-colors hover:bg-graphite focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
        <span className="sr-only">
          {safeName} ({formatFileSize(item.size)})
        </span>
      </div>
    )
  }

  // Structured preview card for PDFs, Word documents, spreadsheets, text files (or image fallback without bitmap)
  const subtitle =
    item.previewExcerpt?.trim() || getFallbackSubtitle(badge, item.kind)

  return (
    <div
      {...interactiveProps}
      className={cn(
        'relative flex min-w-0 max-w-full flex-col justify-between gap-1.5 rounded-2xl border border-border/80 bg-card p-2.5 shadow-xs transition-colors motion-reduce:transition-none',
        onInspect
          ? 'cursor-pointer hover:border-gold/70 focus-visible:outline-2 focus-visible:outline-ring'
          : '',
        variant === 'composer'
          ? 'w-[min(13.5rem,calc(100vw-3.5rem))] sm:w-52'
          : 'w-[min(14.5rem,100%)] sm:w-56',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-data text-[0.62rem] font-semibold tracking-wider uppercase',
              getBadgeTone(badge, item.kind),
            )}
          >
            <DocumentBadgeIcon badge={badge} kind={item.kind} />
            <span>{badge}</span>
          </span>
          <span className="truncate font-data text-[0.66rem] text-muted-foreground">
            {formatFileSize(item.size)}
          </span>
        </div>

        {onRemove ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onRemove(item.id)
            }}
            aria-label={`Remove attachment ${safeName}`}
            title={`Remove ${safeName}`}
            className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="min-w-0 space-y-0.5">
        <p
          title={safeName}
          className="truncate text-xs font-medium text-foreground"
        >
          {safeName}
        </p>
        <p className="truncate text-[0.68rem] text-muted-foreground">
          {subtitle}
        </p>
      </div>
    </div>
  )
}
