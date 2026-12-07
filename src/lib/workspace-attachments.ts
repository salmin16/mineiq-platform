import { parseCsv } from '@/lib/dataset'
import {
  createId,
  type AttachmentKind,
  type ChatAttachmentMeta,
} from '@/lib/workspace-sessions'

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024 // 10 MB per file
export const MAX_ATTACHMENTS = 5

export const ACCEPTED_FILE_INPUT =
  '.png,.jpg,.jpeg,.webp,.pdf,.docx,.doc,.xlsx,.xls,.csv,.txt,.md'

const ACCEPTED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'pdf',
  'docx',
  'doc',
  'xlsx',
  'xls',
  'csv',
  'txt',
  'md',
])

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

const ALLOWED_MIME_BY_EXT: Record<string, readonly string[]> = {
  png: ['image/png'],
  jpg: ['image/jpeg', 'image/jpg'],
  jpeg: ['image/jpeg', 'image/jpg'],
  webp: ['image/webp'],
  pdf: ['application/pdf', 'application/octet-stream'],
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'application/octet-stream',
  ],
  doc: ['application/msword', 'application/octet-stream'],
  xlsx: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'application/octet-stream',
  ],
  xls: ['application/vnd.ms-excel', 'application/octet-stream'],
  csv: [
    'text/csv',
    'application/csv',
    'text/plain',
    'application/vnd.ms-excel',
    'application/octet-stream',
  ],
  txt: ['text/plain', 'application/octet-stream'],
  md: ['text/markdown', 'text/x-markdown', 'text/plain', 'application/octet-stream'],
}

const MAX_EXTRACTED_CHARS = 30000
const MAX_TABLE_ROWS = 150
const MAX_SHEETS = 5
const MAX_DIRECT_THUMBNAIL_BASE64_CHARS = 360_000

const SAFE_IMAGE_DATA_URL_RE =
  /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

export interface PendingAttachment {
  id: string
  name: string
  size: number
  mimeType: string
  kind: AttachmentKind
  previewUrl?: string
  thumbnailDataUrl?: string
  previewExcerpt?: string
  inlineData?: { mimeType: string; data: string }
  extractedText?: string
}

export interface AttachmentPayload {
  name: string
  mimeType: string
  inlineData?: { mimeType: string; data: string }
  extractedText?: string
}

export function sanitizeAttachmentName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? rawName
  const withoutControls = Array.from(base)
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 32 && code !== 127
    })
    .join('')
  const cleaned = withoutControls
    .replace(/\.\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
  return cleaned || 'untitled-file'
}

export function isSafeImagePreviewSrc(src: string | undefined): src is string {
  if (!src) return false
  if (src.startsWith('blob:')) return true
  return SAFE_IMAGE_DATA_URL_RE.test(src)
}

export function getAttachmentBadge(
  filename: string,
  kind: AttachmentKind,
): string {
  const ext = getExtension(filename)
  if (ext && ACCEPTED_EXTENSIONS.has(ext)) {
    return ext.toUpperCase()
  }
  switch (kind) {
    case 'image':
      return 'IMG'
    case 'pdf':
      return 'PDF'
    case 'spreadsheet':
      return 'SHEET'
    case 'document':
      return 'DOC'
    case 'text':
      return 'TXT'
  }
}

export function revokeAttachmentPreviewUrl(
  attachment: Pick<PendingAttachment, 'previewUrl'>,
): void {
  if (
    attachment.previewUrl &&
    attachment.previewUrl.startsWith('blob:') &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    try {
      URL.revokeObjectURL(attachment.previewUrl)
    } catch {
      // Ignore revoke errors
    }
  }
}

export function revokeAllAttachmentPreviewUrls(
  attachments: ReadonlyArray<Pick<PendingAttachment, 'previewUrl'>>,
): void {
  for (const item of attachments) {
    revokeAttachmentPreviewUrl(item)
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function isExplicitImageRequest(prompt: string): boolean {
  const clean = prompt.trim()
  if (!clean) return false
  return /\b(generate|create|draw|render|illustrate|design|sketch|produce|make)\s+(an?\s+)?([\w-]+\s+){0,4}(image|diagram|schematic|cross[- ]?section|illustration|visual|flowchart|blueprint|infographic|picture|figure)\b/i.test(
    clean,
  )
}

function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.')
  return parts.length > 1 ? parts[parts.length - 1] : ''
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

function escapeCell(value: unknown): string {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
}

function rowsToMarkdownTable(rows: unknown[][]): string {
  const nonEmpty = rows.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== ''),
  )
  if (nonEmpty.length === 0) return ''

  const colCount = Math.min(
    24,
    Math.max(...nonEmpty.map((r) => r.length), 1),
  )
  const header = Array.from({ length: colCount }, (_, i) =>
    escapeCell(nonEmpty[0][i] || `Column ${i + 1}`),
  )
  const bodyRows = nonEmpty.slice(1, MAX_TABLE_ROWS + 1)

  const lines: string[] = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ]

  for (const row of bodyRows) {
    const cells = Array.from({ length: colCount }, (_, i) => escapeCell(row[i]))
    lines.push(`| ${cells.join(' | ')} |`)
  }

  if (nonEmpty.length - 1 > MAX_TABLE_ROWS) {
    lines.push(
      `\n*(Showing first ${MAX_TABLE_ROWS} of ${nonEmpty.length - 1} data rows)*`,
    )
  }

  return lines.join('\n')
}

