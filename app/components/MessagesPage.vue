<script setup lang="ts">
import type { UiRole } from '~/composables/useAuth'
import { mergeQuoteMessage, type Chat } from '~/composables/useChats'
import { jobIdForChange, quoteIdForChange } from '~/utils/realtime'

const props = defineProps<{ role: UiRole }>()
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const { changed, contacts } = useLive()
const { formatRelative } = useRelativeTime()
const chats = ref<Chat[]>([])
const loaded = useResource(async () => { chats.value = await loadChats(props.role); return true })
const { busy, run } = useAction()

const nameOf = (c: Chat) => contacts.value[c.key]?.name || c.name
// The messages of a quote load when it is opened; until then printy_api gives the count.
const unreadOf = (c: Chat) => (c.key.startsWith('quote:') ? contacts.value[c.key]?.unread || 0 : c.unread)
const mentionsOf = (c: Chat) => c.messages.filter(m => !m.mine && !m.readAt && mentions(m.body, auth.user.value?.name)).length

// Chats somebody has written in come first. Untouched ones wait below them.
const started = (c: Chat) => +(c.key.startsWith('quote:') || c.messages.length > 0)
const newest = (a: Chat, b: Chat) => started(b) - started(a) || b.at.localeCompare(a.at)

type Tab = 'all' | 'unread' | 'mentions'
const TABS: [Tab, string][] = [['all', 'All'], ['unread', 'Unread'], ['mentions', 'Mentions']]
const tab = ref<Tab>('all')
const search = ref('')
const totals = computed(() => ({ all: 0, unread: chats.value.filter(unreadOf).length, mentions: chats.value.reduce((n, c) => n + mentionsOf(c), 0) }))
const shown = computed(() => chats.value
  // The open chat stays in the list while its last unread message is being read.
  .filter(c => tab.value === 'all' || c.key === openKey.value || (tab.value === 'unread' ? unreadOf(c) : c.messages.some(m => !m.mine && mentions(m.body, auth.user.value?.name))))
  .filter(c => `${nameOf(c)} ${c.topic}`.toLowerCase().includes(search.value.trim().toLowerCase()))
  .sort(newest))

// On a phone the list and the chat are two screens. On a wide screen the newest chat is open from the start.
const wide = ref(false)
const picked = computed(() => String(route.query.chat || ''))
const openKey = computed(() => picked.value || (wide.value ? [...chats.value].sort(newest)[0]?.key || '' : ''))
const open = computed(() => chats.value.find(c => c.key === openKey.value))
onMounted(() => {
  const query = window.matchMedia('(min-width: 768px)')
  const set = () => { wide.value = query.matches }
  set()
  query.addEventListener('change', set)
  onBeforeUnmount(() => query.removeEventListener('change', set))
})
const pick = (key?: string) => router[picked.value && key ? 'replace' : 'push']({ query: { ...route.query, chat: key } })

