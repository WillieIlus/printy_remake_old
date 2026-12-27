import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { sendTypingOverSocket, startLive, useLive, watchLiveChanges } from '../../app/composables/useLive'

type Listener = (...args: any[]) => void

class MockWebSocket {
  static instances: MockWebSocket[] = []
  readonly url: string
  readonly sent: string[] = []
  readyState = 0
  onopen: Listener | null = null
  onmessage: Listener | null = null
  onerror: Listener | null = null
  onclose: Listener | null = null

  constructor(url: string) {
    this.url = url
    MockWebSocket.instances.push(this)
  }
  open() { this.readyState = 1; this.onopen?.({}) }
  message(data: unknown) { this.onmessage?.({ data }) }
  send(data: string) { this.sent.push(data) }
  close(code = 1000) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.onclose?.({ code })
  }
}

const mounted: Array<() => void> = []
const unmounted: Array<() => void> = []
const states = new Map<string, any>()
const documentListeners = new Map<string, Listener>()
const windowListeners = new Map<string, Listener>()
let apiMock: ReturnType<typeof vi.fn>

function mountLive() {
  const live = startLive()
  for (const callback of mounted.splice(0)) callback()
  return live
}

function cleanupLive() {
  for (const callback of unmounted.splice(0)) callback()
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(0)
}

beforeEach(() => {
  vi.useFakeTimers()
  mounted.length = 0
  unmounted.length = 0
  states.clear()
  documentListeners.clear()
  windowListeners.clear()
  MockWebSocket.instances = []
  apiMock = vi.fn(async (path: string) => path === 'me/contacts/'
    ? { contacts: {} }
    : { cursor: 10, unread_count: 0, changed: [] })
  vi.stubGlobal('api', apiMock)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!states.has(key)) states.set(key, ref(init()))
    return states.get(key)
  })
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: '' } }))
  vi.stubGlobal('onMounted', (callback: () => void) => mounted.push(callback))
  vi.stubGlobal('onBeforeUnmount', (callback: () => void) => unmounted.push(callback))
  vi.stubGlobal('document', {
    hidden: false,
    addEventListener: (type: string, listener: Listener) => documentListeners.set(type, listener),
    removeEventListener: (type: string) => documentListeners.delete(type),
  })
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: Listener) => windowListeners.set(type, listener),
    removeEventListener: (type: string) => windowListeners.delete(type),
    location: { protocol: 'http:', host: 'localhost:3010' },
  })
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('WebSocket', MockWebSocket)
})

afterEach(() => {
  cleanupLive()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('live connection lifecycle', () => {
  it('uses the socket, refetches authorized changes, and reconnects after a network close', async () => {
    const live = mountLive()
    expect(MockWebSocket.instances).toHaveLength(1)
    expect(useLive().connection.value).toBe('connecting')

    MockWebSocket.instances[0]!.open()
    await flush()
    expect(useLive().connection.value).toBe('live')
    expect(apiMock).toHaveBeenCalledWith('me/changes/', expect.anything())

    MockWebSocket.instances[0]!.message(JSON.stringify({
      id: 'notification-7', type: 'notification',
      data: { notification_id: 7, managed_job_id: 9, event: 'job_status_updated' },
    }))
    await flush()
    expect(useLive().changed.value).toEqual(expect.arrayContaining([
      expect.objectContaining({ notification_id: 7, managed_job_id: 9 }),
    ]))
    expect(apiMock.mock.calls.filter(([path]) => path === 'me/changes/').length).toBeGreaterThan(1)

    MockWebSocket.instances[0]!.close(1006)
    expect(useLive().connection.value).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(5000)
    expect(MockWebSocket.instances).toHaveLength(2)
    MockWebSocket.instances[1]!.open()
    await flush()
    expect(useLive().connection.value).toBe('live')
    cleanupLive()
  })

  it('closes the socket on auth rejection and Refresh can reconnect', async () => {
    const live = mountLive()
    MockWebSocket.instances[0]!.open()
    await flush()
    MockWebSocket.instances[0]!.close(4401)
    expect(useLive().connection.value).toBe('offline')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(MockWebSocket.instances).toHaveLength(1)
    expect(apiMock).not.toHaveBeenCalledWith('me/typing/', expect.anything())

    await live.refresh()
    await flush()
    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('stops polling while offline and reconnects on the online event', async () => {
    mountLive()
    MockWebSocket.instances[0]!.open()
    await flush()
    navigator.onLine = false
    windowListeners.get('offline')?.()
    expect(useLive().connection.value).toBe('offline')
    const calls = apiMock.mock.calls.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(apiMock.mock.calls.length).toBe(calls)
    expect(MockWebSocket.instances).toHaveLength(1)

    navigator.onLine = true
    windowListeners.get('online')?.()
    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('keeps authorized polling when WebSocket is unavailable and never sends HTTP typing', async () => {
    vi.stubGlobal('WebSocket', undefined)
    mountLive()
    expect(useLive().connection.value).toBe('reconnecting')
    await flush()
    const initialCalls = apiMock.mock.calls.filter(([path]) => path === 'me/changes/').length
    await vi.advanceTimersByTimeAsync(8000)
    expect(apiMock.mock.calls.filter(([path]) => path === 'me/changes/').length).toBeGreaterThan(initialCalls)
    expect(sendTypingOverSocket('quote:3', true)).toBe(false)
    expect(apiMock).not.toHaveBeenCalledWith('me/typing/', expect.anything())
  })

  it('sends typing only on a healthy socket and scopes receipt events by conversation', async () => {
    mountLive()
    const socket = MockWebSocket.instances[0]!
    expect(sendTypingOverSocket('quote:3', true)).toBe(false)
    socket.open()
    await flush()
    expect(sendTypingOverSocket('quote:3', true)).toBe(true)
    expect(socket.sent).toEqual([JSON.stringify({ type: 'typing', chat_key: 'quote:3', typing: true })])

    const expiresAt = new Date(Date.now() + 10_000).toISOString()
    socket.message(JSON.stringify({
      id: 'typing-1', type: 'typing',
      data: { chat_key: 'quote:3', sender_id: 7, typing: true, expires_at: expiresAt },
    }))
    expect(useLive().typing.value['quote:3']).toMatchObject({ senderId: 7, expiresAt })

    socket.message(JSON.stringify({
      id: 'delivery-1', type: 'message_delivered',
      data: { chat_key: 'quote:3', message_ids: [4], delivered_at: '2026-12-25T00:01:00Z' },
    }))
    socket.message(JSON.stringify({
      id: 'read-1', type: 'message_read',
      data: { chat_key: 'job:9:client', message_ids: [4], read_at: '2026-12-25T00:02:00Z' },
    }))
    await flush()
    expect(useLive().deliveredReceipts.value['quote:3::4']).toBe('2026-12-25T00:01:00Z')
    expect(useLive().readReceipts.value['job:9:client::4']).toBe('2026-12-25T00:02:00Z')
    expect(useLive().readReceipts.value['quote:3::4']).toBeUndefined()
  })

  it('lets a real delivery follow a replay without duplicating ordinary events', async () => {
    const change = {
      object_type: 'quote_request', object_id: 4, managed_job_id: null,
      quote_request_id: 4, event: 'quote_revised', notification_id: 8, replay: true,
    }
    const changed = ref<any[]>([change])
    const callback = vi.fn()
    watchLiveChanges(changed, callback)
    changed.value = [{ ...change, replay: false }]
    await flush()
    expect(callback).toHaveBeenCalledTimes(1)
    changed.value = [{ ...change, replay: false }]
    await flush()
    expect(callback).toHaveBeenCalledTimes(1)
  })
})
