import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router'
import {
  ArrowRight,
  Loader2,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { SidebarNav } from '@/components/app/sidebar-nav'
import { Logo } from '@/components/brand/logo'
import { ActionTooltip } from '@/components/ui/action-tooltip'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ENVIRONMENTS } from '@/config/environments'
import { getWorkspaceEnvironmentConfig } from '@/config/workspace-environments'
import {
  loadAuthSession,
  refreshSessionIfNeeded,
  sanitizeRedirectPath,
  useAuth,
} from '@/lib/auth'
import { acquireWorkspaceCloudSync } from '@/lib/workspace-cloud-sync'
import { useWorkspaceSessions } from '@/lib/workspace-sessions'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app')({
  beforeLoad: ({ location }) => {
    if (typeof window !== 'undefined' && !loadAuthSession()) {
      const safeTarget = sanitizeRedirectPath(
        `${location.pathname}${location.searchStr || ''}`,
      )
      throw redirect({
        to: '/auth',
        search: { mode: 'signin', redirect: safeTarget },
        replace: true,
      })
    }
  },
  component: AppLayout,
})

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [desktopCollapsed, setDesktopCollapsed] = useState(false)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const searchStr = useRouterState({ select: (s) => s.location.searchStr })
  const navigate = useNavigate()
  const { isAuthenticated, ready, user } = useAuth()
  const { sessions, activeSessionId } = useWorkspaceSessions()

  const safeTarget = sanitizeRedirectPath(`${pathname}${searchStr || ''}`)

  // Refresh expiring Supabase session silently on client mount
  useEffect(() => {
    if (!ready || !isAuthenticated) return
    void refreshSessionIfNeeded()
  }, [ready, isAuthenticated])

  // Real-time cross-device sync for Recents and Library when authenticated
  useEffect(() => {
    if (!ready || !isAuthenticated || !user?.id) return
    return acquireWorkspaceCloudSync(user.id)
  }, [ready, isAuthenticated, user?.id])

  // Protect /app and all nested routes when unauthenticated
  useEffect(() => {
    if (!ready || isAuthenticated) return
    void navigate({
      to: '/auth',
      search: { mode: 'signin', redirect: safeTarget },
      replace: true,
    })
  }, [ready, isAuthenticated, navigate, safeTarget])

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2
            className="size-4 animate-spin text-gold-strong motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span>Verifying session…</span>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <div className="mx-auto flex w-fit justify-center rounded-lg bg-graphite px-4 py-2.5">
            <Logo />
          </div>
          <div className="mt-5 flex items-center justify-center gap-1.5 text-xs font-medium text-gold-strong">
            <ShieldCheck className="size-4" aria-hidden="true" />
            <span>Sign in required</span>
          </div>
          <h1 className="mt-2 text-xl font-medium text-foreground">
            Sign in to access your workspace
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Sign up or sign in to continue into the MINEIQ Intelligence
            Workspace and six connected environments.
          </p>
          <Button
            asChild
            className="mt-5 w-full bg-graphite text-graphite-foreground hover:bg-graphite-2"
          >
            <Link
              to="/auth"
              search={{ mode: 'signin', redirect: safeTarget }}
            >
              Sign up / Sign in <ArrowRight className="size-4 text-gold" />
            </Link>
          </Button>
        </div>
      </div>
    )
  }

  const isWorkspace = pathname.startsWith('/app/workspace')
  const activeSession = isWorkspace
    ? (sessions.find((s) => s.id === activeSessionId) ?? null)
    : null
  const workspaceEnvConfig = isWorkspace
    ? getWorkspaceEnvironmentConfig(
        activeSession
          ? activeSession.context.environment
          : new URLSearchParams(searchStr || '').get('env'),
      )
    : null
  const current =
    ENVIRONMENTS.find((e) => pathname.startsWith(e.to))?.name ??
    (isWorkspace
      ? (workspaceEnvConfig?.name ?? 'Intelligence Workspace')
      : pathname.startsWith('/app/library')
        ? 'Library'
        : pathname.startsWith('/app/roadmap')
          ? 'Product roadmap'
          : 'Intelligence Workspace')

  return (
    <TooltipProvider delayDuration={80} skipDelayDuration={120}>
      <div className="flex min-h-[100dvh] overflow-x-clip bg-background">
        {/* Desktop collapsible navigation rail */}
        <aside
          aria-label="Workspace sidebar"
          className={cn(
            'sticky top-0 hidden h-[100dvh] shrink-0 overflow-hidden border-r border-sidebar-border/60 bg-sidebar transition-[width] duration-200 ease-out motion-reduce:transition-none lg:block',
            desktopCollapsed ? 'w-0 border-r-0' : 'w-[16.5rem]',
          )}
        >
          <div className="h-full w-[16.5rem]">
            <SidebarNav
              onCloseSidebar={() => setDesktopCollapsed(true)}
            />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border/60 bg-background/90 px-3 backdrop-blur sm:px-6">
            {/* Mobile slide-over drawer trigger */}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <ActionTooltip label="Open sidebar" side="bottom">
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Open sidebar"
                    aria-label="Open sidebar"
                    className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground lg:hidden"
                  >
                    <PanelLeftOpen className="size-4" aria-hidden="true" />
                  </Button>
                </SheetTrigger>
              </ActionTooltip>
              <SheetContent
                side="left"
                showCloseButton={false}
                className="h-[100dvh] max-h-[100dvh] w-[min(85vw,18rem)] gap-0 border-sidebar-border/70 bg-sidebar p-0 text-sidebar-foreground"
              >
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <SheetDescription className="sr-only">
                  MINEIQ navigation, environments, recent conversations and user
                  profile
                </SheetDescription>
                <SidebarNav
                  onNavigate={() => setMobileOpen(false)}
                  onCloseSidebar={() => setMobileOpen(false)}
                />
              </SheetContent>
            </Sheet>

            {/* Desktop reopen sidebar toggle (shown in top-left when sidebar is collapsed) */}
            {desktopCollapsed ? (
              <ActionTooltip label="Open sidebar" side="bottom">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setDesktopCollapsed(false)}
                  title="Open sidebar"
                  aria-label="Open sidebar"
                  aria-expanded={false}
                  className="hidden min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground lg:inline-flex"
                >
                  <PanelLeftOpen className="size-4" aria-hidden="true" />
                </Button>
              </ActionTooltip>
            ) : null}

            <p className="min-w-0 truncate text-sm text-muted-foreground">
              <span className="hidden sm:inline">MINEIQ / </span>
              <span className="font-medium text-foreground">{current}</span>
            </p>

            {!isWorkspace ? (
              <div className="ml-auto flex items-center gap-2">
                <Button
                  asChild
                  size="sm"
                  className="bg-graphite text-graphite-foreground hover:bg-graphite-2"
                >
                  <Link to="/app/workspace">
                    <Sparkles className="text-gold" /> Ask MINEIQ
                  </Link>
                </Button>
              </div>
            ) : null}
          </header>

          <main
            className={cn(
              'mx-auto w-full max-w-content flex-1 px-4 sm:px-6 lg:px-10',
              isWorkspace ? 'py-2 sm:py-3' : 'py-8',
            )}
          >
            <Outlet />
          </main>
        </div>
      </div>
    </TooltipProvider>
  )
}
