import { Link } from '@tanstack/react-router'
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2Off,
  Loader2,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { LogoMark } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  buildCleanShareExcerpt,
  buildSocialShareLinks,
  copyPublicShareUrl,
  prepareSharedChatSnapshotSync,
  prepareSharedTurnSnapshotSync,
  revokeSharedChatLink,
  sharePublicLinkViaNativeBrowser,
  syncSharedChatToSupabase,
  type SharedChatRecord,
  type SocialShareLink,
} from '@/lib/shared-chats'
import type { ChatMessage, ConversationSession } from '@/lib/workspace-sessions'
import {
  canUseNativeShare,
  recordShareFootprint,
  type ShareMethod,
} from '@/lib/workspace-share'

const SOCIAL_METHOD_MAP: Record<SocialShareLink['id'], ShareMethod> = {
  linkedin: 'social-linkedin',
  facebook: 'social-facebook',
  x: 'social-x',
  threads: 'social-threads',
  reddit: 'social-reddit',
}

function SocialBadgeIcon({ id }: { id: SocialShareLink['id'] }) {
  switch (id) {
    case 'linkedin':
      return (
        <span
          aria-hidden="true"
          className="font-data text-xs font-semibold tracking-tight text-foreground"
        >
          in
        </span>
      )
    case 'facebook':
      return (
        <span
          aria-hidden="true"
          className="font-sans text-sm font-bold leading-none text-foreground"
        >
          f
        </span>
      )
    case 'x':
      return (
        <span
          aria-hidden="true"
          className="font-sans text-xs font-semibold leading-none text-foreground"
        >
          𝕏
        </span>
      )
    case 'threads':
      return (
        <span
          aria-hidden="true"
          className="font-sans text-xs font-semibold leading-none text-foreground"
        >
          @
        </span>
      )
    case 'reddit':
      return (
        <span
          aria-hidden="true"
          className="font-data text-xs font-semibold leading-none text-foreground"
        >
          r/
        </span>
      )
  }
}

export interface ActiveShareState {
  session?: ConversationSession
  turnSource?: {
    question?: string | null
    questionTimestamp?: number
    assistantMessage: ChatMessage
  }
  record: SharedChatRecord
  url: string
}

