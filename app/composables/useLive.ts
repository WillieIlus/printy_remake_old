import { watch, type Ref } from 'vue'
import {
  RealtimeDedupe,
  changedFromRealtime,
  jobIdForChange,
  liveChangeKey,
  messageReceiptFromRealtime,
  messageReceiptKey,
  parseRealtimeEnvelope,
  quoteIdForChange,
  realtimeSocketUrl,
  typingFromRealtime,
  typingSocketFrame,
  type LiveChange,
} from '~/utils/realtime'

export type LiveConnection = 'connecting' | 'live' | 'reconnecting' | 'offline'

type Contact = { name: string; avatar_url: string; online: boolean; last_seen_at: string | null; unread: number | null }
type TypingState = { senderId: number; expiresAt: string }
type SocketTypingSender = (chatKey: string, typing: boolean) => boolean

// AppShell owns the one authenticated socket for the browser.  The composable
// uses this sender without exposing a token or creating a second connection.
let socketTypingSender: SocketTypingSender | null = null

export function sendTypingOverSocket(chatKey: string, typing: boolean): boolean {
  return socketTypingSender?.(chatKey, typing) ?? false
}

const POLL_MS = 8_000
const RECONNECT_MS = 5_000

export function useLive() {
  return {
    unread: useState('unread', () => 0),
    changed: useState<LiveChange[]>('live-changed', () => []),
    contacts: useState<Record<string, Contact>>('live-contacts', () => ({})),
    connection: useState<LiveConnection>('live-connection', () => 'connecting'),
    typing: useState<Record<string, TypingState>>('live-typing', () => ({})),
    // Keys are conversation-scoped so equal-looking events cannot cross chats.
    readReceipts: useState<Record<string, string>>('live-read-receipts', () => ({})),
    deliveredReceipts: useState<Record<string, string>>('live-delivered-receipts', () => ({})),
  }
}

/** Watch only changes not already handled by this watcher, across socket and polling. */
export function watchLiveChanges(
  changed: Ref<LiveChange[]>,
  callback: (changes: LiveChange[]) => unknown,
) {
  // A replayed feed row and its later socket delivery share a notification id.
  // Remember whether the first sighting was a replay so the real delivery can
  // still open a buyer revision popup; ordinary duplicates remain suppressed.
  const seen = new Map(changed.value.map(change => [liveChangeKey(change), change.replay === true] as const))
  return watch(changed, (news) => {
    const fresh = news.filter((change) => {
      const key = liveChangeKey(change)
      const replay = change.replay === true
      if (seen.has(key)) {
        const wasReplay = seen.get(key)
        if (wasReplay === replay || !wasReplay) return false
        // A replay followed by a genuine socket/poll delivery is new news.
      }
      seen.set(key, replay)
      return true
    })
    if (fresh.length) callback(fresh)
  })
}

/** Keep the last good presence projection during a transient API failure. */
export async function loadContacts() {
  const { contacts } = useLive()
  try { contacts.value = (await api('me/contacts/')).contacts || {} } catch { /* retain known presence */ }
}

