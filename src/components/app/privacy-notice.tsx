import { Link } from '@tanstack/react-router'
import { ShieldCheck, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'

const PRIVACY_NOTICE_KEY = 'mineiq.privacy.notice.v1'
const PRIVACY_EVENT = 'mineiq:privacy-notice'

function subscribeNotice(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(PRIVACY_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(PRIVACY_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

function getNoticeDismissed(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return window.localStorage.getItem(PRIVACY_NOTICE_KEY) !== null
  } catch {
    return true
  }
}

function recordNoticeChoice(choice: 'accepted' | 'dismissed'): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(PRIVACY_NOTICE_KEY, choice)
  } catch {
    // Ignore storage write errors
  }
  window.dispatchEvent(new Event(PRIVACY_EVENT))
}

/**
 * Non-intrusive bottom-right privacy and essential storage notice.
 * Returns null during SSR to prevent hydration mismatches.
 */
export function PrivacyNotice() {
  const dismissed = useSyncExternalStore(
    subscribeNotice,
    getNoticeDismissed,
    () => true,
  )

  if (dismissed) return null

  return (
    <aside
      aria-label="Privacy and essential storage notice"
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 rounded-xl border border-border/80 bg-card/95 p-3.5 text-xs shadow-md backdrop-blur sm:inset-x-auto sm:right-5 sm:bottom-5 sm:max-w-sm sm:p-4"
    >
      <div className="flex items-start gap-2.5">
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-gold-strong"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="leading-relaxed text-foreground/90">
            MINEIQ uses essential browser storage for your sign-in session and
            local workspace history — never third-party advertising trackers.{' '}
            <Link
              to="/privacy"
              className="font-medium text-gold-strong underline underline-offset-2 hover:text-foreground"
            >
              Privacy and support
            </Link>
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => recordNoticeChoice('accepted')}
              className="h-7 bg-graphite px-2.5 text-xs text-graphite-foreground hover:bg-graphite-2"
            >
              Accept essential
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => recordNoticeChoice('dismissed')}
              className="h-7 px-2 text-xs text-muted-foreground"
            >
              Dismiss
            </Button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => recordNoticeChoice('dismissed')}
          aria-label="Close privacy notice"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </aside>
  )
}