function clampExtractedText(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= MAX_EXTRACTED_CHARS) return trimmed
  return `${trimmed.slice(0, MAX_EXTRACTED_CHARS)}\n\n[Truncated at ${MAX_EXTRACTED_CHARS.toLocaleString()} characters]`
}

function buildTextExcerpt(raw: string): string {
  const clean = raw
    .replace(/[#|`*_>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean.slice(0, 96)
}

function extractLegacyDocText(buffer: ArrayBuffer): string {
  const decoder = new TextDecoder('utf-8', { fatal: false })
  const raw = decoder.decode(buffer)
  const readableRuns = raw.match(/[\x20-\x7E]{6,}/g) ?? []
  const joined = readableRuns
    .filter((segment) => !/^[A-Za-z0-9+/=]{24,}$/.test(segment))
    .join('\n')
  return clampExtractedText(
    joined ||
      'Legacy binary .doc file attached. Re-save as .docx for highest-fidelity text extraction.',
  )
}

async function createCompactImageThumbnail(
  previewUrl: string | undefined,
  mimeType: string,
  base64Data: string,
): Promise<string | undefined> {
  const safeMime =
    mimeType === 'image/png' ||
    mimeType === 'image/jpeg' ||
    mimeType === 'image/webp'
      ? mimeType
      : 'image/jpeg'

  if (base64Data.length <= MAX_DIRECT_THUMBNAIL_BASE64_CHARS) {
    const direct = `data:${safeMime};base64,${base64Data}`
    return isSafeImagePreviewSrc(direct) ? direct : undefined
  }

  if (
    !previewUrl ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return undefined
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Image load failed'))
      el.src = previewUrl
    })
    const maxDim = 280
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1))
    const width = Math.max(1, Math.round((img.width || maxDim) * scale))
    const height = Math.max(1, Math.round((img.height || maxDim) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.drawImage(img, 0, 0, width, height)
    const compressed = canvas.toDataURL('image/jpeg', 0.78)
    return isSafeImagePreviewSrc(compressed) ? compressed : undefined
  } catch {
    return undefined
  }
}

function validateMimeForExtension(
  ext: string,
  rawMime: string,
  safeName: string,
): void {
  const mime = rawMime.trim().toLowerCase()
  if (!mime) return
  const allowed = ALLOWED_MIME_BY_EXT[ext]
  if (!allowed || !allowed.includes(mime)) {
    throw new Error(
      `File type mismatch for “${safeName}” (${mime}). Please upload a valid ${ext.toUpperCase()} file.`,
    )
  }
}

