// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import FilePreviewDialog from '../app/components/FilePreviewDialog.vue'
import FilePreviewLink from '../app/components/FilePreviewLink.vue'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2])
const OriginalURL = URL
let wrapper: VueWrapper | undefined
let states: Map<string, any>
let fetchMock: ReturnType<typeof vi.fn>
let createObjectURL: ReturnType<typeof vi.fn>
let revokeObjectURL: ReturnType<typeof vi.fn>

beforeEach(() => {
  states = new Map()
  fetchMock = vi.fn()
  createObjectURL = vi.fn(() => 'blob:safe-preview')
  revokeObjectURL = vi.fn()
  class PreviewURL extends OriginalURL {
    static createObjectURL = createObjectURL
    static revokeObjectURL = revokeObjectURL
  }
  vi.stubGlobal('URL', PreviewURL)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: '' } }))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('authenticated uploaded-file preview', () => {
  it('fetches with the active role, validates bytes, and keeps a separate download', async () => {
    states.set('activeRole', ref('printer'))
    states.set('storageAccess', ref(true))
    fetchMock.mockResolvedValue({ ok: true, blob: async () => new Blob([png], { type: 'image/png' }) })
    wrapper = mount(FilePreviewDialog, {
      props: { open: true, url: '/api/job-files/8/download/', name: 'artwork-v1.jpg' },
    })
    await flushPromises()
    await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce())

    expect(fetchMock).toHaveBeenCalledWith('/api/job-files/8/download/', expect.objectContaining({
      credentials: 'include',
      redirect: 'error',
      headers: expect.objectContaining({ 'X-Printy-Active-Role': 'printer', 'x-storage-access': '1' }),
    }))
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect((createObjectURL.mock.calls[0]?.[0] as Blob).type).toBe('image/png')
    expect(document.body.querySelector('img')?.getAttribute('src')).toBe('blob:safe-preview')
    expect(document.body.textContent).toContain('Download original')
    expect(document.body.querySelector('a[download]')?.getAttribute('href')).toContain('/api/job-files/8/download/')

    await wrapper.setProps({ open: false })
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:safe-preview')
  })

  it('previews a selected local upload without making a network request', async () => {
    const file = new File([png], 'local.png', { type: 'image/png' })
    wrapper = mount(FilePreviewDialog, { props: { open: true, file, name: file.name } })
    await flushPromises()
    await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce())
    expect(fetchMock).not.toHaveBeenCalled()
    expect((createObjectURL.mock.calls[0]?.[0] as Blob).type).toBe('image/png')
    expect(document.body.querySelector('img')?.getAttribute('src')).toBe('blob:safe-preview')
  })

  it('uses an authorized download URL when the primary media URL is private', async () => {
    fetchMock.mockResolvedValue({ ok: true, blob: async () => new Blob([png], { type: 'image/png' }) })
    wrapper = mount(FilePreviewDialog, {
      props: {
        open: true,
        url: '/media/quote_requests/private.png',
        downloadUrl: '/api/quote-request-attachments/12/download/',
        name: 'private.png',
      },
    })
    await flushPromises()
    await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenCalledWith('/api/quote-request-attachments/12/download/', expect.objectContaining({ credentials: 'include' }))
    expect(document.body.querySelector('img')?.getAttribute('src')).toBe('blob:safe-preview')
    expect(document.body.querySelector('a[download]')?.getAttribute('href')).toContain('/api/quote-request-attachments/12/download/')
  })

  it('does not fetch unsupported print formats and retains the original download', () => {
    wrapper = mount(FilePreviewLink, {
      props: { file: { original_filename: 'artwork.ai', download_url: '/api/job-files/9/download/' } },
    })
    expect(wrapper.text()).toContain('Preview unavailable')
    expect(wrapper.find('button[aria-label^="Preview"]').exists()).toBe(false)
    expect(wrapper.get('a[download]').attributes('href')).toContain('/api/job-files/9/download/')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not unwrap a sandboxed guest download into an inline PDF', async () => {
    const blob = vi.fn(async () => new Blob([new TextEncoder().encode('%PDF-1.7\n')], { type: 'application/pdf' }))
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      blob,
      headers: {
        get: (name: string) => name === 'content-disposition'
          ? 'attachment; filename="artwork.pdf"'
          : name === 'content-security-policy' ? "default-src 'none'; sandbox" : '',
      },
    })
    wrapper = mount(FilePreviewDialog, {
      props: { open: true, url: '/api/calculator/artwork-upload/token/preview/', name: 'artwork.pdf' },
    })
    await flushPromises()
    await flushPromises()
    expect(blob).not.toHaveBeenCalled()
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('available as a download')
    expect(document.body.querySelector('a[download]')).not.toBeNull()
  })

  it('shows a safe error and the download when authorization fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 })
    wrapper = mount(FilePreviewDialog, {
      props: { open: true, url: '/api/job-files/10/download/', name: 'proof.pdf' },
    })
    await flushPromises()
    await flushPromises()
    expect(document.body.textContent).toContain('You do not have access to this file.')
    expect(document.body.querySelector('a[download]')).not.toBeNull()
    expect(createObjectURL).not.toHaveBeenCalled()
  })
})
