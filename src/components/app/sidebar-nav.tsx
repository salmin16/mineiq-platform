import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Map,
  MessageSquare,
  SquarePen,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Logo } from '@/components/brand/logo'
import {
  ENVIRONMENTS,
  type EnvironmentId,
  type MineEnvironment,
} from '@/config/environments'
import { getUserDisplayProfile, signOut, useAuth } from '@/lib/auth'
import {
  deleteWorkspaceSession,
  resetNewChatGreetingCounter,
  setActiveWorkspaceSessionId,
  startNewWorkspaceChat,
  useWorkspaceSessions,
} from '@/lib/workspace-sessions'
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

  const handleNewChat = () => {
    startNewWorkspaceChat()
    onNavigate?.()
    void navigate({ to: '/app/workspace', search: { q: undefined } })
  }

  const handleOpenRecent = (sessionId: string) => {
    setActiveWorkspaceSessionId(sessionId)
    onNavigate?.()
    void navigate({ to: '/app/workspace', search: { q: undefined } })
  }

  const handleDeleteRecent = (
    e: React.MouseEvent,
    sessionId: string,
    title: string,
  ) => {
    e.stopPropagation()
    deleteWorkspaceSession(sessionId)
    toast.success(`Removed “${title}” from Recents`)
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

  return (
    <div className="flex h-full max-h-[100dvh] flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand header (pr-12 clears the mobile drawer close button cleanly) */}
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

      {/* Section 3: Scrollable Recents */}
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
                        title={session.title}
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-lg py-2 pr-1 pl-3 text-left text-[0.82rem] focus-visible:outline-2 focus-visible:outline-sidebar-ring lg:min-h-[36px]"
                      >
                        <span className="truncate">{session.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) =>
                          handleDeleteRecent(e, session.id, session.title)
                        }
                        aria-label={`Delete chat: ${session.title}`}
                        className={cn(
                          'mr-0.5 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-sidebar-foreground/50 transition-opacity hover:bg-sidebar-border/60 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sidebar-ring motion-reduce:transition-none lg:mr-1 lg:min-h-[30px] lg:min-w-[30px]',
                          'opacity-75 sm:opacity-0 sm:group-hover:opacity-100',
                        )}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Subtle utility links */}
      <div className="shrink-0 border-t border-sidebar-border/45 px-3 py-1.5">
        <ul className="flex items-center gap-1">
          <li className="flex-1">
            <Link
              to="/app"
              onClick={onNavigate}
              activeOptions={{ exact: true }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground motion-reduce:transition-none lg:min-h-[34px]"
              activeProps={{
                className:
                  'bg-sidebar-accent text-sidebar-accent-foreground [&_svg]:text-gold',
              }}
            >
              <LayoutDashboard className="size-3.5" aria-hidden="true" />
              <span>Overview</span>
            </Link>
          </li>
          <li className="flex-1">
            <Link
              to="/app/roadmap"
              onClick={onNavigate}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground motion-reduce:transition-none lg:min-h-[34px]"
              activeProps={{
                className:
                  'bg-sidebar-accent text-sidebar-accent-foreground [&_svg]:text-gold',
              }}
            >
              <Map className="size-3.5" aria-hidden="true" />
              <span>Roadmap</span>
            </Link>
          </li>
        </ul>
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
    </div>
  )
}