function socketUrl(apiBase: string): string {
  const configured = realtimeSocketUrl(apiBase)
  if (!configured.startsWith('/')) return configured
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}${configured}`
}

function boundedReceipts(value: Record<string, string>): Record<string, string> {
  return Object.entries(value).slice(-500).reduce<Record<string, string>>((all, [key, at]) => {
    all[key] = at
    return all
  }, {})
}

/**
 * Prefer the credentialed Channels socket.  If it cannot be used, poll the
 * authorized changes API; typing is intentionally socket-only and is not
 * fabricated from presence, SSE, email, or a timer.
 */
export function startLive() {
  const { unread, changed, connection, typing, readReceipts, deliveredReceipts } = useLive()
  let socket: WebSocket | undefined
  let cursor: number | null = null
  let pollTimer: ReturnType<typeof setInterval> | undefined
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let pollInFlight: Promise<void> | undefined
  let pollAgain = false
  const dedupe = new RealtimeDedupe()
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>()

  const sendSocketTyping: SocketTypingSender = (chatKey, typing) => {
    if (stopped || document.hidden || !socket || socket.readyState !== 1 || connection.value !== 'live') return false
    try {
      socket.send(typingSocketFrame(chatKey, typing))
      return true
    } catch {
      return false
    }
  }
  socketTypingSender = sendSocketTyping

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = undefined
  }

  function clearReconnectTimer() {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }

  async function poll(force = false) {
    if (stopped || document.hidden) return
    if (pollInFlight) {
      pollAgain = true
      return pollInFlight
    }
    pollInFlight = (async () => {
      try {
        const news = await api('me/changes/', { query: { since: force ? 0 : cursor ?? 0 } })
        unread.value = news.unread_count ?? 0
        // The first ordinary answer establishes a cursor and does not replay
        // historical notifications as fresh changes.  A manual refresh does.
        if (cursor !== null || force) {
          const incoming = (Array.isArray(news.changed) ? news.changed : [])
            .map((item: LiveChange) => force ? { ...item, replay: true } : item)
          const merged = new Map<string, LiveChange>(changed.value.map(item => [liveChangeKey(item), item]))
          for (const item of incoming) {
            const key = liveChangeKey(item)
            const previous = merged.get(key)
            // Do not let a manual replay erase the fresher socket delivery.
            if (previous && !previous.replay && item.replay) continue
            merged.set(key, item)
          }
          changed.value = [...merged.values()].slice(-100)
        }
        cursor = news.cursor ?? 0
      } catch { /* the next fallback attempt tries again */ }
    })().finally(() => {
      pollInFlight = undefined
      if (pollAgain && !stopped) {
        pollAgain = false
        void poll(force)
      }
    })
    return pollInFlight
  }

  function startPolling() {
    if (stopped || document.hidden || connection.value === 'offline') return
    void poll()
    if (!pollTimer) pollTimer = setInterval(() => { void poll() }, POLL_MS)
  }

  function startFallback() {
    if (stopped || document.hidden || connection.value === 'offline') return
    connection.value = 'reconnecting'
    startPolling()
  }

  function clearTyping(chatKey: string, senderId?: number) {
    const timer = typingTimers.get(chatKey)
    if (timer) clearTimeout(timer)
    typingTimers.delete(chatKey)
    const current = typing.value[chatKey]
    if (!current || (senderId !== undefined && current.senderId !== senderId)) return
    const next = { ...typing.value }
    delete next[chatKey]
    typing.value = next
  }

  function clearAllTyping() {
    for (const timer of typingTimers.values()) clearTimeout(timer)
    typingTimers.clear()
    typing.value = {}
  }

  function applyTyping(raw: unknown) {
    const parsed = parseRealtimeEnvelope(raw)
    if (!parsed || parsed.type !== 'typing') return
    const event = typingFromRealtime(parsed)
    if (!event) return
    const current = typing.value[event.chatKey]
    // A stop from an older sender must not clear a newer sender's indicator.
    if (!event.typing && current && current.senderId !== event.senderId) return
    clearTyping(event.chatKey, event.senderId)
    if (!event.typing || new Date(event.expiresAt).getTime() <= Date.now()) return
    typing.value = {
      ...typing.value,
      [event.chatKey]: { senderId: event.senderId, expiresAt: event.expiresAt },
    }
    const delay = Math.max(0, new Date(event.expiresAt).getTime() - Date.now()) + 100
    typingTimers.set(event.chatKey, setTimeout(() => clearTyping(event.chatKey, event.senderId), delay))
  }

  function receive(raw: unknown) {
    const parsed = parseRealtimeEnvelope(raw)
    if (!parsed) return
    const envelope = dedupe.push(parsed)
    if (!envelope) return
    if (envelope.type === 'presence_changed') {
      void loadContacts()
      return
    }
    if (envelope.type === 'typing') {
      applyTyping(envelope)
      return
    }
    if (envelope.type === 'notification') unread.value = Number(envelope.data.unread_count ?? unread.value) || 0
    const change = changedFromRealtime(envelope)
    if (change) {
      changed.value = [...changed.value, change].slice(-100)
      if (change.event === 'job_message_received' || change.object_type === 'quote_request_message') void poll()
    }
    const receipt = messageReceiptFromRealtime(envelope)
    if (receipt) {
      const nextRead = { ...readReceipts.value }
      const nextDelivered = { ...deliveredReceipts.value }
      for (const messageId of receipt.ids) {
        const key = messageReceiptKey(receipt.chatKey, messageId)
        if (receipt.seenAt) nextRead[key] = receipt.seenAt
        if (receipt.deliveredAt) nextDelivered[key] = receipt.deliveredAt
      }
      readReceipts.value = boundedReceipts(nextRead)
      deliveredReceipts.value = boundedReceipts(nextDelivered)
    }
    // Socket payloads contain identifiers only.  Always use the authorized API
    // for message bodies, unread totals, and role-specific projections.
    if (['notification', 'message', 'message_read', 'message_delivered'].includes(envelope.type)) void poll()
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer || connection.value === 'offline') return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      stopPolling()
      connect()
    }, RECONNECT_MS)
  }

  function connect(force = false) {
    if (stopped || document.hidden) return
    if (!navigator.onLine) {
      offline()
      return
    }
    if (socket && !force) return
    if (socket && force) {
      const previous = socket
      socket = undefined
      previous.close()
    }
    clearReconnectTimer()
    if (typeof WebSocket === 'undefined') {
      startFallback()
      return
    }
    connection.value = 'connecting'
    let current: WebSocket
    try {
      current = new WebSocket(socketUrl(useRuntimeConfig().public.apiBase as string))
    } catch {
      startFallback()
      return
    }
    socket = current
    current.onopen = () => {
      if (stopped || document.hidden || socket !== current) return
      connection.value = 'live'
      stopPolling()
      void poll()
      void loadContacts()
    }
    current.onmessage = (event) => {
      if (socket === current && !stopped) receive(event.data)
    }
    current.onerror = () => {
      if (socket !== current || stopped) return
      if (!navigator.onLine) offline()
      else {
        startFallback()
        // Closing here also covers browsers that do not emit a useful close
        // event after a failed handshake.
        try { current.close() } catch { /* the close handler/reconnect remains */ }
      }
    }
    current.onclose = (event) => {
      if (socket !== current || stopped) return
      socket = undefined
      if (event.code === 4401 || event.code === 4403 || !navigator.onLine) {
        connection.value = 'offline'
        closeConnections()
        clearReconnectTimer()
        return
      }
      connection.value = 'reconnecting'
      startFallback()
      scheduleReconnect()
    }
  }

  async function refresh() {
    if (stopped) return
    if (!navigator.onLine) {
      offline()
      return
    }
    // api() may renew an expired HttpOnly access cookie after a 401.  Refetch
    // first, then open a socket with the refreshed cookie.
    await Promise.all([poll(true), loadContacts()])
    if (!stopped && !document.hidden && navigator.onLine && (!socket || ['offline', 'connecting'].includes(connection.value))) connect(true)
  }

  function closeConnections() {
    const current = socket
    socket = undefined
    current?.close()
    stopPolling()
    clearAllTyping()
  }

  function visibilityChanged() {
    if (document.hidden) {
      closeConnections()
      clearReconnectTimer()
    } else if (!navigator.onLine) offline()
    else connect(true)
  }

  function online() {
    if (!stopped) connect(true)
  }

  function offline() {
    if (stopped) return
    connection.value = 'offline'
    clearReconnectTimer()
    closeConnections()
  }

  onMounted(() => {
    connect()
    // Polling starts immediately, so a stalled handshake cannot freeze updates.
    startPolling()
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
  })
  onBeforeUnmount(() => {
    stopped = true
    if (socketTypingSender === sendSocketTyping) socketTypingSender = null
    closeConnections()
    clearReconnectTimer()
    document.removeEventListener('visibilitychange', visibilityChanged)
    window.removeEventListener('online', online)
    window.removeEventListener('offline', offline)
  })
  return { poll, refresh }
}

/** Reloads a job page when someone else moves the job on. */
export function useJobNews(jobId: number, reload: () => unknown) {
  watchLiveChanges(useLive().changed, (news) => {
    if (news.some(n => jobIdForChange(n) === jobId && n.event !== 'job_message_received')) reload()
  })
}

/** The same for a quote page: a new price, an answer or a message. */
export function useQuoteNews(quoteId: number, reload: () => unknown) {
  watchLiveChanges(useLive().changed, (news) => {
    if (news.some(n => {
      const targetQuote = quoteIdForChange(n)
      // Legacy quote-response notifications can have object_type=quote and no
      // request foreign key. Reload this authorized page rather than leaving
      // it stale; the API still decides whether the viewer may see the quote.
      const unknownTarget = !targetQuote && !jobIdForChange(n)
      return targetQuote === quoteId || unknownTarget
    })) { reload(); loadContacts() }
  })
}
