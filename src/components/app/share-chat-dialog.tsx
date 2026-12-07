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
  buildSocialShareLinks,
  copyPublicShareUrl,
  prepareSharedChatSnapshotSync,
  revokeSharedChatLink,
  sharePublicLinkViaNativeBrowser,
  syncSharedChatToSupabase,
  type SharedChatRecord,
  type SocialShareLink,
} from '@/lib/shared-chats'
import type { ConversationSession } from '@/lib/workspace-sessions'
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
          className="font-data text-[0.7rem] font-semibold tracking-tight"
        >
          in
        </span>
      )
    case 'facebook':
      return (
        <span
          aria-hidden="true"
          className="font-sans text-xs font-bold leading-none"
        >
          f
        </span>
      )
    case 'x':
      return (
        <span
          aria-hidden="true"
          className="font-sans text-xs font-semibold leading-none"
        >
          𝕏
        </span>
      )
    case 'threads':
      return (
        <span
          aria-hidden="true"
          className="font-sans text-xs font-semibold leading-none"
        >
          @
        </span>
      )
    case 'reddit':
      return (
        <span
          aria-hidden="true"
          className="font-data text-[0.7rem] font-semibold leading-none"
        >
          r/
        </span>
      )
  }
}

export interface ActiveShareState {
  session: ConversationSession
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
    if (!record || !session || revoking) return
    setRevoking(true)
    try {
      await revokeSharedChatLink(record.token, session.id)
      setCopied(false)
      onShareStateChange({
        session,
        url,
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
    if (!session) return
    const prepared = prepareSharedChatSnapshotSync(session, { forceNew: true })
    setCopied(false)
    onShareStateChange({
      session,
      record: prepared.record,
      url: prepared.url,
    })
    void syncSharedChatToSupabase(prepared.record).then((synced) => {
      if (synced.storage === 'supabase') {
        onShareStateChange({
          session,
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
      <DialogContent className="max-h-[88dvh] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border-border/80 bg-card p-5 sm:max-w-lg sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="text-lg font-medium text-foreground">
            Shareable public link
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
            Read-only snapshot containing only sanitized chat messages and
            timestamps.
          </DialogDescription>
        </DialogHeader>

        {record ? (
          record.revoked ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border/75 bg-muted/40 p-4 text-sm">
                <div className="flex items-start gap-3">
                  <Link2Off
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-medium text-foreground">
                      Public link revoked
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      Anyone opening the previous URL will no longer be able to
                      view this conversation.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onClose}
                  className="min-h-[40px] text-xs sm:min-h-9"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleCreateNewLink}
                  className="min-h-[40px] bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-9"
                >
                  <RefreshCw className="size-3.5 text-gold" /> Create new link
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Mobile and desktop crisp share preview card */}
              <div
                aria-label="Public link preview"
                className="rounded-xl border border-border/75 bg-muted/35 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <LogoMark className="size-6 shrink-0" />
                    <span className="font-data text-xs font-medium tracking-[0.18em] text-foreground">
                      MINE<span className="text-gold-strong">IQ</span>
                    </span>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/75 bg-card px-2 py-0.5 text-[0.68rem] font-medium text-muted-foreground">
                    <Globe
                      className="size-3 text-gold-strong"
                      aria-hidden="true"
                    />
                    Public link
                  </span>
                </div>
                <p className="mt-2.5 truncate text-sm font-medium text-foreground">
                  {record.title}
                </p>
                <p className="mt-1 truncate font-data text-[0.72rem] text-muted-foreground">
                  {url}
                </p>
              </div>

              {/* URL copy bar */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  readOnly
                  value={url}
                  aria-label="Shareable public link URL"
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-border/80 bg-background px-3 font-data text-xs text-foreground outline-none focus-visible:border-ring sm:min-h-9"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleCopyLink()}
                  className="min-h-[42px] shrink-0 bg-graphite px-4 text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-9"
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

              {/* Responsible-sharing notice */}
              <p className="flex items-start gap-2 rounded-lg bg-muted/35 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck
                  className="mt-0.5 size-3.5 shrink-0 text-gold-strong"
                  aria-hidden="true"
                />
                <span>
                  Public links can be reshared. Share responsibly, revoke
                  anytime. If sharing with third parties, their policies apply.
                </span>
              </p>

              {/* Quick share options */}
              <div className="space-y-2">
                <p className="eyebrow text-muted-foreground">Share to</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {nativeShareAvailable ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleNativeShare()}
                      className="min-h-[40px] gap-1.5 px-3 text-xs sm:min-h-8"
                    >
                      <Share2 className="size-3.5 text-gold-strong" />
                      <span>Share via device</span>
                    </Button>
                  ) : null}

                  {socialLinks.map((item) => (
                    <Button
                      key={item.id}
                      asChild
                      size="sm"
                      variant="outline"
                      className="min-h-[40px] gap-1.5 px-3 text-xs sm:min-h-8"
                    >
                      <a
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
                      >
                        <SocialBadgeIcon id={item.id} />
                        <span>{item.label}</span>
                      </a>
                    </Button>
                  ))}
                </div>
              </div>

              {/* Footer controls: open preview and revoke link */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                <Link
                  to="/share/$token"
                  params={{ token: record.token }}
                  onClick={onClose}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:min-h-0"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  <span>Open public view</span>
                </Link>

                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={revoking}
                  onClick={() => void handleRevoke()}
                  className="min-h-[40px] text-xs text-destructive hover:bg-destructive/10 hover:text-destructive sm:min-h-8"
                >
                  {revoking ? (
                    <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <Link2Off className="size-3.5" />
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
