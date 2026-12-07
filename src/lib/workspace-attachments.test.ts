import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  MAX_ATTACHMENT_BYTES,
  getAttachmentBadge,
  isSafeImagePreviewSrc,
  parseAttachmentFile,
  revokeAttachmentPreviewUrl,
  sanitizeAttachmentName,
} from '@/lib/workspace-attachments'

describe('workspace-attachments validation, sanitization and object URL cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sanitizes filenames against path traversal and control characters', () => {
    expect(sanitizeAttachmentName('../../secrets/blast_log.csv')).toBe(
      'blast_log.csv',
    )
    expect(sanitizeAttachmentName('C:\\fakepath\\pit\u0000photo.jpg')).toBe(
      'pitphoto.jpg',
    )
    expect(getAttachmentBadge('report.pdf', 'pdf')).toBe('PDF')
    expect(getAttachmentBadge('assays.xlsx', 'spreadsheet')).toBe('XLSX')
  })

  it('validates safe image preview sources and blocks SVG or javascript schemes', () => {
    expect(isSafeImagePreviewSrc('blob:https://mineiq.app/abc-123')).toBe(true)
    expect(
      isSafeImagePreviewSrc('data:image/png;base64,iVBORw0KGgo='),
    ).toBe(true)
    expect(
      isSafeImagePreviewSrc('data:image/svg+xml;base64,PHN2Zz4='),
    ).toBe(false)
    expect(isSafeImagePreviewSrc('javascript:alert(1)')).toBe(false)
  })

  it('rejects unsupported extensions, MIME mismatches and oversized files', async () => {
    const svgFile = new File(['<svg></svg>'], 'diagram.svg', {
      type: 'image/svg+xml',
    })
    await expect(parseAttachmentFile(svgFile)).rejects.toThrow(
      /Unsupported file format/i,
    )

    const spoofedPng = new File(['<html></html>'], 'photo.png', {
      type: 'text/html',
    })
    await expect(parseAttachmentFile(spoofedPng)).rejects.toThrow(
      /File type mismatch/i,
    )

    const huge = new File(['x'], 'large.csv', { type: 'text/csv' })
    Object.defineProperty(huge, 'size', { value: MAX_ATTACHMENT_BYTES + 1 })
    await expect(parseAttachmentFile(huge)).rejects.toThrow(
      /exceeds the 10 MB/i,
    )
  })

  it('creates and revokes object URLs cleanly for uploaded images', async () => {
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:http://localhost/img-1')
    const revokeSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {})

    const imgFile = new File([new Uint8Array([137, 80, 78, 71])], 'pit.png', {
      type: 'image/png',
    })
    const parsed = await parseAttachmentFile(imgFile)

    expect(createSpy).toHaveBeenCalledTimes(1)
    expect(parsed.kind).toBe('image')
    expect(parsed.previewUrl).toBe('blob:http://localhost/img-1')
    expect(parsed.thumbnailDataUrl).toMatch(/^data:image\/png;base64,/)

    revokeAttachmentPreviewUrl(parsed)
    expect(revokeSpy).toHaveBeenCalledWith('blob:http://localhost/img-1')
  })
})
