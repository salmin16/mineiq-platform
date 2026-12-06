import {
  Link,
  Outlet,
  createFileRoute,
  useRouterState,
} from '@tanstack/react-router'
import { Menu, PanelLeftClose, PanelLeftOpen, Sparkles } from 'lucide-react'
import { useState } from 'react'

import { SidebarNav } from '@/components/app/sidebar-nav'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { ENVIRONMENTS } from '@/config/environments'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/app')({
  component: AppLayout,
})

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [desktopCollapsed, setDesktopCollapsed] = useState(false)
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const isWorkspace = pathname.startsWith('/app/workspace')
  const current =
    ENVIRONMENTS.find((e) => pathname.startsWith(e.to))?.name ??
    (isWorkspace
      ? 'Intelligence Workspace'
      : pathname.startsWith('/app/roadmap')
        ? 'Product roadmap'
        : 'Overview')

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop collapsible navigation rail */}
      <aside
        aria-label="Workspace sidebar"
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 overflow-hidden border-r border-sidebar-border/80 bg-sidebar transition-[width] duration-200 ease-out motion-reduce:transition-none lg:block',
          desktopCollapsed ? 'w-0 border-r-0' : 'w-[16.5rem]',
        )}
      >
        <div className="h-full w-[16.5rem]">
          <SidebarNav />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2.5 border-b border-border/80 bg-background/85 px-4 backdrop-blur sm:px-6">
          {/* Mobile slide-over drawer trigger */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="size-4.5" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
            >
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SheetDescription className="sr-only">
                MINEIQ navigation, environments and recent conversations
              </SheetDescription>
              <SidebarNav onNavigate={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>

          {/* Desktop sidebar collapse / expand toggle */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setDesktopCollapsed((c) => !c)}
            aria-label={
              desktopCollapsed ? 'Expand sidebar' : 'Collapse sidebar'
            }
            aria-expanded={!desktopCollapsed}
            className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
          >
            {desktopCollapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </Button>

          <p className="truncate text-sm text-muted-foreground">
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
            isWorkspace ? 'py-4 sm:py-6' : 'py-8',
          )}
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
