import type { UiRole } from '~/composables/useAuth'
import { loadContacts, sendTypingOverSocket, useLive } from '~/composables/useLive'
import { words } from '~/utils/format'

export type ChatMessage = {
  id: number
  body: string
  mine: boolean
  name: string
  /** Server sender role ('client' | 'manager' | 'printer' | 'system'), when the API provides it. */
  senderRole?: string
  at: string
  sentAt: string | null
  deliveredAt: string | null
  readAt: string | null
  seenAt: string | null
  pending?: boolean
  /** Authorized attachment metadata returned with the message. */
  attachments?: any[]
}
export type Chat = {
  /** The same key printy_api uses in me/contacts/: "job:5:client" or "quote:7". */
  key: string
  id: number
  audience: string
  name: string
  topic: string
  to: string
  messages: ChatMessage[]
  unread: number
  canReply: boolean
  at: string
  /** Quotes only: the offer that replies are attached to. */
  responseId?: number
  /** Files shared by an authorized job or quote conversation. */
  files?: any[]
}

/** The other person, before me/contacts/ gives a name. */
const PEOPLE: Record<UiRole, Record<string, string>> = {
  buyer: { client: 'Your print manager' },
  printer: { printer: 'Print manager' },
  manager: { client: 'Client', printer: 'Printer' },
  admin: { client: 'Client and manager', printer: 'Printer and manager' },
}

/** Map only timestamps returned by the authorized API projection. */
function chatMessage(message: any, mine: boolean): ChatMessage {
  const readAt = message.read_at || message.seen_at || null
  const attachments = Array.isArray(message.attachments)
    ? message.attachments
    : Array.isArray(message.metadata?.attachments) ? message.metadata.attachments : []
  return {
    id: Number(message.id),
    body: message.body ?? message.message ?? '',
    mine,
    name: message.sender_name || words(message.sender_role),
    senderRole: message.sender_role || '',
    at: message.created_at || message.sent_at || '',
    sentAt: message.sent_at || message.created_at || null,
    deliveredAt: message.delivered_at || null,
    readAt,
    seenAt: message.seen_at || readAt,
    attachments,
  }
}

const isUnread = (m: ChatMessage) => !m.mine && !m.readAt

/** Generic labels are not a manager's name, so a greeting must not address them as one. */
const GREETING_PLACEHOLDERS = new Set(['your print manager', 'your manager', 'print manager', 'manager', 'client', 'printer'])

/**
 * The words a buyer's first attachment-only message should carry: the file
 * was uploaded with the quote request, but no text was ever written for it.
 */
export function buyerQuoteGreeting(managerName?: string | null, summary?: string | null): string {
  const rawName = String(managerName || '').trim()
  const name = GREETING_PLACEHOLDERS.has(rawName.toLowerCase()) ? '' : rawName
  const subject = String(summary || '').trim().replace(/\.+$/, '') || 'this print job'
  return name
    ? `Hi ${name}, please give me a quote of ${subject}.`
    : `Hi, please give me a quote of ${subject}.`
}

/** One-line summary of what was asked for, from the quote's spec summary rows. */
export function quoteSpecSummaryText(quote: any): string {
  const rows = Array.isArray(quote?.spec_summary) ? quote.spec_summary : []
  const parts = rows.map((s: any) => {
    const label = String(s?.product_name || s?.title || '').trim()
    const quantity = s?.quantity
    return [quantity ? `${quantity} ×` : '', label].filter(Boolean).join(' ')
  }).filter(Boolean)
  if (parts.length) return parts.join('; ')
  return String(quote?.title || quote?.spec?.summary || '').trim()
}

/**
 * Give the buyer's first blank, attachment-only message its greeting text.
 * The attachment itself is untouched, later messages are untouched, and a
 * buyer message that already has words is never rewritten.
 */
function withBuyerGreeting(messages: ChatMessage[], managerName: string | undefined, summary: string): ChatMessage[] {
  if (!messages.some(m => !m.body?.trim() && m.attachments?.length && m.senderRole === 'client')) return messages
  const greeting = buyerQuoteGreeting(managerName, summary)
  let done = false
  return messages.map((m) => {
    if (done || m.body?.trim() || !m.attachments?.length || m.senderRole !== 'client') return m
    done = true
    return { ...m, body: greeting }
  })
}

