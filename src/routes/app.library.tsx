import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquarePlus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import {
  AttachmentViewerDialog,
  type InspectableAttachment,
} from '@/components/app/attachment-viewer-dialog'
import { Button } from '@/components/ui/button'
import {
  ACCEPTED_FILE_INPUT,
  formatFileSize,
  getAttachmentBadge,
  isSafeImagePreviewSrc,
  parseAttachmentFile,
  revokeAttachmentPreviewUrl,
  sanitizeAttachmentName,
} from '@/lib/workspace-attachments'
import {
  addLibraryAssets,
  queueLibraryAssetForChat,
  removeLibraryAsset,
  useWorkspaceLibrary,
  type LibraryAsset,
} from '@/lib/workspace-library'
import { formatSessionTime, type AttachmentKind } from '@/lib/workspace-sessions'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app/library')({
  head: () => ({ meta: [{ title: 'Library | MINEIQ' }] }),
  component: LibraryPage,
})

type LibraryFilter = 'all' | 'images' | 'documents'

function LibraryTypeIcon({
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
      <FileSpreadsheet className="size-3.5 text-success" aria-hidden="true" />
    )
  }
  if (badge === 'MD') {
    return <FileCode2 className="size-3.5 text-foreground/75" aria-hidden="true" />
  }
  return <FileText className="size-3.5 text-gold-strong" aria-hidden="true" />
}

