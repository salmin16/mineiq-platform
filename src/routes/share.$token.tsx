import { Link, createFileRoute } from '@tanstack/react-router'
import {
  ArrowRight,
  Clock,
  Globe,
  Link2Off,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { StructuredReply } from '@/components/app/structured-reply'
import { Logo } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import {
  fetchSharedChatByToken,
  type SharedChatLookupResult,
} from '@/lib/shared-chats'

export const Route = createFileRoute('/share/$token')({
  head: () => ({ meta: [{ title: 'Shared conversation | MINEIQ' }] }),
  component: SharedChatPage,
})

function formatSharedTimestamp(iso: string): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return ''
  return new Date(parsed).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function SharedChatPage() {
  const { token } = Route.useParams()
  const [loaded, setLoaded] = useState<{
    token: string
    result: SharedChatLookupResult
  } | null>(null)

  useEffect(() => {
    let active = true
    void fetchSharedChatByToken(token).then((result) => {
      if (active) setLoaded({ token, result })
    })
    return () => {
      active = false
    }
  }, [token])

  const state: SharedChatLookupResult | { status: 'loading' } =
    loaded && loaded.token === token ? loaded.result : { status: 'loading' }

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-background pb-[env(safe-area-inset-bottom)]">
      {/* Sober public header */}
      <header className="sticky top-0 z-30 border-b border-border/65 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" aria-label="MINEIQ home" className="shrink-0">
            <Logo tone="dark" />
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-border/75 bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground sm:inline-flex">
              <Globe className="size-3 text-gold-strong" aria-hidden="true" />
              Public link
            </span>
            <Button
              asChild
              size="sm"
              className="min-h-[38px] bg-graphite text-xs text-graphite-foreground hover:bg-graphite-2 sm:min-h-8 sm:h-8"
            >
              <Link to="/app/workspace">
                Open MINEIQ <ArrowRight className="size-3.5 text-gold" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-7 sm:px-6 sm:py-10">
        {state.status === 'loading' ? (
          <div className="flex min-h-[45vh] items-center justify-center">
            <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
              <Loader2
                className="size-4 animate-spin text-gold-strong motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span>Loading shared conversation…</span>
            </div>
          </div>
        ) : state.status === 'revoked' ? (
          <section
            aria-label="Revoked link"
            className="mx-auto mt-8 max-w-md rounded-2xl border border-border/75 bg-card p-6 text-center sm:p-8"
          >
            <div className="mx-auto flex size-11 items-center justify-center rounded-full border border-border/80 bg-muted/60 text-muted-foreground">
              <Link2Off className="size-5" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-medium text-foreground">
              This public link has been revoked
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              The owner revoked public access to this conversation, so its
              contents are no longer available at this address.
            </p>
            <Button
              asChild
              className="mt-6 min-h-[42px] bg-graphite text-graphite-foreground hover:bg-graphite-2"
            >
              <Link to="/">Return to MINEIQ</Link>
            </Button>
          </section>
        ) : state.status === 'not-found' ? (
          <section
            aria-label="Shared conversation unavailable"
            className="mx-auto mt-8 max-w-md rounded-2xl border border-border/75 bg-card p-6 text-center sm:p-8"
          >
            <div className="mx-auto flex size-11 items-center justify-center rounded-full border border-border/80 bg-muted/60 text-muted-foreground">
              <Link2Off className="size-5" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-medium text-foreground">
              Shared conversation unavailable
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              This share link is invalid, has been removed, or was created
              locally on another browser.
            </p>
            <Button
              asChild
              className="mt-6 min-h-[42px] bg-graphite text-graphite-foreground hover:bg-graphite-2"
            >
              <Link to="/">Return to MINEIQ</Link>
            </Button>
          </section>
        ) : (
          <div className="space-y-6">
            {/* Read-only conversation header */}
            <header className="space-y-2 border-b border-border/70 pb-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-gold-strong">
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  Read-only public snapshot
                </span>
                {formatSharedTimestamp(state.record.createdAt) ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3" aria-hidden="true" />
                      Shared {formatSharedTimestamp(state.record.createdAt)}
                    </span>
                  </>
                ) : null}
              </div>
              <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
                {state.record.title}
              </h1>
            </header>

            {/* Sanitized read-only thread */}
            <div
              className="space-y-5"
              aria-label="Shared conversation messages"
            >
              {state.record.messages.length === 0 ? (
                <p className="rounded-xl border border-border/75 bg-card p-5 text-sm text-muted-foreground">
                  No messages were included in this shared snapshot.
                </p>
              ) : (
                state.record.messages.map((msg, idx) =>
                  msg.role === 'user' ? (
                    <div key={idx} className="flex justify-end">
                      <div className="min-w-0 max-w-[92%] rounded-2xl border border-border/60 bg-muted/60 px-4 py-3 text-[0.94rem] leading-relaxed whitespace-pre-wrap break-words text-foreground sm:max-w-[85%] sm:px-5 sm:py-3.5">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <article
                      key={idx}
                      className="min-w-0 rounded-2xl border border-border/75 bg-card p-4 sm:p-7"
                    >
                      <div className="flex items-center gap-2 border-b border-border/70 pb-3">
                        <Sparkles
                          className="size-4 text-gold-strong"
                          aria-hidden="true"
                        />
                        <h2 className="font-sans text-sm font-semibold tracking-normal text-foreground">
                          MINEIQ Intelligence Synthesis
                        </h2>
                      </div>
                      <div className="mt-4">
                        <StructuredReply
                          text={msg.content}
                          prompt={
                            idx > 0 &&
                            state.record.messages[idx - 1].role === 'user'
                              ? state.record.messages[idx - 1].content
                              : undefined
                          }
                        />
                      </div>
                    </article>
                  ),
                )
              )}
            </div>

            {/* Footer decision-support note */}
            <footer className="border-t border-border/70 pt-5 text-xs leading-relaxed text-muted-foreground">
              Shared from MINEIQ Intelligence Workspace. Outputs are decision
              support and require site-specific verification and competent-person
              review for safety-critical engineering work.
            </footer>
          </div>
        )}
      </main>
    </div>
  )
}
