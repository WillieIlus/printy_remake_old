// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MpesaPayment from '../app/components/MpesaPayment.vue'

const api = vi.fn()
let wrapper: VueWrapper | undefined

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  api.mockReset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function stubRuntime() {
  vi.stubGlobal('api', api)
  vi.stubGlobal('errorMessage', (error: Error) => error.message)
  vi.stubGlobal('useAction', () => ({
    busy: ref(false),
    run: async (work: () => Promise<any>) => {
      try { return await work() } catch { return undefined }
    },
  }))
}

describe('managed-job M-Pesa checkout', () => {
  it('uses the job STK endpoint and polls the returned canonical payment row', async () => {
    stubRuntime()
    api.mockImplementation((path: string) => {
      if (path === 'payments/7/') return Promise.resolve({ id: 7, status: 'failed', state: 'failed' })
      if (path === 'managed-jobs/42/payments/mpesa/stk-push/') return Promise.resolve({ payment_id: 99, status: 'pending' })
      if (path === 'payments/99/') return Promise.resolve({ id: 99, status: 'processing', state: 'awaiting_confirmation' })
      return Promise.reject(new Error(`Unexpected request: ${path}`))
    })
    wrapper = mount(MpesaPayment, { props: { paymentId: 7, managedJobId: 42 } })
    await flushPromises()
    expect(api).toHaveBeenCalledWith('payments/7/')

    await wrapper.get('input').setValue('0712 345 678')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(api).toHaveBeenCalledWith('managed-jobs/42/payments/mpesa/stk-push/', {
      method: 'POST', body: { phone_number: '254712345678' },
    })
    expect(api).toHaveBeenCalledWith('payments/99/')
    expect(api).not.toHaveBeenCalledWith('payments/42/')
    expect(wrapper.text()).toContain('Awaiting M-Pesa confirmation')
  })

  it('does not treat a managed-job id as a payment detail id', async () => {
    stubRuntime()
    api.mockResolvedValue({ payment_id: 99, status: 'pending' })
    wrapper = mount(MpesaPayment, { props: { managedJobId: 42 } })
    await wrapper.get('input').setValue('0712345678')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(api).toHaveBeenCalledWith('managed-jobs/42/payments/mpesa/stk-push/', expect.anything())
    expect(api).not.toHaveBeenCalledWith('payments/42/')
  })
})
