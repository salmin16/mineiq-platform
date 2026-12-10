import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Check,
  ChevronDown,
  FolderOpen,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Search,
  Share2,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import {
  ShareChatDialog,
  type ActiveShareState,
} from '@/components/app/share-chat-dialog'
import { Logo } from '@/components/brand/logo'
import { ActionTooltip } from '@/components/ui/action-tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  WORKSPACE_ENVIRONMENTS,
  normalizeWorkspaceEnvironment,
} from '@/config/workspace-environments'
import { getUserDisplayProfile, signOut, useAuth } from '@/lib/auth'
import {
  buildCleanShareExcerpt,
  prepareSharedChatSnapshotSync,
  sharePublicLinkViaNativeBrowser,
  syncSharedChatToSupabase,
} from '@/lib/shared-chats'
import { stopWorkspaceCloudSync } from '@/lib/workspace-cloud-sync'
import {
  clearUserWorkspaceLibraryCache,
  useWorkspaceLibrary,
} from '@/lib/workspace-library'
import {
  clearUserWorkspaceSessionsCache,
  deleteWorkspaceSession,
  renameWorkspaceSession,
  resetNewChatGreetingCounter,
  setActiveWorkspaceSessionId,
  startNewWorkspaceChat,
  togglePinWorkspaceSession,
  useWorkspaceSessions,
  type ConversationSession,
} from '@/lib/workspace-sessions'
import { isMobileSharePreferred } from '@/lib/workspace-share'
import { cn } from '@/lib/utils'

