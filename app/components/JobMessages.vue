<script setup lang="ts">
import type { UiRole } from '~/composables/useAuth'
import type { Chat } from '~/composables/useChats'

// The chat on a job page. A manager sees two: one with the client, one with the printer.
const props = defineProps<{ jobId: number; role: UiRole; names?: Record<string, string | undefined>; summary?: string }>()
const { changed, contacts } = useLive()
const bundle = useResource(() => api(`managed-jobs/${props.jobId}/messages/`))
const chats = ref<Chat[]>([])
watch(() => [bundle.data.value, props.names, props.summary], () => { chats.value = jobChats(props.role, props.jobId, bundle.data.value, props.names, '', '', props.summary) })
const audience = ref('')
const chat = computed(() => chats.value.find(c => c.audience === audience.value) || chats.value[0])
const { busy, run } = useAction()
onMounted(loadContacts)
watchLiveChanges(changed, news => { if (news.some(n => n.managed_job_id === props.jobId)) { bundle.reload(); loadContacts() } })
watch(chat, c => { if (c && props.role !== 'admin') void markChatRead(c, props.role) }, { immediate: true })
async function send(body: string, done: () => void, fail: () => void) {
  const result = await run(() => sendChat(props.role, chat.value!, body))
  if (result) { bundle.data.value = result; done() }
  else fail()
}
</script>
<template>
  <section class="chat-shell chat-shell-job neu-surface neu-surface--shell">
    <h2 class="sr-only">Messages</h2>
    <DataState :loading="bundle.loading.value" :error="bundle.error.value" @retry="bundle.reload">
      <div v-if="chats.length > 1" class="chat-top">
        <div class="chat-tabs" role="group" aria-label="Who to message">
          <button v-for="c in chats" :key="c.key" type="button" :aria-pressed="c.key === chat?.key" @click="audience = c.audience">{{ contacts[c.key]?.name || c.name }}<NeumorphicBadge v-if="c.unread" class="chat-badge">{{ c.unread > 99 ? '99+' : c.unread }}</NeumorphicBadge></button>
        </div>
      </div>
      <ChatThread v-if="chat" :chat="chat" :busy="busy" @send="send" />
    </DataState>
  </section>
</template>
