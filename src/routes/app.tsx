import {
  Link,
  Outlet,
  createFileRoute,
  useRouterState,
} from '@tanstack/react-router'
import { LayoutDashboard, Map, Menu, ShieldCheck, Sparkles } from 'lucide-react'
import { useState } from 'react'

import { Logo } from '@/components/brand/logo'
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

const PRIMARY_NAV = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, exact: true },
  {
    to: '/app/workspace',
    label: 'Intelligence Workspace',
    icon: Sparkles,
    exact: false,
  },
] as const

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const linkBase =
    'group flex items-center gap-3 rounded-md px-3 py-2 text-[0.86rem] text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground motion-reduce:transition-none'
  const active =
    'bg-sidebar-accent text-sidebar-accent-foreground [&_svg]:text-gold'

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-6">
        <Link to="/" onClick={onNavigate} aria-label="MINEIQ home">
          <Logo />
        </Link>
      </div>
      <nav aria-label="Platform" className="flex-1 overflow-y-auto px-3">
        <ul className="space-y-0.5">
          {PRIMARY_NAV.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                onClick={onNavigate}
                className={linkBase}
                activeProps={{ className: active }}
                activeOptions={{ exact: item.exact }}
              >
                <item.icon
                  className="size-4 text-sidebar-foreground/60"
                  aria-hidden="true"
                />
                {item.label}
              </Link>
            </li>
          ))}
        </ul>

        <p className="eyebrow mt-7 mb-2 px-3 text-sidebar-foreground/45">
          Environments
        </p>
        <ul className="space-y-0.5">
          {ENVIRONMENTS.map((env) => (
            <li key={env.id}>
              <Link
                to={env.to}
                onClick={onNavigate}
                className={linkBase}
                activeProps={{ className: active }}
              >
                <span className="w-5 font-data text-[0.68rem] text-sidebar-foreground/40">
                  {env.code}
                </span>
                <env.icon
                  className="size-4 text-sidebar-foreground/60"
                  aria-hidden="true"
                />
                <span className="flex-1">{env.shortName}</span>
                {env.status !== 'planned' ? (
                  <span
                    className="size-1.5 rounded-full bg-gold"
                    aria-label="Partly live"
                  />
                ) : null}
              </Link>
            </li>
          ))}
        </ul>

        <p className="eyebrow mt-7 mb-2 px-3 text-sidebar-foreground/45">
          Platform
        </p>
        <ul>
          <li>
            <Link
              to="/app/roadmap"
              onClick={onNavigate}
              className={linkBase}
              activeProps={{ className: active }}
            >
              <Map
                className="size-4 text-sidebar-foreground/60"
                aria-hidden="true"
              />
              Product roadmap
            </Link>
          </li>
        </ul>
      </nav>
      <div className="m-3 rounded-lg border border-sidebar-border bg-sidebar-accent/50 p-3.5 text-[0.76rem] leading-relaxed text-sidebar-foreground/70">
        <p className="flex items-center gap-1.5 font-medium text-sidebar-accent-foreground">
          <ShieldCheck className="size-3.5 text-gold" aria-hidden="true" />{' '}
          Guest session
        </p>
        <p className="mt-1">
          Calculations and datasets are processed in this browser and are not
          uploaded.
        </p>
      </div>
    </div>
  )
}

function AppLayout() {
  const [open, setOpen] = useState(false)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const current =
    ENVIRONMENTS.find((e) => pathname.startsWith(e.to))?.name ??
    (pathname.startsWith('/app/workspace')
      ? 'Intelligence Workspace'
      : pathname.startsWith('/app/roadmap')
        ? 'Product roadmap'
        : 'Dashboard')

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[16.5rem_1fr]">
      <aside className="sticky top-0 hidden h-screen bg-sidebar lg:block">
        <NavContent />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Open navigation"
              >
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
            >
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SheetDescription className="sr-only">
                MINEIQ platform sections
              </SheetDescription>
              <NavContent onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <p className="truncate text-sm text-muted-foreground">
            <span className="hidden sm:inline">MINEIQ / </span>
            <span className="text-foreground">{current}</span>
          </p>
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
        </header>
        <main
          className={cn(
            'mx-auto w-full max-w-content flex-1 px-4 py-8 sm:px-6 lg:px-10',
          )}
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
