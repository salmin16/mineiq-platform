import { useSyncExternalStore } from 'react'

/**
 * Recent activity, stored in this browser only (localStorage) until
 * conversation and analysis history move to the database (PLAN.md, milestone 3).
 * Entries are written only when the user actually runs something.
 */
export interface ActivityItem {
  id: string
  kind: 'calculation' | 'dataset' | 'intake'
  title: string
  detail: string
  at: number
  to:
    | '/app/academy'
    | '/app/engineering'
    | '/app/data'
    | '/app/research'
    | '/app/consultancy'
    | '/app/industry'
    | '/app/workspace'
}

const KEY = 'mineiq.activity.v1'
const EVENT = 'mineiq:activity'
const LIMIT = 12

export function readActivity(): ActivityItem[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as ActivityItem[]) : []
  } catch {
    return []
  }
}

export function logActivity(item: Omit<ActivityItem, 'id' | 'at'>) {
  if (typeof window === 'undefined') return
  const list = readActivity()
  // Collapse repeated identical entries (e.g. re-running the same calculator).
  const filtered = list.filter(
    (a) => !(a.title === item.title && a.kind === item.kind),
  )
  const next = [
    { ...item, id: crypto.randomUUID(), at: Date.now() },
    ...filtered,
  ].slice(0, LIMIT)
  window.localStorage.setItem(KEY, JSON.stringify(next))
  window.dispatchEvent(new Event(EVENT))
}

export function clearActivity() {
  window.localStorage.removeItem(KEY)
  window.dispatchEvent(new Event(EVENT))
}

const EMPTY: ActivityItem[] = []
let cacheRaw: string | null = null
let cacheItems: ActivityItem[] = EMPTY

function snapshot(): ActivityItem[] {
  const raw = window.localStorage.getItem(KEY)
  if (raw !== cacheRaw) {
    cacheRaw = raw
    cacheItems = readActivity()
  }
  return cacheItems
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

const noopSubscribe = () => () => {}

/** `ready` is false during SSR and the hydration pass, so a skeleton can show. */
export function useActivity(): { items: ActivityItem[]; ready: boolean } {
  const items = useSyncExternalStore(subscribe, snapshot, () => EMPTY)
  const ready = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )
  return { items, ready }
}

export function timeAgo(at: number): string {
  const s = Math.round((Date.now() - at) / 1000)
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  })
}
