<script setup lang="ts">
import { mergeQuoteMessage, type Chat } from '~/composables/useChats'

// The chat on a quote page. Keep a local projection so a read response can
// update its timestamps without mutating the page's quote prop.
const props = defineProps<{ quote: any; role: 'buyer' | 'manager'; canApprove?: boolean }>()
const emit = defineEmits<{ sent: []; approve: [] }>()
const chat = ref<Chat>(quoteChat(props.role, props.quote))
watch(() => props.quote, (quote) => {
  chat.value = quoteChat(props.role, quote)
  void markChatRead(chat.value, props.role)
}, { immediate: true })
const { busy, run } = useAction()
onMounted(loadContacts)
async function send(body: string, done: () => void, fail: () => void) {
  const result = await run(() => sendChat(props.role, chat.value, body))
  if (!result) { fail(); return }
  // The reply endpoint returns the persisted message. Put it in the authorized
  // projection before ChatThread removes its negative-id optimistic row.
  mergeQuoteMessage(chat.value, props.role, result)
  done()
  emit('sent')
}
</script>
<template>
  <section class="chat-shell chat-shell-job neu-surface neu-surface--shell">
    <h2 class="sr-only">Messages about this quote</h2>
    <ChatThread :chat="{ ...chat, topic: '' }" :busy="busy" :can-approve="canApprove" @send="send" @approve="emit('approve')" />
  </section>
</template>