function put(next: Chat) {
  const i = chats.value.findIndex(c => c.key === next.key)
  if (i >= 0) chats.value[i] = { ...next, name: chats.value[i]!.name, topic: chats.value[i]!.topic }
}
/** Reloads one job (both of its chats) or one quote. */
async function refresh(kind: 'job' | 'quote', id: number, bundle?: any) {
  if (kind === 'quote') return put(await loadQuoteChat(props.role, id))
  jobChats(props.role, id, bundle || await api(`managed-jobs/${id}/messages/`)).forEach(put)
}
/** Fetches the open chat after an event and marks it read. */
async function opened(fetch = true) {
  const c = open.value
  if (!c) return
  if (fetch) await refresh(c.key.startsWith('job:') ? 'job' : 'quote', c.id).catch(() => {})
  const now = chats.value.find(x => x.key === c.key)
  if (now && props.role !== 'admin') await markChatRead(now, props.role)
}
watch(() => open.value?.key, () => opened())
watchLiveChanges(changed, async (news) => {
  const jobs = new Set(news.map(jobIdForChange).filter((id): id is number => id !== null && chats.value.some(c => c.key.startsWith(`job:${id}:`))))
  const quotes = new Set(news.map(quoteIdForChange).filter((id): id is number => id !== null && chats.value.some(c => c.key === `quote:${id}`)))
  // A job, quote, or an older notification without ids may have started a new
  // card. Reload the authorized list instead of assuming it is already open.
  const shouldReload = news.some(n => {
    const jobId = jobIdForChange(n)
    const quoteId = quoteIdForChange(n)
    return (!jobId && !quoteId)
      || (jobId !== null && !jobs.has(jobId))
      || (quoteId !== null && !quotes.has(quoteId))
  })
  if (shouldReload) await loaded.reload()
  await Promise.all([...[...jobs].map(id => refresh('job', id)), ...[...quotes].map(id => refresh('quote', id)), loadContacts()]).catch(() => {})
  opened(false)
})
async function send(body: string, done: () => void, fail: () => void) {
  const c = open.value!
  const result = await run(() => sendChat(props.role, c, body))
  if (!result) { fail(); return }
  // Reconcile the persisted response before removing the optimistic row. If
  // the follow-up refresh fails, the sent message remains visible locally.
  if (c.key.startsWith('job:')) jobChats(props.role, c.id, result).forEach(put)
  else {
    mergeQuoteMessage(c, props.role, result)
    put(c)
  }
  done()
  await refresh(c.key.startsWith('job:') ? 'job' : 'quote', c.id, c.key.startsWith('job:') ? result : undefined).catch(() => {})
}
const EMPTY: Record<UiRole, string> = {
  buyer: 'No chats yet. You can write to your print manager once they send you a quote.',
  manager: 'No chats yet. A chat opens when you send a client a quote, or when a job starts.',
  printer: 'No chats yet. You can write to the print manager once a job is assigned to your shop.',
  admin: 'No job conversations yet.',
}
</script>
<template>
  <div>
    <PageHeader title="Messages" :subtitle="role === 'admin' ? 'Read-only. Every conversation belongs to a job.' : role === 'printer' ? 'You write to the print manager. The manager writes to the client.' : 'Every conversation belongs to a job or a quote.'" />
    <section class="chat-shell neu-surface neu-surface--shell">
      <DataState :loading="loaded.loading.value" :error="loaded.error.value" :empty="!chats.length" :empty-text="EMPTY[role]" @retry="loaded.reload">
        <div :class="['chat-top', { 'max-md:hidden': picked }]">
          <div class="chat-tabs" role="group" aria-label="Filter chats">
            <button v-for="[key, label] in TABS" :key="key" type="button" :aria-pressed="tab === key" @click="tab = key">{{ label }}<span v-if="totals[key]" class="chat-badge">{{ totals[key] > 99 ? '99+' : totals[key] }}</span></button>
          </div>
          <input v-model="search" type="search" class="chat-search neu-input" aria-label="Search chats" placeholder="Search">
        </div>
        <div class="chat-panes">
          <ul :class="['chat-list neu-rail', { 'max-md:hidden': picked }]" aria-label="Chats">
            <li v-for="c in shown" :key="c.key">
              <NeumorphicListItem :class="['chat-item', { open: c.key === openKey, 'row-new': !!unreadOf(c) }]" :aria-current="c.key === openKey || undefined" @click="pick(c.key)">
                <ChatAvatar :name="nameOf(c)" :src="contacts[c.key]?.avatar_url" :online="contacts[c.key]?.online" :size="46" />
                <span class="min-w-0 flex-1"><b class="block truncate">{{ nameOf(c) }}</b><span class="block truncate text-xs text-[#5f6575]">{{ c.topic }}</span></span>
                <time v-if="c.at" :datetime="c.at" class="shrink-0 text-[10px] text-[#5f6575]">{{ formatRelative(c.at) }}</time>
                <NeumorphicBadge v-if="mentionsOf(c)" class="chat-badge mention" :aria-label="`${mentionsOf(c)} unread mentions`">@ {{ mentionsOf(c) }}</NeumorphicBadge>
                <NeumorphicBadge v-else-if="unreadOf(c)" class="chat-badge" :aria-label="`${unreadOf(c)} unread`">{{ unreadOf(c) > 99 ? '99+' : unreadOf(c) }}</NeumorphicBadge>
              </NeumorphicListItem>
            </li>
            <li v-if="!shown.length" class="px-5 py-8 text-center text-sm text-[#5f6575]">{{ search ? 'No chat matches your search.' : tab === 'unread' ? 'You have read everything.' : 'Nobody has mentioned you.' }}</li>
          </ul>
          <ChatThread v-if="open" :class="{ 'max-md:hidden': !picked }" :chat="open" :busy="busy" link back @send="send" @back="pick()" />
        </div>
      </DataState>
    </section>
  </div>
</template>
