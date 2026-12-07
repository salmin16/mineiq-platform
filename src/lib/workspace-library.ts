import { useSyncExternalStore } from 'react'

import {
  isSafeImagePreviewSrc,
  sanitizeAttachmentName,
  type PendingAttachment,
} from '@/lib/workspace-attachments'
import type { AttachmentKind } from '@/lib/workspace-sessions'

export const LIBRARY_STORAGE_KEY = 'mineiq.workspace.library.v1'
export const LIBRARY_USE_IN_CHAT_KEY = 'mineiq.workspace.useInChat.v1'

const LIBRARY_EVENT = 'mineiq:workspace-library'
const MAX_LIBRARY_ITEMS = 40
const MAX_LIBRARY_EXTRACTED_CHARS = 12_000

export interface LibraryAsset {
  id: string
  name: string
  size: number
  mimeType: string
  kind: AttachmentKind
  uploadedAt: number
  thumbnailDataUrl?: string
  previewExcerpt?: string
  extractedText?: string
  sessionId?: string
  sessionTitle?: string
}

const VALID_KINDS = new Set<AttachmentKind>([
  'image',
  'pdf',
  'spreadsheet',
  'document',
  'text',
])

function isValidLibraryAsset(value: unknown): value is LibraryAsset {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  if (
    typeof item.id !== 'string' ||
    typeof item.name !== 'string' ||
    typeof item.size !== 'number' ||
    !Number.isFinite(item.size) ||
    typeof item.mimeType !== 'string' ||
    !VALID_KINDS.has(item.kind as AttachmentKind) ||
    typeof item.uploadedAt !== 'number'
  ) {
    return false
  }
  return true
}

function sanitizeAssetForStorage(asset: LibraryAsset): LibraryAsset {
  const safeThumb = isSafeImagePreviewSrc(asset.thumbnailDataUrl)
    ? asset.thumbnailDataUrl
    : undefined
  return {
    id: asset.id,
    name: sanitizeAttachmentName(asset.name),
    size: Math.max(0, Math.round(asset.size)),
    mimeType: asset.mimeType.trim().slice(0, 120) || 'application/octet-stream',
    kind: asset.kind,
    uploadedAt: asset.uploadedAt,
    thumbnailDataUrl: safeThumb,
    previewExcerpt: asset.previewExcerpt?.trim().slice(0, 140),
    extractedText: asset.extractedText?.trim().slice(0, MAX_LIBRARY_EXTRACTED_CHARS),
    sessionId: asset.sessionId?.slice(0, 80),
    sessionTitle: asset.sessionTitle?.trim().slice(0, 120),
  }
}

export function loadLibraryAssets(): LibraryAsset[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(isValidLibraryAsset)
      .map(sanitizeAssetForStorage)
      .sort((a, b) => b.uploadedAt - a.uploadedAt)
  } catch {
    return []
  }
}

function emitLibraryChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(LIBRARY_EVENT))
  }
}

/**
 * Persists library assets with progressive compaction if localStorage hits QuotaExceededError.
 */
export function saveLibraryAssets(assets: LibraryAsset[]): void {
  if (typeof window === 'undefined') return
  const normalized = [...assets]
    .map(sanitizeAssetForStorage)
    .sort((a, b) => b.uploadedAt - a.uploadedAt)
    .slice(0, MAX_LIBRARY_ITEMS)

  const tryWrite = (items: LibraryAsset[]): boolean => {
    try {
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(items))
      return true
    } catch {
      return false
    }
  }

  if (tryWrite(normalized)) return

  // Compaction tier 1: keep thumbnails only for newest 8 images and clamp extracted text
  let keptThumbs = 0
  const tier1 = normalized.map((item) => {
    const keepThumb = Boolean(item.thumbnailDataUrl) && keptThumbs < 8
    if (keepThumb) keptThumbs += 1
    return {
      ...item,
      thumbnailDataUrl: keepThumb ? item.thumbnailDataUrl : undefined,
      extractedText: item.extractedText?.slice(0, 3000),
    }
  })
  if (tryWrite(tier1)) return

  // Compaction tier 2: metadata and compact excerpts only, capped to 20 newest items
  const tier2 = normalized.slice(0, 20).map((item) => ({
    ...item,
    thumbnailDataUrl: undefined,
    extractedText: undefined,
  }))
  tryWrite(tier2)
}

