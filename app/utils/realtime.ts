import { originOf } from './format'

export type RealtimeEnvelope = {
  id: string
  type: string
  data: Record<string, any>
  created_at?: string
}

export type LiveChange = {
  object_type: string
  object_id: number
  managed_job_id: number | null
  quote_request_id: number | null
  event: string
  notification_id?: number
  message_id?: number
  event_id?: string
  /** A manual Refresh replays old feed rows; it must not open old popups. */
  replay?: boolean
}

function id(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

/** Parse both a MessageEvent data string and an already-decoded test payload. */
export function parseRealtimeEnvelope(value: unknown): RealtimeEnvelope | null {
  try {
    const raw = typeof value === 'string' ? JSON.parse(value) : value
    if (!raw || typeof raw !== 'object') return null
    const envelope = raw as Partial<RealtimeEnvelope>
    if (typeof envelope.id !== 'string' || typeof envelope.type !== 'string' || !envelope.data || typeof envelope.data !== 'object') return null
    return {
      id: envelope.id,
      type: envelope.type,
      data: envelope.data,
      created_at: typeof envelope.created_at === 'string' ? envelope.created_at : undefined,
    }
  } catch {
    return null
  }
}

/** Convert an event to the existing changes-feed shape used by page watchers. */
export function changedFromRealtime(envelope: RealtimeEnvelope): LiveChange | null {
  if (!['notification', 'message'].includes(envelope.type)) return null
  const data = envelope.data
  const sourceObjectType = String(data.object_type || '')
  // Older notification rows predate the dedicated foreign-key fields.  Their
  // object_type/object_id still identify the card, so do not discard those
  // revisions merely because quote_request_id/managed_job_id is null.
  const managedJobId = id(data.managed_job_id)
    || (sourceObjectType === 'managed_job' ? id(data.object_id) : null)
  const quoteRequestId = id(data.quote_request_id)
    || (sourceObjectType === 'quote_request' ? id(data.object_id) : null)
  const notificationId = id(data.notification_id)
  const objectId = envelope.type === 'notification'
    ? notificationId || id(data.object_id) || managedJobId || quoteRequestId
    : id(data.object_id) || managedJobId || quoteRequestId
  if (!objectId) return null
  const objectType = envelope.type === 'notification'
    ? 'notification'
    : String(data.object_type || (managedJobId ? 'managed_job' : 'quote_request'))
  return {
    object_type: objectType,
    object_id: objectId,
    managed_job_id: managedJobId,
    quote_request_id: quoteRequestId,
    event: String(data.event || envelope.type),
    notification_id: notificationId || undefined,
    message_id: envelope.type === 'message' ? id(data.message_id) || undefined : undefined,
    event_id: envelope.id,
  }
}

/** Resolve ids from both current socket payloads and older feed rows. */
export function quoteIdForChange(change: LiveChange): number | null {
  // ``object_type=quote`` can mean a Quote response id, not a QuoteRequest id;
  // never guess that mapping in the browser.
  return change.quote_request_id
    || (change.object_type === 'quote_request' ? change.object_id : null)
}

export function jobIdForChange(change: LiveChange): number | null {
  return change.managed_job_id
    || (change.object_type === 'managed_job' ? change.object_id : null)
}

/** Quote events which should make a buyer stop and review the latest offer. */
export const BUYER_QUOTE_UPDATE_EVENTS = new Set([
  'quote_sent',
  'quote_revised',
  'quote_price_updated',
  'quote_date_updated',
])

export function isBuyerQuoteUpdate(change: LiveChange): boolean {
  return BUYER_QUOTE_UPDATE_EVENTS.has(change.event) && quoteIdForChange(change) !== null
}

/** A stable identity shared by SSE and the legacy changes-feed projection. */
export function liveChangeKey(change: LiveChange): string {
  if (change.notification_id) return `notification:${change.notification_id}`
  if (change.event_id) return `event:${change.event_id}`
  if (change.message_id) return `message:${change.message_id}`
  return `${change.object_type}:${change.object_id}:${change.event}`
}

export const CHAT_KEY_PATTERN = /^(?:job:\d+:(?:client|printer)|quote:\d+)$/

export type MessageReceipt = {
  chatKey: string
  ids: number[]
  deliveredAt: string | null
  seenAt: string | null
}

/** Receipts are scoped by conversation as well as by the globally unique row id. */
export function messageReceiptKey(chatKey: string, messageId: number): string {
  return `${chatKey}::${messageId}`
}

/** Parse only server-issued delivery/read receipts; never infer one locally. */
export function messageReceiptFromRealtime(envelope: RealtimeEnvelope): MessageReceipt | null {
  if (!['message_delivered', 'message_read'].includes(envelope.type)) return null
  const chatKey = String(envelope.data.chat_key || '')
  if (!CHAT_KEY_PATTERN.test(chatKey)) return null
  const ids = Array.isArray(envelope.data.message_ids)
    ? envelope.data.message_ids.map(id).filter((value): value is number => value !== null)
    : []
  if (!ids.length) return null
  const deliveredAt = String(envelope.data.delivered_at || '')
  const seenAt = String(envelope.data.seen_at || envelope.data.read_at || '')
  if (!Number.isFinite(Date.parse(deliveredAt || seenAt)) || (envelope.type === 'message_delivered' && !deliveredAt) || (envelope.type === 'message_read' && !seenAt)) return null
  if (deliveredAt && !Number.isFinite(Date.parse(deliveredAt)) || seenAt && !Number.isFinite(Date.parse(seenAt))) return null
  return {
    chatKey,
    ids: [...new Set(ids)],
    deliveredAt: deliveredAt || null,
    seenAt: seenAt || null,
  }
}

export function readReceiptFromRealtime(envelope: RealtimeEnvelope): { ids: number[]; at: string } | null {
  if (envelope.type !== 'message_read') return null
  const receipt = messageReceiptFromRealtime(envelope)
  return receipt?.seenAt ? { ids: receipt.ids, at: receipt.seenAt } : null
}

export function typingFromRealtime(envelope: RealtimeEnvelope): { chatKey: string; senderId: number; typing: boolean; expiresAt: string } | null {
  if (envelope.type !== 'typing') return null
  const chatKey = String(envelope.data.chat_key || '')
  const senderId = id(envelope.data.sender_id)
  const expiresAt = String(envelope.data.expires_at || '')
  if (!CHAT_KEY_PATTERN.test(chatKey) || !senderId || !expiresAt) return null
  if (typeof envelope.data.typing !== 'boolean' || !Number.isFinite(Date.parse(expiresAt))) return null
  return { chatKey, senderId, typing: envelope.data.typing, expiresAt }
}

/** The complete client frame is deliberately small and server-authorized. */
export function typingSocketFrame(chatKey: string, typing: boolean): string {
  return JSON.stringify({ type: 'typing', chat_key: chatKey, typing })
}

/** Ignore replayed events when SSE and the compatibility poll overlap. */
export class RealtimeDedupe {
  private seen = new Set<string>()

  push(envelope: RealtimeEnvelope): RealtimeEnvelope | null {
    if (this.seen.has(envelope.id)) return null
    this.seen.add(envelope.id)
    if (this.seen.size > 1000) this.seen.delete(this.seen.values().next().value!)
    return envelope
  }
}

export function realtimeUrl(apiBase?: string): string {
  const origin = originOf(apiBase)
  return `${origin}/api/me/events/`
}

/**
 * WebSocket counterpart to the legacy SSE URL. An empty API base deliberately
 * stays relative so the Nuxt same-origin proxy can forward HttpOnly cookies.
 */
export function realtimeSocketUrl(apiBase?: string): string {
  const origin = originOf(apiBase)
  if (!origin) return '/ws/realtime/'
  const url = new URL(origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = '/ws/realtime/'
  url.search = ''
  url.hash = ''
  return url.toString()
}

// The guest/realtime UI uses the payload-based event shape while the
// WebSocket compatibility layer above uses RealtimeEnvelope. Keep both APIs.
export type RealtimeEvent = { type: string; payload: Record<string, any> }

export type RealtimeChange = {
  managed_job_id: number | null
  quote_request_id: number | null
  event: string
}

/** Fold one payload-based typing event into per-conversation typist lists. */
export function applyTypingEvent(
  typing: Record<string, number[]>,
  event: RealtimeEvent,
): Record<string, number[]> {
  const payload = event?.payload || {}
  const conversation = payload.conversation
  const userId = payload.user_id
  if (typeof conversation !== 'string' || typeof userId !== 'number') return typing
  const next = { ...typing }
  const typists = new Set(next[conversation] || [])
  if (payload.typing) typists.add(userId)
  else typists.delete(userId)
  if (typists.size) next[conversation] = [...typists]
  else delete next[conversation]
  return next
}

/** Project payload-based events onto the small change shape used by the UI. */
export function changedFromRealtimeEvent(event: RealtimeEvent): RealtimeChange | null {
  const payload = event?.payload || {}
  if (typeof payload.conversation === 'string') {
    const match = payload.conversation.match(/^(job|quote):(\d+)/)
    if (match) {
      const targetId = id(match[2])
      if (targetId) {
        return match[1] === 'job'
          ? { managed_job_id: targetId, quote_request_id: null, event: event.type }
          : { managed_job_id: null, quote_request_id: targetId, event: event.type }
      }
    }
  }
  const objectId = id(payload.object_id)
  if (objectId && payload.object_type === 'managed_job') {
    return { managed_job_id: objectId, quote_request_id: null, event: event.type }
  }
  if (objectId && payload.object_type === 'quote_request') {
    return { managed_job_id: null, quote_request_id: objectId, event: event.type }
  }
  return null
}
