<script setup lang="ts">
import { mergeQuoteMessage, sendChat, type Chat, type ChatMessage } from '~/composables/useChats'
import { words } from '~/utils/format'
import type { JobTicketRole } from '~/utils/jobTicket'

/**
 * One conversation per ticket: the ticket endpoint's federated `thread`
 * carries the same QuoteRequestMessage rows before and after payment.
 * Sending continues to use the existing role-authorised reply endpoints.
 */
const props = withDefaults(defineProps<{
  payload: any
  role?: JobTicketRole
  name?: string
  reference?: string
}>(), {
  role: 'buyer',
  name: '',
  reference: '',
})

const emit = defineEmits<{ sent: [] }>()
const { contacts } = useLive()
const { busy, run } = useAction()

const jobId = computed(() => Number(props.payload?.job_id) || 0)
const responseId = computed(() => Number(props.payload?.quote?.latest_response?.id) || 0)
const audience = computed(() => props.role === 'printer' ? 'printer' : 'client')
const threadMessages = computed<ChatMessage[]>(() => {
  const rows = Array.isArray(props.payload?.thread) ? props.payload.thread : []
  return rows
    .filter((row: any) => row?.type === 'message' && row?.body)
    .map((row: any, index: number) => {
      const mine = Boolean(row.is_sender || row.actor_name === 'You')
      return {
        id: Number(String(row.id ?? '').replace(/^message-/, '')) || -(index + 1),
        body: String(row.body),
        mine,
        name: mine ? 'You' : props.name || actorName(row),
        at: String(row.at || ''),
        sentAt: row.sent_at || row.at || null,
        deliveredAt: row.delivered_at || null,
        readAt: row.read_at || row.seen_at || null,
        seenAt: row.seen_at || row.read_at || null,
        attachments: Array.isArray(row.attachments) ? row.attachments : [],
      }
    })
})

function actorName(row: any): string {
  const role = String(row.actor_role || '').toLowerCase()
  if (props.role === 'buyer') {
    if (role.includes('manager') || role.includes('partner') || role.includes('ops')) return 'Your print manager'
    return 'Printy'
  }
  if (props.role === 'printer') return role.includes('client') || role.includes('buyer') ? 'Client' : 'Print manager'
  return row.actor_name || words(row.actor_role)
}

const chatKey = computed(() => jobId.value
  ? `job:${jobId.value}:${audience.value}`
  : `quote:${props.payload?.quote_request_id || 0}`)

const chat = computed<Chat>(() => ({
  key: chatKey.value,
  id: jobId.value || Number(props.payload?.quote_request_id) || 0,
  audience: audience.value,
  name: props.name || contacts.value[chatKey.value]?.name || (props.role === 'buyer' ? 'Your print manager' : 'Client'),
  topic: props.reference || '',
  to: '',
  messages: threadMessages.value,
  unread: 0,
  canReply: jobId.value > 0 || responseId.value > 0,
  at: threadMessages.value.at(-1)?.at || '',
  responseId: responseId.value || undefined,
}))

async function send(body: string, done: () => void, fail: () => void) {
  const result = await run(() => sendChat(props.role === 'printer' ? 'printer' : props.role === 'manager' ? 'manager' : 'buyer', chat.value, body))
  if (!result) { fail(); return }
  if (!jobId.value) mergeQuoteMessage(chat.value, props.role === 'manager' ? 'manager' : 'buyer', result)
  done()
  emit('sent')
}
</script>

<template>
  <section class="chat-shell chat-shell-job neu-surface neu-surface--shell" data-testid="ticket-conversation">
    <h2 class="sr-only">Ticket conversation</h2>
    <ChatThread :chat="chat" :busy="busy" @send="send" />
  </section>
</template>