/** One job holds one conversation per audience: the client's and the printer's never mix. */
export function jobChats(role: UiRole, id: number, bundle: any, names: Record<string, string | undefined> = {}, topic = '', at = '', summary = ''): Chat[] {
  const all = (bundle?.stages || []).flatMap((stage: any) => stage.messages || [])
  const sharedFiles = Array.isArray(bundle?.files) ? bundle.files : []
  return (bundle?.audiences || []).map((a: any) => {
    const chatName = names[a.key] || PEOPLE[role][a.key] || a.label
    let messages: ChatMessage[] = all.filter((m: any) => m.audience === a.key)
      .map((m: any) => chatMessage(m, !!m.is_mine))
      .sort((x: ChatMessage, y: ChatMessage) => x.at.localeCompare(y.at))
    // The buyer's opening message is often attachment-only. It should still
    // say what the attachment is for, addressed to the assigned manager.
    if (a.key === 'client') {
      messages = withBuyerGreeting(messages, role === 'buyer' ? chatName : undefined, summary)
    }
    return {
      key: `job:${id}:${a.key}`, id, audience: a.key, topic, messages,
      name: chatName,
      to: `/${role}/jobs/${id}`,
      // Admins can read every conversation. They do not take part.
      unread: role === 'admin' ? 0 : messages.filter(isUnread).length,
      canReply: role !== 'admin' && !!a.can_reply,
      at: messages.at(-1)?.at || at,
      files: Array.isArray(a.files) ? a.files : sharedFiles,
    }
  })
}

/** Status notes ("Quote sent to your client") are stored with the messages. They are not part of the chat. */
export function quoteMessages(role: UiRole, conversation: any[] = []): ChatMessage[] {
  return conversation
    .filter(m => m.message_type === 'quote_conversation' || !/^(quote|system|email)_/.test(m.message_type || ''))
    .map(m => chatMessage(m, (m.sender_role === 'client') === (role === 'buyer')))
    .sort((a, b) => a.at.localeCompare(b.at))
}

/**
 * Reconcile a reply response with the optimistic row before the parent clears
 * it. Quote reply endpoints return the persisted message, not a full quote;
 * accepting that row here prevents a reload failure from making a sent message
 * vanish. Existing rows are left untouched so their persisted receipts win.
 */
export function mergeQuoteMessage(chat: Chat, role: UiRole, payload: any): Chat {
  const rows = Array.isArray(payload?.conversation) ? payload.conversation : [payload]
  const additions = quoteMessages(role, rows.filter(Boolean))
  const byId = new Map(chat.messages.map(message => [message.id, message]))
  for (const message of additions) {
    if (!Number.isSafeInteger(message.id) || message.id <= 0) continue
    const current = byId.get(message.id)
    byId.set(message.id, current ? {
      ...message,
      ...current,
      sentAt: current.sentAt || message.sentAt,
      deliveredAt: current.deliveredAt || message.deliveredAt,
      readAt: current.readAt || message.readAt,
      seenAt: current.seenAt || message.seenAt,
      attachments: current.attachments?.length ? current.attachments : message.attachments,
    } : message)
  }
  chat.messages = [...byId.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)
  chat.at = chat.messages.at(-1)?.at || chat.at
  return chat
}

export const quoteThread = (quote: any) => quote?.responses?.find((r: any) => r.id === quote.latest_response?.id)?.conversation || quote?.latest_response?.conversation || []

const canReplyToQuote = (quote: any) => ['sent', 'revised', 'modified', 'accepted'].includes(quote?.latest_response?.status)

export function quoteChat(role: UiRole, quote: any): Chat {
  const artworkFiles = Array.isArray(quote.artwork?.files) ? quote.artwork.files : []
  const attachments = Array.isArray(quote.attachments) ? quote.attachments : []
  const managerName = role === 'buyer' ? quote.assigned_manager?.display_name : undefined
  return {
    key: `quote:${quote.id}`, id: quote.id, audience: '',
    name: (role === 'manager' ? quote.customer_name : quote.assigned_manager?.display_name) || PEOPLE[role].client!,
    topic: `Quote ${quote.code || quote.reference || quote.request_reference}`,
    to: `/${role}/quotes/${quote.id}`,
    messages: withBuyerGreeting(quoteMessages(role, quoteThread(quote)), managerName, quoteSpecSummaryText(quote)),
    unread: 0,
    canReply: canReplyToQuote(quote),
    at: quote.updated_at || quote.created_at || '',
    responseId: quote.latest_response?.id,
    files: artworkFiles.length ? artworkFiles : attachments,
  }
}

const quotePath = (role: UiRole) => (role === 'manager' ? 'dashboard/partner/quotes/' : 'dashboard/client/quotes/')
export const loadQuoteChat = async (role: UiRole, id: number) => quoteChat(role, (await api(`${quotePath(role)}${id}/`)).quote)

