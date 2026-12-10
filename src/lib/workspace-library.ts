import { useSyncExternalStore } from 'react'

import { AUTH_EVENT, AUTH_SESSION_STORAGE_KEY, loadAuthSession } from '@/lib/auth'
import {
  isSafeImagePreviewSrc,
  sanitizeAttachmentName,
  type PendingAttachment,
} from '@/lib/workspace-attachments'
import type { AttachmentKind } from '@/lib/workspace-sessions'

export const LIBRARY_STORAGE_KEY = 'mineiq.workspace.library.v1'
export const LIBRARY_STORAGE_PREFIX = 'mineiq.workspace.library.v2.'
export const LIBRARY_USE_IN_CHAT_KEY = 'mineiq.workspace.useInChat.v1'

const LIBRARY_EVENT = 'mineiq:workspace-library'
const MAX_LIBRARY_ITEMS = 40
const MAX_LIBRARY_EXTRACTED_CHARS = 12_000

export function getUserLibraryStorageKey(userId?: string | null): string {
  const clean = userId?.trim()
  return clean ? `${LIBRARY_STORAGE_PREFIX}${clean}` : LIBRARY_STORAGE_KEY
}

function resolveLibraryStorageKey(explicitUserId?: string | null): string {
  if (explicitUserId !== undefined) {
    return getUserLibraryStorageKey(explicitUserId)
  }
  return getUserLibraryStorageKey(loadAuthSession()?.user?.id)
}

export interface LibraryCloudHooks {
  onAdd?: (assets: LibraryAsset[]) => void
  onRemove?: (id: string) => void
}

let libraryCloudHooks: LibraryCloudHooks = {}

export function registerLibraryCloudHooks(hooks: LibraryCloudHooks): void {
  libraryCloudHooks = hooks
}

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

function loadLibraryAssetsFromKey(storageKey: string): LibraryAsset[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(storageKey)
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

export function loadLibraryAssets(userId?: string | null): LibraryAsset[] {
  return loadLibraryAssetsFromKey(resolveLibraryStorageKey(userId))
}

export function loadLegacyV1LibraryAssets(): LibraryAsset[] {
  return loadLibraryAssetsFromKey(LIBRARY_STORAGE_KEY)
}

export function clearLegacyV1LibraryAssets(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(LIBRARY_STORAGE_KEY)
  } catch {
    // Ignore storage errors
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
export function saveLibraryAssets(
  assets: LibraryAsset[],
  userId?: string | null,
): void {
  if (typeof window === 'undefined') return
  const storageKey = resolveLibraryStorageKey(userId)
  const normalized = [...assets]
    .map(sanitizeAssetForStorage)
    .sort((a, b) => b.uploadedAt - a.uploadedAt)
    .slice(0, MAX_LIBRARY_ITEMS)

  const tryWrite = (items: LibraryAsset[]): boolean => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(items))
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

export function clearUserWorkspaceLibraryCache(userId?: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (userId?.trim()) {
      window.localStorage.removeItem(getUserLibraryStorageKey(userId))
    } else {
      window.localStorage.removeItem(resolveLibraryStorageKey())
    }
  } catch {
    // Ignore storage errors
  }
  emitLibraryChange()
}

export function replaceWorkspaceLibraryFromCloud(
  assets: LibraryAsset[],
  userId?: string | null,
): void {
  saveLibraryAssets(assets, userId)
  emitLibraryChange()
}

export function addLibraryAssets(
  attachments: readonly PendingAttachment[],
  meta?: { sessionId?: string; sessionTitle?: string; skipCloudSync?: boolean },
): LibraryAsset[] {
  if (attachments.length === 0) return []
  const existing = loadLibraryAssets()
  const now = Date.now()

  const additions: LibraryAsset[] = attachments.map((att, idx) =>
    sanitizeAssetForStorage({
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
    }),
  )

  const additionIds = new Set(additions.map((a) => a.id))
  const merged = [
    ...additions,
    ...existing.filter((item) => !additionIds.has(item.id)),
  ]
  saveLibraryAssets(merged)
  emitLibraryChange()
  if (!meta?.skipCloudSync) {
    libraryCloudHooks.onAdd?.(additions)
  }
  return additions
}

export function removeLibraryAsset(
  id: string,
  options?: { skipCloudSync?: boolean },
): void {
  const existing = loadLibraryAssets()
  saveLibraryAssets(existing.filter((item) => item.id !== id))
  emitLibraryChange()
  if (!options?.skipCloudSync) {
    libraryCloudHooks.onRemove?.(id)
  }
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
let cachedLibraryKey: string | undefined = undefined
let cachedRawLibrary: string | null | undefined = undefined
let cachedLibrary: LibraryAsset[] = SERVER_LIBRARY

function getClientLibrarySnapshot(): LibraryAsset[] {
  if (typeof window === 'undefined') return SERVER_LIBRARY
  const storageKey = resolveLibraryStorageKey()
  let raw: string | null
  try {
    raw = window.localStorage.getItem(storageKey)
  } catch {
    return SERVER_LIBRARY
  }
  if (storageKey !== cachedLibraryKey || raw !== cachedRawLibrary) {
    cachedLibraryKey = storageKey
    cachedRawLibrary = raw
    cachedLibrary = loadLibraryAssetsFromKey(storageKey)
  }
  return cachedLibrary
}

function subscribeLibrary(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onStorage = (e: StorageEvent) => {
    if (
      e.key === null ||
      e.key === LIBRARY_STORAGE_KEY ||
      e.key.startsWith(LIBRARY_STORAGE_PREFIX) ||
      e.key === AUTH_SESSION_STORAGE_KEY
    ) {
      onChange()
    }
  }
  window.addEventListener(LIBRARY_EVENT, onChange)
  window.addEventListener(AUTH_EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(LIBRARY_EVENT, onChange)
    window.removeEventListener(AUTH_EVENT, onChange)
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
