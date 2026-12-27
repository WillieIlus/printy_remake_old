import { applyTypingEvent, type RealtimeEvent } from '~/utils/realtime'

// The live event stream: GET /api/me/events/ (Server-Sent Events over Redis
// pub/sub on printy_api). One connection per tab replaces the 8-second
// me/changes/ poll; useLive keeps that poll as the fallback whenever this
// stream is down. Events: notification, message, read, typing, changed.

export type RealtimeHandlers = {
  onEvent?: (event: RealtimeEvent) => void
  onConnection?: (up: boolean) => void
}

const EVENT_TYPES = ['notification', 'message', 'read', 'typing', 'changed'] as const

let started = false

export function useRealtimeState() {
  return {
    connected: useState<boolean>('realtime-connected', () => false),
    lastEvent: useState<RealtimeEvent | null>('realtime-last-event', () => null),
    eventSeq: useState<number>('realtime-event-seq', () => 0),
    /** Conversation key -> user ids typing there right now. */
    typing: useState<Record<string, number[]>>('realtime-typing', () => ({})),
  }
}

/**
 * Opens the event stream once per tab and returns a stop function.
 * EventSource reconnects by itself; onConnection reports every drop and
 * recovery so callers can fall back to polling in between.
 */
export function startRealtime(handlers: RealtimeHandlers = {}) {
  const { connected, lastEvent, eventSeq, typing } = useRealtimeState()
  if (started || typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {}
  }
  started = true
  const source = new EventSource(`${apiOrigin()}/api/me/events/`, { withCredentials: true })

  source.onopen = () => {
    connected.value = true
    handlers.onConnection?.(true)
  }
  source.onerror = () => {
    connected.value = false
    handlers.onConnection?.(false)
  }
  for (const type of EVENT_TYPES) {
    source.addEventListener(type, (message: MessageEvent) => {
      let event: RealtimeEvent
      try {
        event = JSON.parse(message.data)
      } catch {
        return
      }
      if (event.type === 'typing') {
        typing.value = applyTypingEvent(typing.value, event)
      } else {
        lastEvent.value = event
        eventSeq.value += 1
      }
      handlers.onEvent?.(event)
    })
  }

  return () => {
    source.onerror = null
    source.close()
    connected.value = false
    started = false
  }
}

// --- Typing heartbeats -----------------------------------------------------
// "typing" POSTs throttle to one per 2s per conversation (the backend keeps
// the indicator alive for 5s); "stopped" always lands immediately. Failures
// are swallowed: an indicator is decoration, never worth an error.

const lastSentAt = new Map<string, number>()
const lastSentValue = new Map<string, boolean>()

export function setTyping(conversation: string, isTyping: boolean) {
  if (!conversation || typeof window === 'undefined') return
  const now = Date.now()
  if (isTyping && now - (lastSentAt.get(conversation) ?? 0) < 2_000) return
  if (!isTyping && lastSentValue.get(conversation) === false) return
  lastSentAt.set(conversation, now)
  lastSentValue.set(conversation, isTyping)
  api(`me/chats/${conversation}/typing/`, { method: 'POST', body: { typing: isTyping } }).catch(() => {})
}