export async function sendChat(role: UiRole, chat: Chat, body: string) {
  if (chat.key.startsWith('job:')) return api(`managed-jobs/${chat.id}/messages/`, { method: 'POST', body: { body, audience: chat.audience } })
  return role === 'manager'
    ? api(`shop/responses/${chat.responseId}/reply/`, { method: 'POST', body: { message: body } })
    : api(`client/responses/${chat.responseId}/reply/`, { method: 'POST', body: { message_type: 'client_question', message: body } })
}

const typingLastSent = new Map<string, number>()
const typingActive = new Set<string>()

/** Send typing only over the healthy, authenticated conversation socket. */
export function sendTyping(chat: Chat, typing: boolean): 'sent' | 'skipped' {
  const now = Date.now()
  // Throttle keystroke bursts, but never throttle the final stop frame.
  if (typing && now - (typingLastSent.get(chat.key) || 0) < 2_000) return 'skipped'
  if (!typing && !typingActive.has(chat.key)) return 'skipped'
  const { connection } = useLive()
  if (connection.value !== 'live' || !sendTypingOverSocket(chat.key, typing)) return 'skipped'
  typingLastSent.set(chat.key, Date.now())
  if (typing) typingActive.add(chat.key)
  else typingActive.delete(chat.key)
  return 'sent'
}

function applyServerReceipt(message: ChatMessage, row: any) {
  if (!row) return
  const readAt = row.read_at || row.seen_at || null
  const deliveredAt = row.delivered_at || null
  if (readAt) {
    message.readAt = readAt
    message.seenAt = row.seen_at || readAt
  }
  if (deliveredAt) message.deliveredAt = deliveredAt
}

/** Tell printy_api what has been seen and apply only its persisted timestamps. */
export async function markChatRead(chat: Chat, role?: UiRole) {
  const seen = chat.messages.filter(isUnread)
  if (!seen.length) return
  try {
    if (chat.key.startsWith('job:')) {
      for (const message of seen) {
        const result = await api(`managed-jobs/${chat.id}/messages/${message.id}/read/`, { method: 'POST', body: {} })
        const updated = (result?.stages || []).flatMap((stage: any) => stage.messages || [])
          .find((row: any) => Number(row.id) === message.id)
        applyServerReceipt(message, updated)
      }
    } else {
      await api(`quote-requests/${chat.id}/messages/read/`, { method: 'POST', body: {} })
      // The legacy endpoint returns a count.  Fetch the authorized quote
      // projection rather than manufacturing a browser timestamp.
      if (role === 'buyer' || role === 'manager') {
        const refreshed = await loadQuoteChat(role, chat.id)
        chat.messages = refreshed.messages
      }
    }
    chat.unread = chat.messages.filter(isUnread).length
    await loadContacts()
  } catch { /* they stay unread on the server and are tried again next time */ }
}

const JOBS: Record<UiRole, string> = { buyer: 'dashboard/client/jobs/', manager: 'dashboard/partner/jobs/', printer: 'shop/assignments/', admin: 'admin/jobs/' }
/** Every job is one request for its messages, so only the newest ones are loaded. */
export const CHAT_LIMIT = 20

export async function loadChats(role: UiRole): Promise<Chat[]> {
  const [jobs, quotes] = await Promise.all([
    api(JOBS[role]).then(asList),
    ['buyer', 'manager'].includes(role) ? api(quotePath(role)).then(asList) : [],
    loadContacts(),
  ])
  // A printer can hold several assignments for one job.
  const newest = [...new Map(jobs.map(j => [j.managed_job ?? j.id, j])).values()]
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')) || b.id - a.id).slice(0, CHAT_LIMIT)
  const perJob = await Promise.all(newest.map(async (j) => {
    const id = j.managed_job ?? j.id
    const product = productName(j.product_label || j.canonical?.spec_summary?.product_type)
    const topic = [j.code || j.quote_request_reference || j.reference, product].filter(Boolean).join(' · ')
    // A job without a shop has no printer to write to yet.
    const names = { client: role === 'buyer' ? j.manager_name : j.client_name, printer: role === 'printer' ? '' : j.assigned_shop_name || j.shop_name }
    try {
      return jobChats(role, id, await api(`managed-jobs/${id}/messages/`), names, topic, j.updated_at, product)
        .filter(c => c.messages.length || c.audience !== 'printer' || role === 'printer' || names.printer)
    } catch { return [] }
  }))
  // Once a request is paid the conversation goes on in the job.
  const open = quotes.filter(q => q.latest_response && !q.managed_job && canReplyToQuote(q)).map(q => quoteChat(role, q))
  return [...perJob.flat(), ...open]
}
