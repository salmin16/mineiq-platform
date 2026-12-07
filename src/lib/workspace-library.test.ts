import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PendingAttachment } from '@/lib/workspace-attachments'
import {
  LIBRARY_STORAGE_KEY,
  LIBRARY_USE_IN_CHAT_KEY,
  addLibraryAssets,
  consumeQueuedLibraryAsset,
  findLibraryAssetById,
  libraryAssetToPendingAttachment,
  loadLibraryAssets,
  queueLibraryAssetForChat,
  removeLibraryAsset,
  saveLibraryAssets,
  type LibraryAsset,
} from '@/lib/workspace-library'

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

describe('workspace-library storage, sanitization and quota compaction', () => {
  beforeEach(() => {
    window.localStorage.removeItem(LIBRARY_STORAGE_KEY)
    window.sessionStorage.removeItem(LIBRARY_USE_IN_CHAT_KEY)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(LIBRARY_STORAGE_KEY)
    window.sessionStorage.removeItem(LIBRARY_USE_IN_CHAT_KEY)
  })

  it('persists uploaded attachments, sanitizes unsafe names/URLs and supports removal', () => {
    const attachments: PendingAttachment[] = [
      {
        id: 'img-1',
        name: '../../pit<script>alert(1)</script>.png',
        size: 2048,
        mimeType: 'image/png',
        kind: 'image',
        thumbnailDataUrl: TINY_PNG_DATA_URL,
      },
      {
        id: 'doc-1',
        name: 'blast_log.csv',
        size: 1024,
        mimeType: 'text/csv',
        kind: 'spreadsheet',
        previewExcerpt: 'Hole,Burden,Spacing',
        extractedText: 'Hole,Burden,Spacing\nH1,3.2,3.8',
      },
      {
        id: 'bad-thumb',
        name: 'sketch.jpg',
        size: 512,
        mimeType: 'image/jpeg',
        kind: 'image',
        thumbnailDataUrl: 'javascript:alert(1)',
      },
    ]

    addLibraryAssets(attachments, {
      sessionId: 'sess-1',
      sessionTitle: 'Pit Bench Audit',
    })

    const loaded = loadLibraryAssets()
    expect(loaded).toHaveLength(3)

    const img = findLibraryAssetById('img-1')
    expect(img).not.toBeNull()
    expect(img?.name).not.toContain('..')
    expect(img?.name).not.toContain('<')
    expect(img?.thumbnailDataUrl).toBe(TINY_PNG_DATA_URL)
    expect(img?.sessionTitle).toBe('Pit Bench Audit')

    const badThumb = findLibraryAssetById('bad-thumb')
    expect(badThumb?.thumbnailDataUrl).toBeUndefined()

    const doc = findLibraryAssetById('doc-1')
    expect(doc?.extractedText).toContain('H1,3.2,3.8')

    removeLibraryAsset('bad-thumb')
    expect(loadLibraryAssets()).toHaveLength(2)
    expect(findLibraryAssetById('bad-thumb')).toBeNull()
  })

  it('compacts stored payloads when localStorage throws QuotaExceededError', () => {
    const assets: LibraryAsset[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `asset-${idx}`,
      name: `photo-${idx}.png`,
      size: 4096,
      mimeType: 'image/png',
      kind: 'image',
      uploadedAt: 1_700_000_000_000 + idx,
      thumbnailDataUrl: TINY_PNG_DATA_URL,
      extractedText: 'x'.repeat(5000),
    }))

    const realSetItem = Storage.prototype.setItem
    let attempts = 0
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === LIBRARY_STORAGE_KEY && attempts === 0) {
        attempts += 1
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      attempts += 1
      return realSetItem.call(this, key, value)
    })

    saveLibraryAssets(assets)
    expect(attempts).toBe(2)

    const stored = loadLibraryAssets()
    expect(stored).toHaveLength(12)
    // Compaction tier 1 keeps thumbnails for newest 8 images only
    const withThumbs = stored.filter((item) => Boolean(item.thumbnailDataUrl))
    expect(withThumbs).toHaveLength(8)
    expect(stored[0].extractedText?.length).toBeLessThanOrEqual(3000)
  })

  it('queues and consumes a Library asset for reuse in chat with safe blob preview conversion', () => {
    const createUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:https://mineiq.local/reused-image')

    addLibraryAssets([
      {
        id: 'reuse-img',
        name: 'bench_section.png',
        size: 3200,
        mimeType: 'image/png',
        kind: 'image',
        thumbnailDataUrl: TINY_PNG_DATA_URL,
      },
    ])

    queueLibraryAssetForChat('reuse-img')
    const consumed = consumeQueuedLibraryAsset()
    expect(consumed?.id).toBe('reuse-img')
    // Second read returns null (consumed once)
    expect(consumeQueuedLibraryAsset()).toBeNull()

    const pending = libraryAssetToPendingAttachment(consumed!)
    expect(pending.name).toBe('bench_section.png')
    expect(pending.previewUrl).toBe('blob:https://mineiq.local/reused-image')
    expect(pending.inlineData?.mimeType).toBe('image/png')
    expect(pending.inlineData?.data.length).toBeGreaterThan(10)
    expect(createUrlSpy).toHaveBeenCalledTimes(1)
  })
})