export function SidebarNav({
  onNavigate,
  onCloseSidebar,
}: {
  onNavigate?: () => void
  onCloseSidebar?: () => void
}) {
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const searchStr = useRouterState({ select: (s) => s.location.searchStr })
  const { sessions, activeSessionId } = useWorkspaceSessions()
  const libraryAssets = useWorkspaceLibrary()
  const { user } = useAuth()

  // Collapsed by default so the sidebar stays calm and balanced
  const [environmentsOpen, setEnvironmentsOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  // Live Recents search state
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const renameInputRef = useRef<HTMLInputElement | null>(null)

  // Shareable public link modal state
  const [activeShare, setActiveShare] = useState<ActiveShareState | null>(null)

  useEffect(() => {
    if (!searchOpen) return
    const frameId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [searchOpen])

  useEffect(() => {
    if (!renamingId) return
    const frameId = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [renamingId])

  const trimmedSearch = searchQuery.trim().toLocaleLowerCase()
  const filteredSessions = useMemo(() => {
    if (!trimmedSearch) return sessions
    return sessions.filter((session) => {
      if (session.title.toLocaleLowerCase().includes(trimmedSearch)) {
        return true
      }
      return session.messages.some(
        (m) =>
          !m.error && m.content.toLocaleLowerCase().includes(trimmedSearch),
      )
    })
  }, [sessions, trimmedSearch])

  const handleToggleSearch = () => {
    setSearchOpen((prev) => {
      if (prev) {
        setSearchQuery('')
      }
      return !prev
    })
  }

  const handleNewChat = () => {
    startNewWorkspaceChat()
    onNavigate?.()
    void navigate({
      to: '/app/workspace',
      search: { q: undefined, env: undefined },
    })
  }

  const handleOpenRecent = (sessionId: string) => {
    if (renamingId === sessionId) return
    setActiveWorkspaceSessionId(sessionId)
    onNavigate?.()
    void navigate({
      to: '/app/workspace',
      search: { q: undefined, env: undefined },
    })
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
    if (activeShare?.session?.id === sessionId) {
      setActiveShare(null)
    }
    deleteWorkspaceSession(sessionId)
    toast.success(`Removed “${title}” from Recents`)
  }

  const handleShareRecent = (session: ConversationSession) => {
    const prepared = prepareSharedChatSnapshotSync(session)
    const shareSnapshot: ActiveShareState = {
      session,
      record: prepared.record,
      url: prepared.url,
    }

    // Sync sanitized snapshot to Supabase in the background (with localStorage already ready)
    void syncSharedChatToSupabase(prepared.record).then((synced) => {
      if (synced.storage === 'supabase') {
        setActiveShare((current) =>
          current && current.record.token === synced.token
            ? { ...current, record: synced }
            : current,
        )
      }
    })

    // Show preview card and trigger native navigator.share on mobile/touch browsers
    setActiveShare(shareSnapshot)
    if (isMobileSharePreferred()) {
      void sharePublicLinkViaNativeBrowser({
        title: prepared.record.title,
        text: buildCleanShareExcerpt(prepared.record, 180),
        url: prepared.url,
      }).then((outcome) => {
        if (outcome === 'shared') {
          toast.success('Public link shared')
          setActiveShare(null)
        }
        // On cancelled or unsupported, keep the clean Shareable public link modal open as fallback
      })
    }
  }

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    const currentUserId = user?.id
    try {
      stopWorkspaceCloudSync()
      await signOut()
      clearUserWorkspaceSessionsCache(currentUserId)
      clearUserWorkspaceLibraryCache(currentUserId)
      setActiveWorkspaceSessionId(null)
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
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  )
  const activeWorkspaceEnv = useMemo(() => {
    if (!isOnWorkspace) return 'general'
    if (activeSession) {
      return normalizeWorkspaceEnvironment(activeSession.context.environment)
    }
    const params = new URLSearchParams(searchStr || '')
    return normalizeWorkspaceEnvironment(params.get('env'))
  }, [isOnWorkspace, activeSession, searchStr])
  const profile = user ? getUserDisplayProfile(user) : null

  return (
    <div className="flex h-full max-h-[100dvh] flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand header with Search and Close sidebar toggle buttons */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-4 pb-3">
        <Link
          to="/app/workspace"
          onClick={onNavigate}
          aria-label="MINEIQ Intelligence Workspace"
          className="focus-visible:outline-2 focus-visible:outline-sidebar-ring"
        >
          <Logo />
        </Link>

        <div className="flex items-center gap-0.5">
          <ActionTooltip label="Search" side="bottom">
            <button
              type="button"
              onClick={handleToggleSearch}
              title="Search"
              aria-label="Search"
              aria-expanded={searchOpen}
              aria-controls="sidebar-recents-search"
              className={cn(
                'flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-sidebar-ring motion-reduce:transition-none lg:min-h-[34px] lg:min-w-[34px]',
                searchOpen
                  ? 'bg-sidebar-accent text-gold'
                  : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground',
              )}
            >
              <Search className="size-4" aria-hidden="true" />
            </button>
          </ActionTooltip>

          {onCloseSidebar ? (
            <ActionTooltip label="Close sidebar" side="bottom">
              <button
                type="button"
                onClick={onCloseSidebar}
                title="Close sidebar"
                aria-label="Close sidebar"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring motion-reduce:transition-none lg:min-h-[34px] lg:min-w-[34px]"
              >
                <PanelLeftClose className="size-4" aria-hidden="true" />
              </button>
            </ActionTooltip>
          ) : null}
        </div>
      </div>

      {/* Expandable live search bar for saved Recents */}
      {searchOpen ? (
        <div id="sidebar-recents-search" className="shrink-0 px-3 pb-3">
          <div className="flex items-center gap-1.5 rounded-lg border border-sidebar-border/80 bg-sidebar-accent/65 px-2.5 focus-within:border-gold/60">
            <Search
              className="size-3.5 shrink-0 text-sidebar-foreground/55"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  if (searchQuery) {
                    setSearchQuery('')
                  } else {
                    setSearchOpen(false)
                  }
                }
              }}
              placeholder="Search recent chats…"
              aria-label="Filter recent chats"
              className="min-h-[40px] min-w-0 flex-1 bg-transparent text-base text-sidebar-accent-foreground placeholder:text-sidebar-foreground/45 outline-none lg:min-h-[34px] lg:text-xs"
            />
            <button
              type="button"
              onClick={() => {
                if (searchQuery) {
                  setSearchQuery('')
                  searchInputRef.current?.focus()
                } else {
                  setSearchOpen(false)
                }
              }}
              aria-label={searchQuery ? 'Clear search' : 'Close search'}
              className="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-md text-sidebar-foreground/60 hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground lg:min-h-[26px] lg:min-w-[26px]"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Section 1: Sober, crisp New chat and Library controls */}
      <div className="shrink-0 space-y-1.5 px-3 pb-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg border border-sidebar-border/60 bg-sidebar-accent/60 px-3 py-2.5 text-sm font-medium text-sidebar-accent-foreground transition-colors hover:border-sidebar-border hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring motion-reduce:transition-none"
        >
          <SquarePen className="size-4 shrink-0 text-gold" aria-hidden="true" />
          <span>New chat</span>
        </button>

        <Link
          to="/app/library"
          onClick={onNavigate}
          className="group flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring motion-reduce:transition-none lg:min-h-[38px]"
          activeProps={{
            className:
              'bg-sidebar-accent text-sidebar-accent-foreground [&_svg]:text-gold',
          }}
        >
          <FolderOpen
            className="size-4 shrink-0 text-sidebar-foreground/60 transition-colors group-hover:text-gold"
            aria-hidden="true"
          />
          <span className="flex-1 truncate">Library</span>
          {libraryAssets.length > 0 ? (
            <span className="font-data text-[0.65rem] text-sidebar-foreground/50 tabular">
              {libraryAssets.length}
            </span>
          ) : null}
        </Link>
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
              {WORKSPACE_ENVIRONMENTS.map((env) => {
                const isEnvActive =
                  isOnWorkspace && activeWorkspaceEnv === env.key
                return (
                  <li key={env.key}>
                    <Link
                      to="/app/workspace"
                      search={{ q: undefined, env: env.key }}
                      onClick={() => {
                        setActiveWorkspaceSessionId(null)
                        onNavigate?.()
                      }}
                      tabIndex={environmentsOpen ? 0 : -1}
                      aria-current={isEnvActive ? 'page' : undefined}
                      className={cn(envLinkBase, isEnvActive && envLinkActive)}
                    >
                      <env.icon
                        className={cn(
                          'size-4 shrink-0 transition-colors group-hover:text-gold',
                          isEnvActive
                            ? 'text-gold'
                            : 'text-sidebar-foreground/55',
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate">{env.name}</span>
                    </Link>
                  </li>
                )
              })}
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
              {trimmedSearch
                ? `${filteredSessions.length} / ${sessions.length}`
                : sessions.length}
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
          ) : filteredSessions.length === 0 ? (
            <div className="px-3 py-4 text-xs leading-relaxed text-sidebar-foreground/55">
              <p className="font-medium text-sidebar-foreground/75">
                No matching chats found
              </p>
              <p className="mt-1 text-[0.72rem] text-sidebar-foreground/45">
                Try another keyword or clear your search filter.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-2.5 inline-flex min-h-[36px] items-center rounded-md border border-sidebar-border/60 px-2.5 py-1 text-[0.72rem] font-medium text-sidebar-accent-foreground hover:bg-sidebar-accent lg:min-h-[28px]"
              >
                Clear search
              </button>
            </div>
          ) : (
            <ul className="space-y-0.5" aria-label="Recent conversations">
              {filteredSessions.map((session) => {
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
                            onSelect={() => handleShareRecent(session)}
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

      {/* Shareable public link modal (desktop & mobile fallback preview) */}
      <ShareChatDialog
        shareState={activeShare}
        onClose={() => setActiveShare(null)}
        onShareStateChange={setActiveShare}
      />
    </div>
  )
}
