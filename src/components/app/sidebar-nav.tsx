import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  LogOut,
  Mail,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Share2,
  ShieldCheck,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Logo } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ENVIRONMENTS,
  type EnvironmentId,
  type MineEnvironment,
} from '@/config/environments'
import { getUserDisplayProfile, signOut, useAuth } from '@/lib/auth'
import {
  deleteWorkspaceSession,
  renameWorkspaceSession,
  resetNewChatGreetingCounter,
  setActiveWorkspaceSessionId,
  startNewWorkspaceChat,
  togglePinWorkspaceSession,
  useWorkspaceSessions,
  type ConversationSession,
} from '@/lib/workspace-sessions'
import {
  buildMailtoShareHref,
  buildSanitizedSharePayload,
  canUseNativeShare,
  copySanitizedShareText,
  downloadSanitizedShareText,
  isMobileSharePreferred,
  recordShareFootprint,
  shareViaNativeBrowser,
  type ShareScope,
} from '@/lib/workspace-share'
import { cn } from '@/lib/utils'

const SIDEBAR_ENV_ORDER: readonly EnvironmentId[] = [
  'academy',
  'engineering',
  'consultancy',
  'data',
  'research',
  'industry',
]

const ORDERED_ENVIRONMENTS: MineEnvironment[] = SIDEBAR_ENV_ORDER.map((id) =>
  ENVIRONMENTS.find((env) => env.id === id),
).filter((env): env is MineEnvironment => Boolean(env))

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const { sessions, activeSessionId } = useWorkspaceSessions()
  const { user } = useAuth()

  // Collapsed by default so the sidebar stays calm and balanced
  const [environmentsOpen, setEnvironmentsOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const renameInputRef = useRef<HTMLInputElement | null>(null)

  // Desktop/fallback Share dialog state
  const [shareSessionId, setShareSessionId] = useState<string | null>(null)
  const [shareScope, setShareScope] = useState<ShareScope>('full')
  const [shareCopied, setShareCopied] = useState(false)
  const shareCopyTimerRef = useRef<number | null>(null)

  const shareSession = useMemo(
    () => sessions.find((s) => s.id === shareSessionId) ?? null,
    [sessions, shareSessionId],
  )

  const sharePayload = useMemo(
    () =>
      shareSession ? buildSanitizedSharePayload(shareSession, shareScope) : null,
    [shareSession, shareScope],
  )

  useEffect(() => {
    if (!renamingId) return
    const frameId = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [renamingId])

  useEffect(() => {
    return () => {
      if (shareCopyTimerRef.current !== null) {
        window.clearTimeout(shareCopyTimerRef.current)
      }
    }
  }, [])

  const handleNewChat = () => {
    startNewWorkspaceChat()
    onNavigate?.()
    void navigate({ to: '/app/workspace', search: { q: undefined } })
  }

  const handleOpenRecent = (sessionId: string) => {
    if (renamingId === sessionId) return
    setActiveWorkspaceSessionId(sessionId)
    onNavigate?.()
    void navigate({ to: '/app/workspace', search: { q: undefined } })
  }

  const handleTogglePin = (session: ConversationSession) => {
    const pinned = togglePinWorkspaceSession(session.id)
    toast.success(
      pinned
        ? `Pinned “${session.title}” to the top`
        : `Unpinned “${session.title}”`,
    )
  }

  const handleBeginRename = (session: ConversationSession) => {
    setRenamingId(session.id)
    setRenameDraft(session.title)
  }

  const handleSaveRename = (sessionId: string) => {
    const cleaned = renameDraft.replace(/\s+/g, ' ').trim()
    if (!cleaned) {
      setRenamingId(null)
      return
    }
    const updated = renameWorkspaceSession(sessionId, cleaned)
    setRenamingId(null)
    if (updated) {
      toast.success(`Renamed chat to “${updated.title}”`)
    }
  }

  const handleCancelRename = () => {
    setRenamingId(null)
    setRenameDraft('')
  }

  const handleDeleteRecent = (sessionId: string, title: string) => {
    if (renamingId === sessionId) {
      setRenamingId(null)
    }
    if (shareSessionId === sessionId) {
      setShareSessionId(null)
    }
    deleteWorkspaceSession(sessionId)
    toast.success(`Removed “${title}” from Recents`)
  }

  const handleShareRecent = async (session: ConversationSession) => {
    const payload = buildSanitizedSharePayload(session, 'full')
    if (isMobileSharePreferred()) {
      const outcome = await shareViaNativeBrowser(payload)
      if (outcome === 'shared') {
        toast.success('Conversation shared')
        return
      }
      if (outcome === 'cancelled') {
        return
      }
    }
    setShareScope('full')
    setShareCopied(false)
    setShareSessionId(session.id)
  }

  const handleCopyShare = async () => {
    if (!sharePayload) return
    const ok = await copySanitizedShareText(sharePayload)
    if (!ok) {
      toast.error('Could not copy automatically. Select and copy the preview.')
      return
    }
    setShareCopied(true)
    toast.success('Sanitized conversation copied to clipboard')
    if (shareCopyTimerRef.current !== null) {
      window.clearTimeout(shareCopyTimerRef.current)
    }
    shareCopyTimerRef.current = window.setTimeout(
      () => setShareCopied(false),
      2000,
    )
  }

  const handleNativeShareFromModal = async () => {
    if (!sharePayload) return
    const outcome = await shareViaNativeBrowser(sharePayload)
    if (outcome === 'shared') {
      toast.success('Conversation shared')
      setShareSessionId(null)
    } else if (outcome === 'failed') {
      toast.error('System share is unavailable in this browser. Use Copy text.')
    }
  }

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
      resetNewChatGreetingCounter()
      toast.success('Signed out')
      onNavigate?.()
      void navigate({ to: '/', replace: true })
    } finally {
      setSigningOut(false)
    }
  }

  const envLinkBase =
    'group flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 text-[0.84rem] text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground motion-reduce:transition-none lg:min-h-0'
  const envLinkActive =
    'bg-sidebar-accent text-sidebar-accent-foreground [&_svg]:text-gold'

  const isOnWorkspace = pathname.startsWith('/app/workspace')
  const profile = user ? getUserDisplayProfile(user) : null
  const nativeShareAvailable = canUseNativeShare()

  return (
    <div className="flex h-full max-h-[100dvh] flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand header (pr-14 clears the mobile drawer close button cleanly) */}
      <div className="flex shrink-0 items-center justify-between px-4 pt-5 pr-14 pb-4 lg:pr-4">
        <Link
          to="/app/workspace"
          onClick={onNavigate}
          aria-label="MINEIQ Intelligence Workspace"
          className="focus-visible:outline-2 focus-visible:outline-sidebar-ring"
        >
          <Logo />
        </Link>
      </div>

      {/* Section 1: Sober, crisp New chat action */}
      <div className="shrink-0 px-3 pb-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg border border-sidebar-border/60 bg-sidebar-accent/60 px-3 py-2.5 text-sm font-medium text-sidebar-accent-foreground transition-colors hover:border-sidebar-border hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring motion-reduce:transition-none"
        >
          <SquarePen className="size-4 shrink-0 text-gold" aria-hidden="true" />
          <span>New chat</span>
        </button>
      </div>

      {/* Section 2: Collapsible Environments Accordion */}
      <nav aria-label="Platform navigation" className="shrink-0 px-3 pb-2">
        <button
          type="button"
          aria-expanded={environmentsOpen}
          aria-controls="sidebar-environments-list"
          onClick={() => setEnvironmentsOpen((open) => !open)}
          className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium tracking-wider text-sidebar-foreground/70 uppercase transition-colors hover:bg-sidebar-accent/55 hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring motion-reduce:transition-none lg:min-h-[38px]"
        >
          <span className="font-data text-[0.68rem] tracking-[0.15em]">
            Environments
          </span>
          <ChevronDown
            className={cn(
              'size-3.5 text-sidebar-foreground/60 transition-transform duration-200 motion-reduce:transition-none',
              environmentsOpen ? 'rotate-0' : '-rotate-90',
            )}
            aria-hidden="true"
          />
        </button>

        <div
          id="sidebar-environments-list"
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
            environmentsOpen
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="overflow-hidden">
            <ul className="mt-1 space-y-0.5 pb-2">
              {ORDERED_ENVIRONMENTS.map((env) => (
                <li key={env.id}>
                  <Link
                    to={env.to}
                    onClick={onNavigate}
                    tabIndex={environmentsOpen ? 0 : -1}
                    className={envLinkBase}
                    activeProps={{ className: envLinkActive }}
                  >
                    <env.icon
                      className="size-4 shrink-0 text-sidebar-foreground/55 transition-colors group-hover:text-gold"
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {env.shortName.replace(/\s*&\s*/g, ' and ')}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </nav>

      {/* Section 3: Scrollable Recents with Share, Pin, Rename and Delete */}
      <div className="flex min-h-0 flex-1 flex-col border-t border-sidebar-border/45 px-3 pt-3">
        <div className="flex shrink-0 items-center justify-between px-3 pb-2">
          <p className="eyebrow text-sidebar-foreground/50">Recents</p>
          {sessions.length > 0 ? (
            <span className="font-data text-[0.65rem] text-sidebar-foreground/45 tabular">
              {sessions.length}
            </span>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">
          {sessions.length === 0 ? (
            <div className="px-3 py-4 text-xs leading-relaxed text-sidebar-foreground/50">
              <p className="flex items-center gap-2 text-sidebar-foreground/60">
                <MessageSquare
                  className="size-3.5 shrink-0 text-sidebar-foreground/40"
                  aria-hidden="true"
                />
                <span>No recent chats yet</span>
              </p>
              <p className="mt-1.5 text-[0.72rem] text-sidebar-foreground/45">
                Conversations you start in the workspace are saved here
                automatically.
              </p>
            </div>
          ) : (
            <ul className="space-y-0.5" aria-label="Recent conversations">
              {sessions.map((session) => {
                const isActive =
                  isOnWorkspace && session.id === activeSessionId
                const isRenaming = renamingId === session.id

                if (isRenaming) {
                  return (
                    <li key={session.id}>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          handleSaveRename(session.id)
                        }}
                        className="flex items-center gap-1 rounded-lg border border-sidebar-border bg-sidebar-accent/80 px-2 py-1"
                      >
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault()
                              handleCancelRename()
                            }
                          }}
                          maxLength={120}
                          aria-label="Rename conversation"
                          className="min-h-[36px] min-w-0 flex-1 bg-transparent px-1 text-base text-sidebar-accent-foreground outline-none lg:min-h-[28px] lg:text-xs"
                        />
                        <button
                          type="submit"
                          aria-label="Save chat name"
                          className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-gold hover:bg-sidebar-border/60 lg:min-h-[26px] lg:min-w-[26px]"
                        >
                          <Check className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelRename}
                          aria-label="Cancel rename"
                          className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-sidebar-foreground/65 hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground lg:min-h-[26px] lg:min-w-[26px]"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      </form>
                    </li>
                  )
                }

                return (
                  <li key={session.id} className="group relative">
                    <div
                      className={cn(
                        'flex items-center gap-1 rounded-lg transition-colors motion-reduce:transition-none',
                        isActive
                          ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                          : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenRecent(session.id)}
                        title={
                          session.pinned
                            ? `${session.title} (Pinned)`
                            : session.title
                        }
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-lg py-2 pr-1 pl-3 text-left text-[0.82rem] focus-visible:outline-2 focus-visible:outline-sidebar-ring lg:min-h-[36px]"
                      >
                        {session.pinned ? (
                          <Pin
                            className="size-3 shrink-0 text-gold"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="truncate">{session.title}</span>
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Chat actions for ${session.title}`}
                            className={cn(
                              'mr-0.5 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-sidebar-foreground/55 transition-opacity hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sidebar-ring data-[state=open]:opacity-100 motion-reduce:transition-none lg:mr-1 lg:min-h-[30px] lg:min-w-[30px]',
                              'opacity-80 sm:opacity-0 sm:group-hover:opacity-100',
                            )}
                          >
                            <MoreHorizontal
                              className="size-4"
                              aria-hidden="true"
                            />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          sideOffset={4}
                          collisionPadding={12}
                          onCloseAutoFocus={(e) => {
                            if (renamingId) e.preventDefault()
                          }}
                          className="w-44"
                        >
                          <DropdownMenuItem
                            onSelect={() => void handleShareRecent(session)}
                            className="min-h-[40px] cursor-pointer text-xs sm:min-h-0"
                          >
                            <Share2 className="size-3.5 text-gold-strong" />
                            Share
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => handleTogglePin(session)}
                            className="min-h-[40px] cursor-pointer text-xs sm:min-h-0"
                          >
                            {session.pinned ? (
                              <>
                                <PinOff className="size-3.5 text-gold-strong" />
                                Unpin
                              </>
                            ) : (
                              <>
                                <Pin className="size-3.5 text-gold-strong" />
                                Pin
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => handleBeginRename(session)}
                            className="min-h-[40px] cursor-pointer text-xs sm:min-h-0"
                          >
                            <Pencil className="size-3.5 text-gold-strong" />
                            Rename
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() =>
                              handleDeleteRecent(session.id, session.title)
                            }
                            className="min-h-[40px] cursor-pointer text-xs text-destructive focus:text-destructive sm:min-h-0"
                          >
                            <Trash2 className="size-3.5" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom-left anchored User Profile card with mobile safe-area inset */}
      {profile ? (
        <div
          aria-label="User profile"
          className="shrink-0 border-t border-sidebar-border/55 px-3 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        >
          <div className="rounded-xl bg-sidebar-accent/45 p-2.5">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full border border-sidebar-border bg-graphite font-data text-xs font-medium text-gold"
              >
                {profile.initials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.84rem] font-medium text-sidebar-accent-foreground">
                  {profile.name}
                </p>
                <p className="truncate text-[0.7rem] text-sidebar-foreground/60">
                  {profile.email}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-sidebar/75 px-2 py-0.5 font-data text-[0.62rem] text-sidebar-foreground/75">
                {profile.tier}
              </span>
            </div>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="mt-2.5 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-sidebar-border/60 bg-sidebar/60 px-2.5 py-2 text-xs font-medium text-sidebar-foreground/85 transition-colors hover:border-sidebar-border hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring disabled:opacity-60 motion-reduce:transition-none lg:min-h-[34px] lg:py-1.5"
            >
              <LogOut className="size-3.5 text-gold" aria-hidden="true" />
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* PC/desktop and fallback sanitized Share dialog */}
      <Dialog
        open={Boolean(shareSession)}
        onOpenChange={(open) => {
          if (!open) setShareSessionId(null)
        }}
      >
        <DialogContent className="max-h-[85dvh] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border-border/80 bg-card p-5 sm:max-w-lg sm:p-6">
          <DialogHeader className="text-left">
            <DialogTitle className="text-lg font-medium text-foreground">
              Share conversation
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
              Sanitized output with internal prompts, tokens and private
              metadata automatically stripped.
            </DialogDescription>
          </DialogHeader>

          {sharePayload ? (
            <div className="space-y-4">
              {/* Scope selector */}
              <div
                role="tablist"
                aria-label="Share scope"
                className="grid grid-cols-2 rounded-lg bg-muted p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={shareScope === 'full'}
                  onClick={() => {
                    setShareScope('full')
                    setShareCopied(false)
                  }}
                  className={cn(
                    'min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0',
                    shareScope === 'full'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Full conversation
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={shareScope === 'latest'}
                  onClick={() => {
                    setShareScope('latest')
                    setShareCopied(false)
                  }}
                  className={cn(
                    'min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-0',
                    shareScope === 'latest'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Latest synthesis
                </button>
              </div>

              {/* Sanitized preview */}
              <div
                aria-label="Sanitized share preview"
                className="max-h-52 overflow-y-auto rounded-xl border border-border/75 bg-muted/35 p-3.5 text-xs leading-relaxed whitespace-pre-wrap break-words text-foreground/90"
              >
                {sharePayload.text}
              </div>

              <p className="flex items-start gap-2 text-[0.72rem] leading-relaxed text-muted-foreground">
                <ShieldCheck
                  className="mt-0.5 size-3.5 shrink-0 text-gold-strong"
                  aria-hidden="true"
                />
                <span>
                  Only sanitized conversation text is shared. API keys, tokens
                  and internal prompts are excluded.
                </span>
              </p>

              {/* Action buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleCopyShare()}
                  className="min-h-[40px] flex-1 bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-9 sm:flex-initial"
                >
                  {shareCopied ? (
                    <>
                      <Check className="size-3.5 text-gold" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5 text-gold" /> Copy text
                    </>
                  )}
                </Button>

                {nativeShareAvailable ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleNativeShareFromModal()}
                    className="min-h-[40px] text-xs sm:min-h-9"
                  >
                    <Share2 className="size-3.5" /> System share
                  </Button>
                ) : null}

                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="min-h-[40px] text-xs sm:min-h-9"
                >
                  <a
                    href={buildMailtoShareHref(sharePayload)}
                    onClick={() =>
                      recordShareFootprint({
                        method: 'email',
                        scope: sharePayload.scope,
                      })
                    }
                  >
                    <Mail className="size-3.5" /> Email
                  </a>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    downloadSanitizedShareText(sharePayload)
                    toast.success('Downloaded sanitized text (.txt)')
                  }}
                  className="min-h-[40px] text-xs sm:min-h-9"
                >
                  <Download className="size-3.5" /> Download .txt
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