export function LibraryPage() {
  const navigate = useNavigate()
  const assets = useWorkspaceLibrary()
  const [filter, setFilter] = useState<LibraryFilter>('all')
  const [query, setQuery] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const [inspecting, setInspecting] = useState<InspectableAttachment | null>(
    null,
  )
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const counts = useMemo(() => {
    const images = assets.filter((a) => a.kind === 'image').length
    const documents = assets.length - images
    return { all: assets.length, images, documents }
  }, [assets])

  const filteredAssets = useMemo(() => {
    const q = query.trim().toLocaleLowerCase()
    return assets.filter((asset) => {
      if (filter === 'images' && asset.kind !== 'image') return false
      if (filter === 'documents' && asset.kind === 'image') return false
      if (!q) return true
      return asset.name.toLocaleLowerCase().includes(q)
    })
  }, [assets, filter, query])

  const handleUploadFiles = async (fileList: FileList) => {
    const files = Array.from(fileList)
    if (files.length === 0) return

    setIsUploading(true)
    const parsed = []
    const errors: string[] = []

    for (const file of files) {
      try {
        const item = await parseAttachmentFile(file)
        parsed.push(item)
      } catch (err) {
        errors.push(
          err instanceof Error ? err.message : `Could not read “${file.name}”.`,
        )
      }
    }

    if (parsed.length > 0) {
      addLibraryAssets(parsed)
      for (const item of parsed) {
        revokeAttachmentPreviewUrl(item)
      }
      toast.success(
        `Added ${parsed.length} file${parsed.length === 1 ? '' : 's'} to Library`,
      )
    }
    for (const msg of errors) {
      toast.error(msg)
    }
    setIsUploading(false)
  }

  const handleUseInChat = (asset: Pick<LibraryAsset, 'id' | 'name'>) => {
    queueLibraryAssetForChat(asset.id)
    setInspecting(null)
    toast.success(`Loaded “${sanitizeAttachmentName(asset.name)}” in workspace`)
    void navigate({
      to: '/app/workspace',
      search: { q: undefined, env: undefined },
    })
  }

  const handleRemove = (asset: Pick<LibraryAsset, 'id' | 'name'>) => {
    removeLibraryAsset(asset.id)
    toast.success(`Removed “${sanitizeAttachmentName(asset.name)}” from Library`)
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-8">
      {/* Header */}
      <header className="flex flex-col gap-3 border-b border-border/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
            Library
          </h1>
          <p className="text-sm text-muted-foreground">
            Uploaded images, PDFs, spreadsheets and documents saved for quick
            preview and reuse in chat.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_FILE_INPUT}
            aria-label="Upload files to Library"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleUploadFiles(e.target.files)
              }
              e.target.value = ''
            }}
          />
          <Button
            type="button"
            size="sm"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[40px] bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-9"
          >
            {isUploading ? (
              <Loader2 className="size-3.5 animate-spin text-gold motion-reduce:animate-none" />
            ) : (
              <Upload className="size-3.5 text-gold" />
            )}
            <span>{isUploading ? 'Uploading…' : 'Upload files'}</span>
          </Button>
        </div>
      </header>

      {/* Filter tabs and search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter library assets"
          className="inline-flex w-full rounded-xl border border-border/80 bg-muted/50 p-1 sm:w-auto"
        >
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'images', label: `Images (${counts.images})` },
              {
                id: 'documents',
                label: `Documents and sheets (${counts.documents})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={cn(
                'min-h-[38px] flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors sm:min-h-0 sm:flex-initial sm:px-3',
                filter === tab.id
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files by name…"
            aria-label="Search library files"
            className="min-h-[40px] w-full rounded-xl border border-border/80 bg-card py-1.5 pr-8 pl-8 text-base text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring sm:min-h-9 sm:text-xs"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear file search"
              className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Asset grid or empty state */}
      {assets.length === 0 ? (
        <section className="rounded-2xl border border-border/75 bg-card p-8 text-center sm:p-12">
          <div className="mx-auto flex size-11 items-center justify-center rounded-full border border-border/80 bg-muted/60 text-muted-foreground">
            <FolderOpen className="size-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-medium text-foreground">
            Your Library is empty
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
            Images, PDFs, spreadsheets and documents you upload in chat or here
            appear automatically for instant preview and reuse.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2"
            >
              <Upload className="size-3.5 text-gold" /> Upload files
            </Button>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="min-h-[40px] text-xs"
            >
              <Link to="/app/workspace">Open workspace</Link>
            </Button>
          </div>
        </section>
      ) : filteredAssets.length === 0 ? (
        <section className="rounded-2xl border border-border/75 bg-card p-8 text-center">
          <p className="text-sm font-medium text-foreground">
            No matching files found
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try a different file name or switch the filter tab.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFilter('all')
              setQuery('')
            }}
            className="mt-4 min-h-[38px] text-xs"
          >
            Reset filters
          </Button>
        </section>
      ) : (
        <ul
          aria-label="Library files"
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {filteredAssets.map((asset) => {
            const safeName = sanitizeAttachmentName(asset.name)
            const badge = getAttachmentBadge(safeName, asset.kind)
            const imageSrc = isSafeImagePreviewSrc(asset.thumbnailDataUrl)
              ? asset.thumbnailDataUrl
              : undefined

            return (
              <li
                key={asset.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs transition-colors hover:border-border"
              >
                {/* Click-to-preview top visual area */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`Preview ${safeName}`}
                  onClick={() => setInspecting(asset)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setInspecting(asset)
                    }
                  }}
                  className="group cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {asset.kind === 'image' && imageSrc ? (
                    <div className="relative h-36 w-full overflow-hidden border-b border-border/60 bg-muted/35">
                      <img
                        src={imageSrc}
                        alt={safeName}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none"
                      />
                      <span className="absolute top-2 left-2 rounded-md border border-white/15 bg-graphite/80 px-1.5 py-0.5 font-data text-[0.62rem] font-semibold tracking-wider text-graphite-foreground uppercase">
                        {badge}
                      </span>
                    </div>
                  ) : (
                    <div className="flex h-36 flex-col justify-between border-b border-border/60 bg-muted/25 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 font-data text-[0.65rem] font-semibold tracking-wider text-foreground uppercase">
                          <LibraryTypeIcon badge={badge} kind={asset.kind} />
                          <span>{badge}</span>
                        </span>
                        <span className="font-data text-[0.68rem] text-muted-foreground">
                          {formatFileSize(asset.size)}
                        </span>
                      </div>
                      <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                        {asset.previewExcerpt ||
                          asset.extractedText?.slice(0, 140) ||
                          'Click to inspect file details and extracted preview.'}
                      </p>
                    </div>
                  )}

                  <div className="px-3.5 pt-3 pb-2">
                    <p
                      title={safeName}
                      className="truncate text-sm font-medium text-foreground"
                    >
                      {safeName}
                    </p>
                    <p className="mt-0.5 truncate text-[0.72rem] text-muted-foreground">
                      {formatFileSize(asset.size)} ·{' '}
                      {formatSessionTime(asset.uploadedAt)}
                    </p>
                  </div>
                </div>

                {/* Card actions: Use in chat and Remove */}
                <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleUseInChat(asset)}
                    className="min-h-[36px] flex-1 border-border bg-background text-xs font-medium text-foreground hover:bg-muted sm:min-h-8"
                  >
                    <MessageSquarePlus className="size-3.5 text-gold-strong" />
                    Use in chat
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleRemove(asset)}
                    aria-label={`Remove ${safeName} from Library`}
                    className="min-h-[36px] px-2.5 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:min-h-8"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {/* Clean click-to-preview modal */}
      <AttachmentViewerDialog
        attachment={inspecting}
        onClose={() => setInspecting(null)}
        onUseInChat={(item) => handleUseInChat(item)}
        onRemove={(id) => {
          const target = assets.find((a) => a.id === id)
          if (target) handleRemove(target)
        }}
      />
    </div>
  )
}
