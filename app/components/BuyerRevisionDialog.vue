<script setup lang="ts">
import { ArrowUpRight, X } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isBuyerQuoteUpdate, quoteIdForChange, type LiveChange } from '~/utils/realtime'
import { dateTime, money } from '~/utils/format'

const route = useRoute()
const auth = useAuth()
const { changed } = useLive()
const { formatRelative } = useRelativeTime()
const open = ref(false)
const loading = ref(false)
const error = ref('')
const quote = ref<any>(null)
const activeId = ref<number | null>(null)
const activeEvent = ref('')
const closeButton = ref<HTMLButtonElement>()
let request = 0

// Socket and polling can both report the same revision.  Keep event and
// response identities so a duplicate never opens a second modal after Close.
const handledEvents = new Set<string>()
const handledResponses = new Set<string>()
const pending = new Map<string, LiveChange>()

const response = computed<any>(() => quote.value?.latest_response)
const responseTime = computed(() => response.value?.sent_at || response.value?.created_at || quote.value?.updated_at)
const heading = computed(() => {
  if (['quote_revised', 'quote_price_updated', 'quote_date_updated'].includes(activeEvent.value)) return 'Your manager revised your quote'
  if (activeEvent.value === 'quote_sent') return 'Your manager sent you a quote'
  return 'Your quote has been updated'
})
const quoteTitle = computed(() => quote.value?.spec_summary?.[0]?.title || quote.value?.product || 'Print request')

function responseSignature(value: any): string {
  const latest = value?.latest_response
  return JSON.stringify({
    id: latest?.id ?? null,
    revision: latest?.revision_number ?? null,
    sent_at: latest?.sent_at ?? null,
    updated_at: latest?.updated_at ?? null,
    status: latest?.status ?? null,
    total: latest?.total ?? null,
    note: latest?.note ?? null,
    request_updated_at: value?.updated_at ?? null,
  })
}

function remember(set: Set<string>, value: string) {
  set.add(value)
  if (set.size > 200) set.delete(set.values().next().value!)
}

async function showQuote(id: number, event: string) {
  const current = ++request
  const wasOpenForId = open.value && activeId.value === id
  activeId.value = id
  activeEvent.value = event
  error.value = ''
  // Keep an already-visible quote in place while a duplicate response is
  // checked. For a new event, wait for the authorized response before opening;
  // a dismissed duplicate therefore never causes a loading-modal flash.
  if (!wasOpenForId) {
    quote.value = null
    open.value = false
  }
  loading.value = true
  try {
    // This is the buyer-authorized projection, not socket payload data. A
    // multi-role account in another workspace cannot use this dialog to read it.
    const payload = await api(`dashboard/client/quotes/${id}/`)
    if (current !== request) return
    const next = payload?.quote
    if (!next) throw new Error('The quote could not be loaded.')
    const fingerprint = `${id}:${responseSignature(next)}`
    if (handledResponses.has(fingerprint)) {
      if (open.value && activeId.value === id && quote.value) return
      open.value = false
      return
    }
    remember(handledResponses, fingerprint)
    quote.value = next
    open.value = true
  } catch (cause) {
    if (current !== request) return
    quote.value = null
    error.value = errorMessage(cause)
    open.value = true
  } finally {
    if (current === request) loading.value = false
  }
}

function close() {
  request += 1
  open.value = false
  loading.value = false
}

async function viewQuote() {
  const id = activeId.value
  close()
  if (id) await navigateTo(`/buyer/quotes/${id}`)
}

function retry() {
  if (activeId.value) void showQuote(activeId.value, activeEvent.value)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) close()
}

function processChange(change: LiveChange) {
  if (!isBuyerQuoteUpdate(change)) return
  const id = quoteIdForChange(change)
  if (!id) return
  const eventKey = String(change.notification_id || change.event_id || `${change.event}:${id}`)
  if (handledEvents.has(eventKey)) return
  // The global auth middleware normally resolves this before the page mounts.
  // If it has not, retain the event until the buyer role is known rather than
  // dropping a real revision or showing it in another workspace.
  if (auth.role.value !== 'buyer') {
    if (!auth.role.value) pending.set(eventKey, change)
    return
  }
  pending.delete(eventKey)
  remember(handledEvents, eventKey)
  void showQuote(id, change.event)
}

watchLiveChanges(changed, (news) => {
  // A manual Refresh deliberately replays old feed rows; it must not interrupt
  // the buyer with a popup for a revision they have already seen.
  for (const change of news) {
    if (!change.replay) processChange(change)
  }
})
watch(() => auth.role.value, (role) => {
  if (role === 'buyer') {
    const queued = [...pending.values()]
    pending.clear()
    queued.forEach(processChange)
  } else if (role) pending.clear()
})

watch(open, async (value) => {
  if (value) {
    await nextTick()
    closeButton.value?.focus()
  }
})
watch(() => route.path, () => { if (open.value || loading.value) close() })
onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  request += 1
  pending.clear()
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-[100] flex items-center justify-center bg-ink/45 p-4" @click.self="close">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="buyer-revision-title"
        data-testid="buyer-revision-dialog"
        class="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-[0_20px_70px_rgba(23,43,54,.28)]"
      >
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="mini-label">{{ activeEvent === 'quote_sent' ? 'New quote' : 'Quote update' }}</p>
            <h2 id="buyer-revision-title" class="mt-1 text-xl font-bold text-ink">{{ heading }}</h2>
          </div>
          <button ref="closeButton" type="button" class="btn btn-secondary btn-icon shrink-0" aria-label="Close quote update" @click="close"><X :size="18" /></button>
        </div>

        <p v-if="loading" class="mt-5 text-sm text-muted" role="status">Loading the latest quote…</p>
        <div v-else-if="error" class="mt-5" role="alert">
          <p class="text-sm text-danger">{{ error }}</p>
          <button type="button" class="btn btn-secondary mt-3" @click="retry">Try again</button>
        </div>
        <template v-else-if="quote">
          <p class="mt-5 text-sm font-semibold text-ink">{{ quoteTitle }}</p>
          <p v-if="response" class="mt-3 text-3xl font-bold tabular-nums text-ink">{{ money(response.total) }}</p>
          <p v-if="response?.note" class="mt-3 whitespace-pre-line text-sm text-muted">{{ response.note }}</p>
          <p v-if="responseTime" class="mt-4 text-xs text-muted">
            Updated <time :datetime="responseTime" :title="dateTime(responseTime)">{{ formatRelative(responseTime) }}</time>
          </p>
        </template>

        <div class="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" class="btn btn-secondary" @click="close">Later</button>
          <button type="button" class="btn btn-primary inline-flex items-center gap-2" @click="viewQuote">View quote <ArrowUpRight :size="16" /></button>
        </div>
      </section>
    </div>
  </Teleport>
</template>
