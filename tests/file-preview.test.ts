import { describe, expect, it } from 'vitest'
import {
  detectPreviewMime,
  fileExtension,
  filePreviewDetails,
  isPrivateMediaUrl,
  previewKind,
  safeFileUrl,
  validatePreviewBlob,
  withQuoteAttachmentDownload,
} from '../app/utils/filePreview'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2])
const pdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n')

describe('safe uploaded-file preview classification', () => {
  it('recognizes raster images and PDFs but leaves print-only formats as downloads', () => {
    expect(fileExtension('Artwork-V1.JPG?download=1')).toBe('jpg')
    expect(previewKind('artwork-v1.pdf')).toBe('pdf')
    expect(previewKind('artwork-v1.jpg')).toBe('image')
    expect(previewKind('photo', '', 'image/webp')).toBe('image')
    expect(previewKind('artwork.ai')).toBe('other')
    expect(previewKind('artwork.ai', '', 'application/pdf')).toBe('other')
    expect(previewKind('artwork.eps')).toBe('other')
    expect(previewKind('artwork.tiff')).toBe('other')
    expect(previewKind('vector.svg')).toBe('other')
    expect(previewKind('artwork.constructor')).toBe('other')
  })

  it('rejects script and protocol-relative URLs', () => {
    expect(safeFileUrl('/api/job-files/4/download/')).toBe('/api/job-files/4/download/')
    expect(safeFileUrl('https://api.printy.ke/media/avatars/me.png')).toContain('https://api.printy.ke/')
    for (const value of ['javascript:alert(1)', 'data:text/html,x', 'blob:https://example.test/id', '//evil.test/x', '/\\evil.test/x']) {
      expect(safeFileUrl(value)).toBe('')
    }
  })

  it('normalizes job and quote attachment shapes and derives old quote URLs', () => {
    const job = filePreviewDetails({ original_filename: 'artwork-v1.jpg', download_url: '/api/job-files/8/download/' })
    expect(job).toMatchObject({ name: 'artwork-v1.jpg', kind: 'image', url: '/api/job-files/8/download/' })
    const quote = filePreviewDetails(withQuoteAttachmentDownload({ id: 12, name: 'brief.pdf', file_url: '/media/quote_requests/brief.pdf' }))
    expect(quote.downloadUrl).toBe('/api/quote-request-attachments/12/download/')
    expect(quote.kind).toBe('pdf')
    expect(withQuoteAttachmentDownload({ id: 12, download_url: '/api/job-files/12/download/' }).download_url).toBe('/api/job-files/12/download/')
    const privateFile = filePreviewDetails({ id: 14, name: 'old.pdf', file_url: '/media/quotes/old.pdf' })
    expect(privateFile.url).toBe('')
    expect(privateFile.downloadUrl).toBe('')
    expect(filePreviewDetails({ name: 'quote', url: '/api/quotes/14/' }).url).toBe('/api/quotes/14/')
    expect(isPrivateMediaUrl('/media/quote_requests/art.pdf')).toBe(true)
    expect(isPrivateMediaUrl('/media/%71uote_requests/art.pdf')).toBe(true)
    expect(isPrivateMediaUrl('/media/quote_requests%2Fart.pdf')).toBe(true)
    expect(isPrivateMediaUrl('/api/quote-request-attachments/14/download/')).toBe(false)
    expect(withQuoteAttachmentDownload({ id: true, file_url: '/media/quote_requests/art.pdf' }).download_url).toBeUndefined()
    expect(withQuoteAttachmentDownload({ id: 12, file_url: '/media/%71uote_requests%2Fart.pdf' }).download_url).toBe('/api/quote-request-attachments/12/download/')
    expect(withQuoteAttachmentDownload({ id: 12, download_url: 'javascript:alert(1)', file_url: '/media/quote_requests/art.pdf' }).download_url).toBe('/api/quote-request-attachments/12/download/')
    expect(withQuoteAttachmentDownload({ id: 12, file_url: '/api/other/quote_requests/art.pdf' }).download_url).toBeUndefined()
  })

  it('checks file signatures instead of trusting a renamed upload', async () => {
    expect(detectPreviewMime(png)).toBe('image/png')
    expect(detectPreviewMime(pdf)).toBe('application/pdf')
    await expect(validatePreviewBlob(new Blob([png], { type: 'image/png' }), 'image')).resolves.toBe('image/png')
    await expect(validatePreviewBlob(new Blob([pdf], { type: 'application/pdf' }), 'pdf')).resolves.toBe('application/pdf')
    await expect(validatePreviewBlob(new Blob(['<html>not an image</html>'], { type: 'image/png' }), 'image')).rejects.toThrow()
    await expect(validatePreviewBlob(new Blob(['<html>not a pdf</html>'], { type: 'application/pdf' }), 'pdf')).rejects.toThrow()
  })
})
