export type FilePreviewKind = 'image' | 'pdf' | 'other'

export type FilePreviewDetails = {
  name: string
  url: string
  downloadUrl: string
  mime: string
  kind: FilePreviewKind
  localFile: File | null
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

const IMAGE_MIME_TYPES = new Set(Object.values(IMAGE_EXTENSIONS))
function imageMimeForExtension(extension: string): string {
  return Object.prototype.hasOwnProperty.call(IMAGE_EXTENSIONS, extension) ? IMAGE_EXTENSIONS[extension] || '' : ''
}
const UNSAFE_PREVIEW_TYPES = new Set([
  'application/json',
  'application/xhtml+xml',
  'application/xml',
  'image/svg+xml',
  'text/html',
  'text/plain',
  'text/xml',
])

/** Return a lowercase extension without its query string or fragment. */
export function fileExtension(value?: string | null): string {
  const path = String(value || '').split(/[?#]/, 1)[0] || ''
  return path.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || ''
}

/** A useful filename fallback for file APIs that only return a URL. */
export function fileNameFromUrl(value?: string | null): string {
  const path = (String(value || '').split(/[?#]/, 1)[0] || '').replace(/\/+$/, '')
  const part = path.split('/').pop() || ''
  if (!part || ['download', 'preview'].includes(part.toLowerCase())) return ''
  try { return decodeURIComponent(part) } catch { return part }
}

function normalizedMime(value?: string | null): string {
  const mime = (String(value || '').split(';', 1)[0] || '').trim().toLowerCase()
  return mime === 'image/jpg' ? 'image/jpeg' : mime
}

/** Only browser-safe raster images and PDFs get an inline preview. */
export function previewKind(name?: string | null, url?: string | null, mime?: string | null): FilePreviewKind {
  const extension = fileExtension(name) || fileExtension(url)
  const contentType = normalizedMime(mime)
  // An explicit print-only extension must not become a PDF preview merely
  // because a modern AI/EPS file was labelled with a PDF MIME type.
  if (extension) {
    if (extension === 'pdf') return 'pdf'
    if (imageMimeForExtension(extension)) return 'image'
    return 'other'
  }
  if (contentType === 'application/pdf') return 'pdf'
  if (IMAGE_MIME_TYPES.has(contentType)) return 'image'
  return 'other'
}

/** Blob URLs need an explicit safe MIME type even when the server says attachment. */
export function previewMimeType(kind: FilePreviewKind, name?: string | null, url?: string | null, mime?: string | null): string {
  if (kind === 'pdf') return 'application/pdf'
  if (kind !== 'image') return ''
  const contentType = normalizedMime(mime)
  if (IMAGE_MIME_TYPES.has(contentType)) return contentType
  return imageMimeForExtension(fileExtension(name) || fileExtension(url))
}

/**
 * Reject script, data, blob and protocol-relative URLs before they reach a
 * link or an authenticated fetch. Relative backend paths are kept relative.
 */
export function safeFileUrl(value?: string | null): string {
  const url = String(value || '').trim()
  if (!url || /[\u0000-\u001f\u007f]/.test(url) || url.includes('\\')) return ''
  if (url.startsWith('/') && !url.startsWith('//')) return url
  try {
    const parsed = new URL(url)
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

/** The response types which must never be rendered as an uploaded file. */
export function safePreviewResponseType(value?: string | null): boolean {
  const type = normalizedMime(value)
  if (!type) return true
  if (UNSAFE_PREVIEW_TYPES.has(type)) return false
  if (type.startsWith('image/')) return IMAGE_MIME_TYPES.has(type)
  return true
}

const PRIVATE_MEDIA_PREFIXES = ['quote_requests/', 'managed_jobs/', 'quotes/', 'quote_item_attachments/', 'pending_artwork/']

function decodedMediaPath(path: string): string {
  let decoded = path
  // Decode once for normal URL encoding and once more for doubly encoded
  // paths; either form must not bypass the private-media policy.
  for (let pass = 0; pass < 2; pass += 1) {
    try {
      const next = decodeURIComponent(decoded)
      if (next === decoded) break
      decoded = next
    } catch {
      break
    }
  }
  return decoded.toLowerCase()
}

function mediaPath(value: string): string {
  try {
    return decodedMediaPath(new URL(value, 'https://printy.local').pathname)
  } catch {
    return decodedMediaPath(value)
  }
}

/** Private storage paths must go through their authorized download endpoint. */
export function isPrivateMediaUrl(value?: string | null): boolean {
  const raw = String(value || '')
  if (!raw) return false
  const path = mediaPath(raw)
  const isMediaPath = path.includes('/media/') || !path.startsWith('/api/')
  return isMediaPath && PRIVATE_MEDIA_PREFIXES.some(prefix => path.includes(`/${prefix}`) || path.startsWith(prefix))
}

function recordOf(file: any): Record<string, any> {
  if (!file) return {}
  if (typeof file === 'string') return { url: file }
  return typeof file === 'object' ? file : {}
}

function isLocalFile(file: any): file is File {
  return typeof File !== 'undefined' && file instanceof File
}

/**
 * Normalize the different attachment shapes returned by jobs, quotes and chat.
 * A File is also accepted for the local selected-upload preview.
 */
export function filePreviewDetails(
  file?: any,
  overrides: { name?: string; url?: string; downloadUrl?: string; mime?: string } = {},
): FilePreviewDetails {
  const outerLocalFile = isLocalFile(file) ? file : null
  const record = outerLocalFile ? {} : recordOf(file)
  const localFile = outerLocalFile || (isLocalFile(record.file) ? record.file : null)
  const sourceCandidate = String(overrides.url || record.download_url || record.url || record.file_url
    || (typeof record.file === 'string' ? record.file : '') || '')
  const explicitDownload = String(overrides.downloadUrl || record.download_url || '')
  const downloadCandidate = String(overrides.downloadUrl || record.download_url || record.url
    || record.file_url || (typeof record.file === 'string' ? record.file : '') || sourceCandidate)
  const name = String(overrides.name || record.original_filename || record.filename
    || record.file_name || record.name || localFile?.name || fileNameFromUrl(sourceCandidate) || 'Attached file')
  // Never turn a private /media/ storage path into a public preview/download
  // link. An authenticated download_url wins when one is available.
  const url = isPrivateMediaUrl(sourceCandidate)
    ? explicitDownload && !isPrivateMediaUrl(explicitDownload) ? explicitDownload : ''
    : sourceCandidate
  const downloadUrl = isPrivateMediaUrl(downloadCandidate)
    ? !isPrivateMediaUrl(url) ? url : ''
    : downloadCandidate || url
  const mime = String(overrides.mime || record.content_type || record.mime_type || record.mime
    || localFile?.type || '')
  return {
    name,
    url,
    downloadUrl,
    mime,
    kind: previewKind(name, url || sourceCandidate, mime),
    localFile,
  }
}

/**
 * Some older admin/quote projections expose only /media/quote_requests/... .
 * That known private path has a deterministic authenticated download route;
 * unrelated attachment models are left untouched rather than guessed.
 */
export function withQuoteAttachmentDownload(file: any): any {
  if (!file || typeof file !== 'object') return file
  const existingDownload = String(file.download_url || '')
  if (existingDownload && safeFileUrl(existingDownload) && !isPrivateMediaUrl(existingDownload)) return file
  const rawUrl = String(file.file_url || file.url || (typeof file.file === 'string' ? file.file : '') || existingDownload)
  // Do not guess a route for deprecated QuoteAttachment rows: their IDs belong
  // to a different model. Only the known private quote-request path is safe to
  // translate into its authenticated download endpoint.
  if (!isPrivateMediaUrl(rawUrl) || !mediaPath(rawUrl).includes('quote_requests/')) return file
  const rawId = String(file.id ?? '')
  if (!/^[1-9]\d*$/.test(rawId)) return file
  const id = Number(rawId)
  if (!Number.isSafeInteger(id)) return file
  return { ...file, download_url: `/api/quote-request-attachments/${id}/download/` }
}

/** Detect the safe raster/PDF signatures before creating an inline blob URL. */
export function detectPreviewMime(bytes: Uint8Array): string {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end))
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif'
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (bytes.length >= 2 && ascii(0, 2) === 'BM') return 'image/bmp'
  if (bytes.length >= 12 && ascii(4, 8) === 'ftyp' && /^(avif|avis)$/.test(ascii(8, 12))) return 'image/avif'
  const head = ascii(0, Math.min(bytes.length, 1024))
  return head.startsWith('%PDF-') ? 'application/pdf' : ''
}

async function readBlobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
  // FileReader keeps the byte check available in older browsers and test DOMs.
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(new Error('The file contents could not be read.'))
      reader.readAsArrayBuffer(blob)
    })
  }
  throw new Error('This browser cannot validate the file preview.')
}

/** Validate bytes as well as metadata; a renamed HTML/SVG file is not a preview. */
export async function validatePreviewBlob(blob: Blob, kind: FilePreviewKind): Promise<string> {
  if (!blob.size || !safePreviewResponseType(blob.type)) throw new Error('The file response is not safe to preview.')
  if (typeof blob.slice !== 'function') throw new Error('This browser cannot validate the file preview.')
  const head = blob.slice(0, 1024)
  const detected = detectPreviewMime(new Uint8Array(await readBlobBytes(head)))
  if (kind === 'pdf' && detected !== 'application/pdf') throw new Error('The PDF contents could not be verified.')
  if (kind === 'image' && (!detected.startsWith('image/') || !IMAGE_MIME_TYPES.has(detected))) {
    throw new Error('The image contents could not be verified.')
  }
  return detected
}

/** Download a local selected file without navigating away from the upload form. */
export function downloadLocalFile(file: File, name = file.name) {
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name || 'download'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
