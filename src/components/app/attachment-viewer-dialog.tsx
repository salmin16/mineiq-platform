import {
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  MessageSquarePlus,
  Trash2,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  formatFileSize,
  getAttachmentBadge,
  isSafeImagePreviewSrc,
  sanitizeAttachmentName,
} from '@/lib/workspace-attachments'
import type { AttachmentKind } from '@/lib/workspace-sessions'

export interface InspectableAttachment {
  id: string
  name: string
  size: number
  mimeType?: string
  kind: AttachmentKind
  uploadedAt?: number
  previewUrl?: string
  thumbnailDataUrl?: string
  previewExcerpt?: string
  extractedText?: string
  sessionTitle?: string
}

function createBlobUrlFromSafeDataUrl(dataUrl: string): string | null {
  if (
    !isSafeImagePreviewSrc(dataUrl) ||
    !dataUrl.startsWith('data:') ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return null
  }
  try {
    const commaIdx = dataUrl.indexOf(',')
    if (commaIdx === -1) return null
    const mimeType =
      dataUrl.slice(5, commaIdx).split(';')[0] || 'image/jpeg'
    const base64 = dataUrl.slice(commaIdx + 1)
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return URL.createObjectURL(new Blob([bytes], { type: mimeType }))
  } catch {
    return null
  }
}

function ViewerTypeIcon({
  badge,
  kind,
}: {
  badge: string
  kind: AttachmentKind
}) {
  if (kind === 'image') {
    return <FileImage className="size-3.5 text-gold-strong" aria-hidden="true" />
  }
  if (
    kind === 'spreadsheet' ||
    badge === 'CSV' ||
    badge === 'XLSX' ||
    badge === 'XLS'
  ) {
    return (
      <FileSpreadsheet
        className="size-3.5 text-gold-strong"
        aria-hidden="true"
      />
    )
  }
  if (badge === 'MD') {
    return <FileCode2 className="size-3.5 text-gold-strong" aria-hidden="true" />
  }
  return <FileText className="size-3.5 text-gold-strong" aria-hidden="true" />
}

