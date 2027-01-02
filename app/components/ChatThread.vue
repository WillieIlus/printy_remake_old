<script setup lang="ts">
import { ArrowLeft, ArrowUpRight, AtSign, Check, CheckCheck, Clock3, SendHorizontal } from 'lucide-vue-next'
import { sendTyping, type Chat, type ChatMessage } from '~/composables/useChats'
import { laterTimestamp, messageLifecycleLabel, messageLifecycleState } from '~/utils/messageLifecycle'
import { messageReceiptKey } from '~/utils/realtime'
import FilePreviewLink from '~/components/FilePreviewLink.vue'

// One conversation: who it is with, the messages, and the box to write in.
const props = defineProps<{ chat: Chat; busy?: boolean; link?: boolean; back?: boolean; canApprove?: boolean }>()
const emit = defineEmits<{ send: [body: string, done: () => void, fail: () => void]; back: []; approve: [] }>()
const { contacts, typing, readReceipts, deliveredReceipts } = useLive()
const person = computed(() => contacts.value[props.chat.key])
const name = computed(() => person.value?.name || props.chat.name)
// Without presence data from the API there is nothing true to say, so nothing is said.
const presence = computed(() => (!person.value ? '' : person.value.online ? 'Online' : person.value.last_seen_at ? `Last seen ${dayLabel(person.value.last_seen_at).toLowerCase()} at ${clock(person.value.last_seen_at)}` : 'Offline'))
const typingPerson = computed(() => {
  const state = typing.value[props.chat.key]
  if (!state || new Date(state.expiresAt).getTime() <= Date.now()) return ''
  return `${name.value} is typing…`
})

const draft = ref('')
const box = ref<HTMLTextAreaElement>()
const scroller = ref<HTMLElement>()
const pending = ref<ChatMessage[]>([])
let pendingId = 0
const clock = (at: string) => new Date(at).toLocaleTimeString('en-KE', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()
const persistedMessages = computed(() => props.chat.messages.map((message) => {
  if (!message.mine) return message
  const key = messageReceiptKey(props.chat.key, message.id)
  const seenAt = readReceipts.value[key]
  const deliveredAt = deliveredReceipts.value[key]
  if (!seenAt && !deliveredAt) return message
  return {
    ...message,
    readAt: laterTimestamp(message.readAt, seenAt),
    seenAt: laterTimestamp(message.seenAt, seenAt),
    deliveredAt: laterTimestamp(message.deliveredAt, deliveredAt),
  }
}))
const allMessages = computed(() => [...persistedMessages.value, ...pending.value]
  .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id))
const days = computed(() => {
  const groups: { label: string; items: ChatMessage[] }[] = []
  for (const m of allMessages.value) {
    const label = dayLabel(m.at)
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] })
    groups.at(-1)!.items.push(m)
  }
  return groups
})
watch(() => [props.chat.key, allMessages.value.length], () => nextTick(() => { if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight }), { immediate: true })
watch(() => props.chat.key, () => { draft.value = ''; pending.value = [] })

let typingStop: ReturnType<typeof setTimeout> | undefined
watch(draft, (value) => {
  if (typingStop) clearTimeout(typingStop)
  if (!value.trim()) {
    sendTyping(props.chat, false)
    return
  }
  sendTyping(props.chat, true)
  typingStop = setTimeout(() => sendTyping(props.chat, false), 4_000)
})

onBeforeUnmount(() => {
  if (typingStop) clearTimeout(typingStop)
  sendTyping(props.chat, false)
})

function removePending(id: number) {
  pending.value = pending.value.filter((message) => message.id !== id)
}

