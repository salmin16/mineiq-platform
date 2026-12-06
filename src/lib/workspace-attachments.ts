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

const MAX_EXTRACTED_CHARS = 30000
const MAX_TABLE_ROWS = 150
const MAX_SHEETS = 5

export interface PendingAttachment {
  id: string
  name: string
  size: number
  mimeType: string
  kind: AttachmentKind
  inlineData?: { mimeType: string; data: string }
  extractedText?: string
}

export interface AttachmentPayload {
  name: string
  mimeType: string
  inlineData?: { mimeType: string; data: string }
  extractedText?: string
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

export async function parseAttachmentFile(
  file: File,
): Promise<PendingAttachment> {
  const ext = getExtension(file.name)
  if (!ACCEPTED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file format “${file.name}”. Supported formats: PNG, JPG, WEBP, PDF, DOCX, DOC, XLSX, XLS, CSV, TXT and MD.`,
    )
  }

  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `“${file.name}” (${formatFileSize(file.size)}) exceeds the 10 MB per-file limit. Compress or split the file and try again.`,
    )
  }

  const id = createId()

  // Images -> base64 inlineData
  if (ext in IMAGE_MIME_BY_EXT) {
    const mimeType = file.type || IMAGE_MIME_BY_EXT[ext]
    const buffer = await file.arrayBuffer()
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType,
      kind: 'image',
      inlineData: {
        mimeType,
        data: arrayBufferToBase64(buffer),
      },
    }
  }

  // PDF -> base64 inlineData
  if (ext === 'pdf') {
    const buffer = await file.arrayBuffer()
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: 'application/pdf',
      kind: 'pdf',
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
      name: file.name,
      size: file.size,
      mimeType: 'text/csv',
      kind: 'spreadsheet',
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
      name: file.name,
      size: file.size,
      mimeType:
        ext === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/vnd.ms-excel',
      kind: 'spreadsheet',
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
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      kind: 'document',
      extractedText: clampExtractedText(
        result.value || 'Document contained no extractable text.',
      ),
    }
  }

  // Legacy Word (.doc)
  if (ext === 'doc') {
    const buffer = await file.arrayBuffer()
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: 'application/msword',
      kind: 'document',
      extractedText: extractLegacyDocText(buffer),
    }
  }

  // Plain text / Markdown (.txt / .md)
  const text = await file.text()
  return {
    id,
    name: file.name,
    size: file.size,
    mimeType: ext === 'md' ? 'text/markdown' : 'text/plain',
    kind: 'text',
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