export function ShareChatDialog({
  shareState,
  onClose,
  onShareStateChange,
}: {
  shareState: ActiveShareState | null
  onClose: () => void
  onShareStateChange: (next: ActiveShareState | null) => void
}) {
  const [copied, setCopied] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  const record = shareState?.record ?? null
  const url = shareState?.url ?? ''
  const session = shareState?.session ?? null

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const socialLinks = useMemo(
    () =>
      record && !record.revoked && url
        ? buildSocialShareLinks({ title: record.title, url })
        : [],
    [record, url],
  )

  const cleanExcerpt = useMemo(
    () => (record && !record.revoked ? buildCleanShareExcerpt(record, 140) : ''),
    [record],
  )

  const nativeShareAvailable = canUseNativeShare()

  const handleCopyLink = async () => {
    if (!url || !record || record.revoked) return
    const ok = await copyPublicShareUrl(url)
    if (!ok) {
      toast.error('Could not copy automatically. Select and copy the link.')
      return
    }
    setCopied(true)
    toast.success('Public link copied to clipboard')
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000)
  }

  const handleNativeShare = async () => {
    if (!record || record.revoked || !url) return
    const outcome = await sharePublicLinkViaNativeBrowser({
      title: record.title,
      text: cleanExcerpt,
      url,
    })
    if (outcome === 'shared') {
      toast.success('Public link shared')
      onClose()
    } else if (outcome === 'failed') {
      toast.error('System share is unavailable. Use Copy link instead.')
    }
  }

  const handleRevoke = async () => {
    if (!record || !shareState || revoking) return
    setRevoking(true)
    try {
      await revokeSharedChatLink(record.token, session?.id)
      setCopied(false)
      onShareStateChange({
        ...shareState,
        record: {
          ...record,
          revoked: true,
          revokedAt: new Date().toISOString(),
        },
      })
      toast.success('Public link revoked')
    } finally {
      setRevoking(false)
    }
  }

  const handleCreateNewLink = () => {
    if (!shareState) return
    const prepared = session
      ? prepareSharedChatSnapshotSync(session, { forceNew: true })
      : shareState.turnSource
        ? prepareSharedTurnSnapshotSync(shareState.turnSource)
        : null
    if (!prepared) return
    setCopied(false)
    onShareStateChange({
      ...shareState,
      record: prepared.record,
      url: prepared.url,
    })
    void syncSharedChatToSupabase(prepared.record).then((synced) => {
      if (synced.storage === 'supabase') {
        onShareStateChange({
          ...shareState,
          record: synced,
          url: prepared.url,
        })
      }
    })
    toast.success('New public link created')
  }

  return (
    <Dialog
      open={Boolean(shareState)}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false)
          onClose()
        }
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-1.5rem)] gap-3.5 overflow-x-hidden rounded-2xl border border-border bg-card p-4 shadow-lg sm:max-w-md sm:p-5">
        <DialogHeader className="min-w-0 gap-1 pr-7 text-left">
          <div className="flex items-center gap-2">
            <LogoMark className="size-5 shrink-0" />
            <span className="font-data text-[0.7rem] font-medium tracking-[0.18em] text-foreground">
              MINE<span className="text-gold-strong">IQ</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/70 px-2 py-0.5 text-[0.65rem] font-medium text-foreground/80">
              <Globe className="size-2.5 text-gold-strong" aria-hidden="true" />
              Public link
            </span>
          </div>
          <DialogTitle className="pt-0.5 text-base font-medium text-foreground sm:text-lg">
            Shareable public link
          </DialogTitle>
          {record && !record.revoked ? (
            <DialogDescription className="truncate text-xs font-medium text-foreground/80">
              {record.title}
            </DialogDescription>
          ) : (
            <DialogDescription className="text-xs text-muted-foreground">
              Read-only sanitized conversation link.
            </DialogDescription>
          )}
        </DialogHeader>

        {record ? (
          record.revoked ? (
            <div className="min-w-0 space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/45 p-3 text-xs">
                <Link2Off
                  className="mt-0.5 size-4 shrink-0 text-foreground/70"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-medium text-foreground">
                    Public link revoked
                  </p>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">
                    This link is no longer accessible to anyone who had it.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onClose}
                  className="min-h-[38px] text-xs sm:min-h-8"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleCreateNewLink}
                  className="min-h-[38px] bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-8"
                >
                  <RefreshCw className="size-3.5 text-gold" /> Create new link
                </Button>
              </div>
            </div>
          ) : (
            <div className="min-w-0 space-y-3">
              {/* Clean sanitized preview excerpt (zero HTML/Markdown artifacts) */}
              {cleanExcerpt && cleanExcerpt !== record.title ? (
                <p
                  aria-label="Sanitized share excerpt"
                  className="line-clamp-2 rounded-lg border border-border/75 bg-muted/35 px-3 py-2 text-xs leading-relaxed text-foreground/85"
                >
                  {cleanExcerpt}
                </p>
              ) : null}

              {/* Compact inline URL field + Copy link button */}
              <div className="flex min-w-0 items-center gap-1.5 rounded-xl border border-border bg-background p-1 pl-2.5">
                <input
                  type="text"
                  readOnly
                  value={url}
                  aria-label="Shareable public link URL"
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 truncate bg-transparent font-data text-[0.72rem] text-foreground outline-none"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleCopyLink()}
                  className="h-8 shrink-0 rounded-lg bg-graphite px-3 text-xs text-graphite-foreground hover:bg-graphite-2"
                >
                  {copied ? (
                    <>
                      <Check className="size-3.5 text-gold" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5 text-gold" /> Copy link
                    </>
                  )}
                </Button>
              </div>

              {/* Concise responsible-sharing note */}
              <p className="flex items-start gap-2 rounded-lg bg-muted/45 px-2.5 py-2 text-[0.72rem] leading-snug text-foreground/75">
                <ShieldCheck
                  className="mt-0.5 size-3.5 shrink-0 text-gold-strong"
                  aria-hidden="true"
                />
                <span>
                  Public links can be reshared. Share responsibly, revoke
                  anytime. If sharing with third parties, their policies apply.
                </span>
              </p>

              {/* Single-row compact social share icons */}
              <div
                aria-label="Quick share options"
                className="grid grid-cols-5 gap-1.5"
              >
                {socialLinks.map((item) => (
                  <a
                    key={item.id}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Share on ${item.label}`}
                    onClick={() =>
                      recordShareFootprint({
                        method: SOCIAL_METHOD_MAP[item.id],
                        scope: 'full',
                      })
                    }
                    className="flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-background px-1 py-1.5 text-center transition-colors hover:border-foreground/30 hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
                  >
                    <SocialBadgeIcon id={item.id} />
                    <span className="max-w-full truncate text-[0.64rem] font-medium text-foreground/80">
                      {item.label}
                    </span>
                  </a>
                ))}
              </div>

              {/* High-contrast, balanced footer controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="min-h-[38px] border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted sm:min-h-8"
                  >
                    <Link
                      to="/share/$token"
                      params={{ token: record.token }}
                      onClick={onClose}
                    >
                      <ExternalLink
                        className="size-3.5 text-gold-strong"
                        aria-hidden="true"
                      />
                      <span>Open view</span>
                    </Link>
                  </Button>

                  {nativeShareAvailable ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleNativeShare()}
                      className="min-h-[38px] border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted sm:min-h-8"
                    >
                      <Share2
                        className="size-3.5 text-gold-strong"
                        aria-hidden="true"
                      />
                      <span>Device</span>
                    </Button>
                  ) : null}
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={revoking}
                  onClick={() => void handleRevoke()}
                  className="min-h-[38px] border-destructive/35 bg-destructive/8 px-3 text-xs font-medium text-destructive hover:border-destructive/50 hover:bg-destructive/15 hover:text-destructive sm:min-h-8"
                >
                  {revoking ? (
                    <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <Link2Off className="size-3.5" aria-hidden="true" />
                  )}
                  <span>{revoking ? 'Revoking…' : 'Revoke link'}</span>
                </Button>
              </div>
            </div>
          )
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