export function addLibraryAssets(
  attachments: readonly PendingAttachment[],
  meta?: { sessionId?: string; sessionTitle?: string },
): void {
  if (attachments.length === 0) return
  const existing = loadLibraryAssets()
  const now = Date.now()

  const additions: LibraryAsset[] = attachments.map((att, idx) => ({
    id: att.id,
    name: sanitizeAttachmentName(att.name),
    size: att.size,
    mimeType: att.mimeType,
    kind: att.kind,
    uploadedAt: now + idx,
    thumbnailDataUrl: isSafeImagePreviewSrc(att.thumbnailDataUrl)
      ? att.thumbnailDataUrl
      : undefined,
    previewExcerpt: att.previewExcerpt,
    extractedText: att.extractedText?.slice(0, MAX_LIBRARY_EXTRACTED_CHARS),
    sessionId: meta?.sessionId,
    sessionTitle: meta?.sessionTitle,
  }))

  const additionIds = new Set(additions.map((a) => a.id))
  const merged = [
    ...additions,
    ...existing.filter((item) => !additionIds.has(item.id)),
  ]
  saveLibraryAssets(merged)
  emitLibraryChange()
}

export function removeLibraryAsset(id: string): void {
  const existing = loadLibraryAssets()
  saveLibraryAssets(existing.filter((item) => item.id !== id))
  emitLibraryChange()
}

export function findLibraryAssetById(id: string): LibraryAsset | null {
  return loadLibraryAssets().find((item) => item.id === id) ?? null
}

export function queueLibraryAssetForChat(id: string): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(LIBRARY_USE_IN_CHAT_KEY, id)
  } catch {
    // Ignore sessionStorage errors
  }
}

export function consumeQueuedLibraryAsset(): LibraryAsset | null {
  if (typeof window === 'undefined') return null
  try {
    const id = window.sessionStorage.getItem(LIBRARY_USE_IN_CHAT_KEY)
    if (!id) return null
    window.sessionStorage.removeItem(LIBRARY_USE_IN_CHAT_KEY)
    return findLibraryAssetById(id)
  } catch {
    return null
  }
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  if (!isSafeImagePreviewSrc(dataUrl) || !dataUrl.startsWith('data:')) {
    return null
  }
  try {
    const commaIdx = dataUrl.indexOf(',')
    if (commaIdx === -1) return null
    const header = dataUrl.slice(5, commaIdx)
    const mimeType = header.split(';')[0] || 'image/jpeg'
    const base64 = dataUrl.slice(commaIdx + 1)
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: mimeType })
  } catch {
    return null
  }
}

/**
 * Converts a saved LibraryAsset back into a PendingAttachment ready for the workspace composer.
 */
export function libraryAssetToPendingAttachment(
  asset: LibraryAsset,
): PendingAttachment {
  let previewUrl: string | undefined
  let inlineData: { mimeType: string; data: string } | undefined

  if (
    asset.kind === 'image' &&
    asset.thumbnailDataUrl &&
    isSafeImagePreviewSrc(asset.thumbnailDataUrl) &&
    asset.thumbnailDataUrl.startsWith('data:')
  ) {
    const commaIdx = asset.thumbnailDataUrl.indexOf(',')
    if (commaIdx !== -1) {
      const mimeType =
        asset.thumbnailDataUrl.slice(5, commaIdx).split(';')[0] ||
        asset.mimeType
      const data = asset.thumbnailDataUrl.slice(commaIdx + 1)
      inlineData = { mimeType, data }
    }
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blob = dataUrlToBlob(asset.thumbnailDataUrl)
      if (blob) {
        previewUrl = URL.createObjectURL(blob)
      }
    }
  }

  return {
    id: asset.id,
    name: sanitizeAttachmentName(asset.name),
    size: asset.size,
    mimeType: asset.mimeType,
    kind: asset.kind,
    previewUrl,
    thumbnailDataUrl: asset.thumbnailDataUrl,
    previewExcerpt: asset.previewExcerpt,
    inlineData,
    extractedText: asset.extractedText,
  }
}

/* -------------------------------------------------------------------------- */
/* Reactive SSR-safe store hook                                               */
/* -------------------------------------------------------------------------- */

const SERVER_LIBRARY: LibraryAsset[] = []
let cachedRawLibrary: string | null | undefined = undefined
let cachedLibrary: LibraryAsset[] = SERVER_LIBRARY

function getClientLibrarySnapshot(): LibraryAsset[] {
  if (typeof window === 'undefined') return SERVER_LIBRARY
  let raw: string | null
  try {
    raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY)
  } catch {
    return SERVER_LIBRARY
  }
  if (raw !== cachedRawLibrary) {
    cachedRawLibrary = raw
    cachedLibrary = loadLibraryAssets()
  }
  return cachedLibrary
}

function subscribeLibrary(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LIBRARY_STORAGE_KEY) {
      onChange()
    }
  }
  window.addEventListener(LIBRARY_EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(LIBRARY_EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

export function useWorkspaceLibrary(): LibraryAsset[] {
  return useSyncExternalStore(
    subscribeLibrary,
    getClientLibrarySnapshot,
    () => SERVER_LIBRARY,
  )
}