function send() {
  const body = draft.value.trim()
  if (!body || props.busy || !props.chat.canReply) return
  const id = --pendingId
  pending.value = [...pending.value, {
    id, body, mine: true, name: 'You', at: new Date().toISOString(),
    sentAt: null, deliveredAt: null, readAt: null, seenAt: null, pending: true,
  }]
  emit('send', body, () => {
    draft.value = ''
    removePending(id)
  }, () => removePending(id))
}
// Enter sends. Shift+Enter starts a new line. An unfinished IME word is left alone.
// While messaging is not open yet the box stays typeable for drafting, so
// Enter behaves like a normal textarea instead of swallowing the keystroke.
function onKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !props.chat.canReply) return
  event.preventDefault()
  send()
}
function mention() {
  draft.value = `${draft.value}${draft.value && !/\s$/.test(draft.value) ? ' ' : ''}@${name.value.split(/\s+/)[0]} `
  box.value?.focus()
}
</script>
<template>
  <div class="chat-thread neu-pane">
    <header class="chat-head">
      <button v-if="back" type="button" class="chat-tool md:hidden" aria-label="Back to all chats" @click="emit('back')"><ArrowLeft :size="19" /></button>
      <ChatAvatar :name="name" :src="person?.avatar_url" :online="person?.online" :size="46" preview />
      <div class="min-w-0 flex-1">
        <p class="truncate text-[16px] font-semibold text-[#14161c]">{{ name }}</p>
        <p class="truncate text-xs text-[#5f6575]"><span v-if="presence" :class="person?.online ? 'font-semibold text-[#17803d]' : ''">{{ presence }}</span><template v-if="presence && chat.topic"> · </template>{{ chat.topic }}</p>
        <p v-if="typingPerson" class="truncate text-xs text-[#17803d]" role="status">{{ typingPerson }}</p>
      </div>
      <NuxtLink v-if="link" :to="chat.to" class="chat-tool" :aria-label="`Open ${chat.topic}`"><ArrowUpRight :size="19" /></NuxtLink>
    </header>
    <div ref="scroller" class="chat-log" role="log" aria-live="polite" :aria-label="`Messages with ${name}`" tabindex="0">
      <p v-if="!allMessages.length" class="m-auto max-w-[30ch] text-center text-sm text-[#5f6575]">{{ chat.canReply ? `No messages yet. Write to ${name} below.` : 'No messages yet.' }}</p>
      <div v-if="chat.files?.length" class="mx-3 my-3 rounded-lg border border-line bg-white/70 p-3">
        <p class="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#5f6575]">Shared files</p>
        <ul class="space-y-1.5">
          <li v-for="(file, index) in chat.files" :key="file.id || index" class="flex flex-wrap items-center justify-between gap-2">
            <FilePreviewLink :file="file" compact />
            <button v-if="canApprove" type="button" class="btn btn-primary min-h-7! px-2.5! py-1! text-[11px]" :disabled="busy" @click="emit('approve')">Approve</button>
          </li>
        </ul>
      </div>
      <template v-for="day in days" :key="day.label">
        <p class="chat-day">{{ day.label }}</p>
        <div v-for="m in day.items" :key="m.id" :class="['chat-row', { mine: m.mine, 'is-pending': m.pending }]">
          <p class="chat-meta">
            <template v-if="m.mine">
              <time :datetime="m.at">{{ clock(m.at) }}</time><b>You</b>
              <span
                :class="['inline-flex items-center gap-1 text-[10px]', messageLifecycleState(m) === 'seen' ? 'text-[#1f86e0]' : 'text-[#8b91a0]']"
                :aria-label="messageLifecycleLabel(m)" role="img"
              >
                <Clock3 v-if="messageLifecycleState(m) === 'sending'" :size="14" />
                <Check v-else-if="messageLifecycleState(m) === 'sent'" :size="14" />
                <CheckCheck v-else :size="15" />
                <span>{{ messageLifecycleLabel(m) }}</span>
              </span>
            </template>
            <template v-else><b>{{ m.name }}</b><time :datetime="m.at">{{ clock(m.at) }}</time></template>
          </p>
          <div class="chat-bubble" :aria-busy="m.pending || undefined">
            <p v-if="m.body">{{ m.body }}</p>
            <ul v-if="m.attachments?.length" class="mt-2 space-y-1.5 border-t border-black/10 pt-2">
              <li v-for="(attachment, index) in m.attachments" :key="attachment.id || index"><FilePreviewLink :file="attachment" compact /></li>
            </ul>
          </div>
        </div>
      </template>
    </div>
    <div>
      <form class="chat-compose" @submit.prevent="send">
        <button type="button" class="chat-tool" :aria-label="`Mention ${name}`" title="Mention" @click="mention"><AtSign :size="18" /></button>
        <textarea ref="box" v-model="draft" class="neu-input" rows="1" maxlength="2000" :aria-label="`Message to ${name}`" placeholder="Type a message" :aria-describedby="chat.canReply ? undefined : 'chat-reply-note'" @keydown="onKey" />
        <button class="chat-send" :disabled="busy || !draft.trim() || !chat.canReply" aria-label="Send message"><SendHorizontal :size="18" /></button>
      </form>
      <p v-if="!chat.canReply" id="chat-reply-note" class="px-4 pb-3 text-xs text-[#5f6575]" role="note">You can write your message here now. Sending opens once messaging is available for this conversation.</p>
    </div>
  </div>
</template>
