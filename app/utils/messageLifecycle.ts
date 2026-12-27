export type MessageLifecycleState = 'sending' | 'sent' | 'delivered' | 'seen'

export type LifecycleMessage = {
  /** Local optimistic rows are negative and explicitly marked pending. */
  id: number
  pending?: boolean
  sentAt?: string | null
  deliveredAt?: string | null
  readAt?: string | null
  seenAt?: string | null
  at?: string
}

/**
 * The four labels are a presentation of persisted events, not a client-side
 * delivery simulation.  Only a local optimistic row is "sending".
 */
export function messageLifecycleState(message: LifecycleMessage): MessageLifecycleState {
  if (message.pending || message.id < 0) return 'sending'
  // read_at is the API's explicit "recipient opened this message" event.
  if (message.seenAt || message.readAt) return 'seen'
  if (message.deliveredAt) return 'delivered'
  // An API row with an id/timestamp is already persisted.  Never use email
  // status, presence, or a socket connection as a substitute for sent_at.
  if (message.sentAt || message.at || message.id > 0) return 'sent'
  return 'sending'
}

export function messageLifecycleLabel(message: LifecycleMessage): string {
  return {
    sending: 'Sending',
    sent: 'Sent',
    delivered: 'Delivered',
    seen: 'Seen',
  }[messageLifecycleState(message)]
}

export function laterTimestamp(current: string | null | undefined, incoming: string | null | undefined): string | null {
  if (!incoming) return current || null
  if (!current) return incoming
  const currentTime = Date.parse(current)
  const incomingTime = Date.parse(incoming)
  if (!Number.isFinite(incomingTime)) return current
  if (!Number.isFinite(currentTime) || incomingTime > currentTime) return incoming
  return current
}
