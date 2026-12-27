// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ArtworkUpload from '../app/components/ArtworkUpload.vue'

let wrapper: VueWrapper | undefined
const api = vi.fn()

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  api.mockReset()
  vi.unstubAllGlobals()
})

function chooseFile(wrapper: VueWrapper, name = 'proof.pdf') {
  const input = wrapper.get('input[type="file"]')
  const file = new File(['print-ready'], name, { type: 'application/pdf' })
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  return input.trigger('change')
}

describe('managed artwork and proof drafts', () => {
  it('keeps the selected file and note through an ordinary prop refresh', async () => {
    vi.stubGlobal('api', api)
    vi.stubGlobal('errorMessage', (error: Error) => error.message)
    api.mockResolvedValue({ id: 1 })
    wrapper = mount(ArtworkUpload, { props: { jobId: 42, kind: 'proof', showNote: true } })
    await chooseFile(wrapper)
    await wrapper.get('textarea').setValue('Check the bleed')
    await wrapper.setProps({ label: 'Upload proof now' })

    expect(wrapper.get('[data-testid="selected-upload"]').text()).toContain('proof.pdf')
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('Check the bleed')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(api).toHaveBeenCalledWith('managed-jobs/42/files/proofs/', expect.objectContaining({ method: 'POST' }))
    const body = api.mock.calls[0]?.[1].body as FormData
    expect(body.get('file_type')).toBe('proof')
    expect(body.get('note')).toBe('Check the bleed')
    expect(wrapper.find('[data-testid="selected-upload"]').exists()).toBe(false)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('')
  })

  it('retains the draft when the server does not confirm the upload', async () => {
    vi.stubGlobal('api', api)
    vi.stubGlobal('errorMessage', (error: Error) => error.message)
    api.mockRejectedValue(new Error('Upload failed'))
    wrapper = mount(ArtworkUpload, { props: { jobId: 42 } })
    await chooseFile(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="selected-upload"]').text()).toContain('proof.pdf')
    expect(wrapper.get('[role="alert"]').text()).toBe('Upload failed')
  })
})