export function AttachmentViewerDialog({
  attachment,
  onClose,
  onUseInChat,
  onRemove,
}: {
  attachment: InspectableAttachment | null
  onClose: () => void
  onUseInChat?: (item: InspectableAttachment) => void
  onRemove?: (id: string) => void
}) {
  const [blobPreview, setBlobPreview] = useState<{
    source: string
    url: string
  } | null>(null)

  const dataUrlSource =
    attachment &&
    attachment.kind === 'image' &&
    !attachment.previewUrl &&
    isSafeImagePreviewSrc(attachment.thumbnailDataUrl) &&
    attachment.thumbnailDataUrl.startsWith('data:')
      ? attachment.thumbnailDataUrl
      : null

  useEffect(() => {
    if (!dataUrlSource) return
    let active = true
    const createdUrl = createBlobUrlFromSafeDataUrl(dataUrlSource)
    if (!createdUrl) return
    void Promise.resolve().then(() => {
      if (active) setBlobPreview({ source: dataUrlSource, url: createdUrl })
    })
    return () => {
      active = false
      if (
        typeof URL !== 'undefined' &&
        typeof URL.revokeObjectURL === 'function'
      ) {
        try {
          URL.revokeObjectURL(createdUrl)
        } catch {
          // Ignore revoke errors
        }
      }
    }
  }, [dataUrlSource])

  const safeName = attachment ? sanitizeAttachmentName(attachment.name) : ''
  const badge = attachment ? getAttachmentBadge(safeName, attachment.kind) : ''

  const resolvedImageSrc = attachment
    ? isSafeImagePreviewSrc(attachment.previewUrl)
      ? attachment.previewUrl
      : blobPreview && blobPreview.source === dataUrlSource
        ? blobPreview.url
        : isSafeImagePreviewSrc(attachment.thumbnailDataUrl)
          ? attachment.thumbnailDataUrl
          : undefined
    : undefined

  const formattedDate =
    attachment?.uploadedAt && Number.isFinite(attachment.uploadedAt)
      ? new Date(attachment.uploadedAt).toLocaleString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null

  return (
    <Dialog
      open={Boolean(attachment)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-1.5rem)] flex-col gap-3 overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-lg sm:max-w-2xl sm:p-5">
        {attachment ? (
          <>
            <DialogHeader className="min-w-0 shrink-0 gap-1.5 pr-8 text-left">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/70 px-2 py-0.5 font-data text-[0.66rem] font-semibold tracking-wider text-foreground uppercase">
                  <ViewerTypeIcon badge={badge} kind={attachment.kind} />
                  <span>{badge}</span>
                </span>
                <span className="font-data text-xs text-muted-foreground">
                  {formatFileSize(attachment.size)}
                </span>
                {formattedDate ? (
                  <span className="text-xs text-muted-foreground">
                    · {formattedDate}
                  </span>
                ) : null}
              </div>
              <DialogTitle className="truncate text-base font-medium text-foreground sm:text-lg">
                {safeName}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {attachment.sessionTitle
                  ? `Uploaded in “${attachment.sessionTitle}”`
                  : attachment.mimeType || 'Sanitized attachment preview'}
              </DialogDescription>
            </DialogHeader>

            {/* Preview Body */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {attachment.kind === 'image' && resolvedImageSrc ? (
                <div className="flex items-center justify-center rounded-xl border border-border/75 bg-muted/30 p-2 sm:p-3">
                  <img
                    src={resolvedImageSrc}
                    alt={safeName}
                    className="max-h-[58dvh] w-auto max-w-full rounded-lg object-contain"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <dl className="grid grid-cols-2 gap-2 rounded-xl border border-border/75 bg-muted/35 p-3 text-xs sm:grid-cols-3">
                    <div>
                      <dt className="text-[0.68rem] text-muted-foreground">
                        Format
                      </dt>
                      <dd className="mt-0.5 font-data font-medium text-foreground">
                        {badge}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[0.68rem] text-muted-foreground">
                        Size
                      </dt>
                      <dd className="mt-0.5 font-data font-medium text-foreground">
                        {formatFileSize(attachment.size)}
                      </dd>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <dt className="text-[0.68rem] text-muted-foreground">
                        MIME type
                      </dt>
                      <dd className="mt-0.5 truncate font-data text-[0.7rem] text-foreground">
                        {attachment.mimeType || 'Unknown'}
                      </dd>
                    </div>
                  </dl>

                  {attachment.extractedText ? (
                    <div className="space-y-1.5">
                      <p className="eyebrow text-muted-foreground">
                        Extracted text preview
                      </p>
                      <pre className="max-h-[42dvh] overflow-auto rounded-xl border border-border/75 bg-background p-3.5 font-data text-xs leading-relaxed whitespace-pre-wrap break-words text-foreground/90">
                        {attachment.extractedText}
                      </pre>
                    </div>
                  ) : attachment.previewExcerpt ? (
                    <div className="rounded-xl border border-border/75 bg-background p-3.5 text-xs leading-relaxed text-foreground/85">
                      <p className="eyebrow mb-1 text-muted-foreground">
                        Summary
                      </p>
                      <p>{attachment.previewExcerpt}</p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border/75 bg-muted/30 p-4 text-xs leading-relaxed text-muted-foreground">
                      {attachment.kind === 'pdf'
                        ? 'PDF document is attached for direct analysis by the MINEIQ Intelligence Engine.'
                        : 'No text preview is stored locally for this file.'}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {onUseInChat ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => onUseInChat(attachment)}
                    className="min-h-[38px] bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-8"
                  >
                    <MessageSquarePlus className="size-3.5 text-gold" />
                    Use in chat
                  </Button>
                ) : null}

                {onRemove ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onRemove(attachment.id)
                      onClose()
                    }}
                    className="min-h-[38px] border-destructive/35 bg-destructive/8 text-xs text-destructive hover:bg-destructive/15 hover:text-destructive sm:min-h-8"
                  >
                    <Trash2 className="size-3.5" />
                    Remove
                  </Button>
                ) : null}
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onClose}
                className="ml-auto min-h-[38px] text-xs sm:min-h-8"
              >
                Close
              </Button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