export async function parseAttachmentFile(
  file: File,
): Promise<PendingAttachment> {
  const safeName = sanitizeAttachmentName(file.name)
  const ext = getExtension(safeName)
  if (!ACCEPTED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file format “${safeName}”. Supported formats: PNG, JPG, WEBP, PDF, DOCX, DOC, XLSX, XLS, CSV, TXT and MD.`,
    )
  }

  validateMimeForExtension(ext, file.type || '', safeName)

  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `“${safeName}” (${formatFileSize(file.size)}) exceeds the 10 MB per-file limit. Compress or split the file and try again.`,
    )
  }

  const id = createId()

  // Images -> object URL for instant preview + base64 inlineData + compact thumbnail for thread history
  if (ext in IMAGE_MIME_BY_EXT) {
    const mimeType = IMAGE_MIME_BY_EXT[ext]
    const previewUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : undefined
    const buffer = await file.arrayBuffer()
    const base64Data = arrayBufferToBase64(buffer)
    const thumbnailDataUrl = await createCompactImageThumbnail(
      previewUrl,
      mimeType,
      base64Data,
    )
    return {
      id,
      name: safeName,
      size: file.size,
      mimeType,
      kind: 'image',
      previewUrl,
      thumbnailDataUrl,
      inlineData: {
        mimeType,
        data: base64Data,
      },
    }
  }

  // PDF -> base64 inlineData
  if (ext === 'pdf') {
    const buffer = await file.arrayBuffer()
    return {
      id,
      name: safeName,
      size: file.size,
      mimeType: 'application/pdf',
      kind: 'pdf',
      previewExcerpt: 'PDF document ready for analysis',
      inlineData: {
        mimeType: 'application/pdf',
        data: arrayBufferToBase64(buffer),
      },
    }
  }

  // CSV -> clean markdown table
  if (ext === 'csv') {
    const text = await file.text()
    const parsed = parseCsv(text)
    const tableMarkdown =
      parsed.headers.length > 0
        ? rowsToMarkdownTable([parsed.headers, ...parsed.rows])
        : text
    return {
      id,
      name: safeName,
      size: file.size,
      mimeType: 'text/csv',
      kind: 'spreadsheet',
      previewExcerpt: `${parsed.rows.length} rows and ${parsed.headers.length} columns`,
      extractedText: clampExtractedText(
        `CSV summary (${parsed.rows.length} rows, ${parsed.headers.length} columns):\n\n${tableMarkdown}`,
      ),
    }
  }

  // Excel (.xlsx / .xls) -> dynamic SheetJS extraction
  if (ext === 'xlsx' || ext === 'xls') {
    const XLSX = await import('xlsx')
    const buffer = await file.arrayBuffer()
    const workbook = XLSX.read(buffer, { type: 'array' })
    const sheetNames = workbook.SheetNames.slice(0, MAX_SHEETS)
    const sections: string[] = []

    for (const sheetName of sheetNames) {
      const sheet = workbook.Sheets[sheetName]
      if (!sheet) continue
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
      })
      const mdTable = rowsToMarkdownTable(rows)
      if (mdTable) {
        sections.push(`### Sheet: ${sheetName}\n\n${mdTable}`)
      }
    }

    if (workbook.SheetNames.length > MAX_SHEETS) {
      sections.push(
        `*(Additional sheets omitted: ${workbook.SheetNames.slice(MAX_SHEETS).join(', ')})*`,
      )
    }

    return {
      id,
      name: safeName,
      size: file.size,
      mimeType:
        ext === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/vnd.ms-excel',
      kind: 'spreadsheet',
      previewExcerpt:
        sheetNames.length > 0
          ? `${sheetNames.length} sheet${sheetNames.length === 1 ? '' : 's'}: ${sheetNames.slice(0, 2).join(', ')}`
          : 'Spreadsheet workbook',
      extractedText: clampExtractedText(
        sections.join('\n\n') || 'Spreadsheet contained no readable cells.',
      ),
    }
  }

  // Word (.docx) -> dynamic Mammoth text extraction
  if (ext === 'docx') {
    const mammoth = await import('mammoth')
    const buffer = await file.arrayBuffer()
    const result = await mammoth.extractRawText({ arrayBuffer: buffer })
    const extracted = result.value || 'Document contained no extractable text.'
    return {
      id,
      name: safeName,
      size: file.size,
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      kind: 'document',
      previewExcerpt: buildTextExcerpt(extracted) || 'Word document',
      extractedText: clampExtractedText(extracted),
    }
  }

  // Legacy Word (.doc)
  if (ext === 'doc') {
    const buffer = await file.arrayBuffer()
    const extracted = extractLegacyDocText(buffer)
    return {
      id,
      name: safeName,
      size: file.size,
      mimeType: 'application/msword',
      kind: 'document',
      previewExcerpt: buildTextExcerpt(extracted) || 'Word document',
      extractedText: extracted,
    }
  }

  // Plain text / Markdown (.txt / .md)
  const text = await file.text()
  return {
    id,
    name: safeName,
    size: file.size,
    mimeType: ext === 'md' ? 'text/markdown' : 'text/plain',
    kind: 'text',
    previewExcerpt:
      buildTextExcerpt(text) ||
      (ext === 'md' ? 'Markdown document' : 'Text document'),
    extractedText: clampExtractedText(text),
  }
}

export function toAttachmentMeta(
  attachment: PendingAttachment,
): ChatAttachmentMeta {
  return {
    id: attachment.id,
    name: attachment.name,
    size: attachment.size,
    mimeType: attachment.mimeType,
    kind: attachment.kind,
    thumbnailDataUrl: attachment.thumbnailDataUrl,
    previewExcerpt: attachment.previewExcerpt,
  }
}

export function toAttachmentPayload(
  attachment: PendingAttachment,
): AttachmentPayload {
  return {
    name: attachment.name,
    mimeType: attachment.mimeType,
    inlineData: attachment.inlineData,
    extractedText: attachment.extractedText,
  }
}
