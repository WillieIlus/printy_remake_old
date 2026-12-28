<script setup lang="ts">
const id = Number(useRoute().params.id)
const detail = useResource(async () => (await api(`dashboard/partner/quotes/${id}/`)).quote)
const card = useResource(async () => (await api(`quote-cards/request/${id}/`)).quotes?.[0])
const q = computed<any>(() => detail.data.value)
const response = computed<any>(() => q.value?.latest_response)
const canPrice = computed(() => q.value && !q.value.managed_job && !['accepted', 'closed', 'rejected', 'cancelled'].includes(quoteStatus(q.value).status))
const { busy, run } = useAction()
const options = ref<any[] | null>(null)
const missing = ref<string[]>([])
const shopId = ref<number | null>(null)
const markup = ref(25)
const note = ref('')
const prepared = ref<any>(null)
const sent = ref<any>(null)
const declineReason = ref('')
const artworkNote = ref('')
const speeds = ref<any[]>([])
const speed = ref('standard')
// Older versions of printy_api do not send this.
const asked = computed<any>(() => q.value?.client_request || {})
const quantity = ref<number | null>(null)
const quantityEdited = ref(false)
watch(() => asked.value.quantity, (n) => {
  // Live reloads must not erase a manager's unsaved quantity draft.
  if (!quantityEdited.value) quantity.value = n || null
}, { immediate: true })
const newQuantity = computed(() => (quantity.value && quantity.value !== asked.value.quantity ? { quantity: quantity.value } : {}))
// Prices belong to one quantity. A new one has to be priced again.
watch(quantity, () => { options.value = null; prepared.value = null })
const share = ref<{ share_url: string; whatsapp_text: string } | null>(null)
const shareable = computed(() => ['sent', 'revised', 'modified', 'accepted'].includes(response.value?.status))
const reload = () => Promise.all([detail.reload(), card.reload()])
useQuoteNews(id, reload)

async function findPrices() {
  const result = await run(() => api(`dashboard/partner/quotes/${id}/shop-options/`, { method: 'POST', body: newQuantity.value }))
  if (!result) return
  prepared.value = null
  options.value = result.results || []
  missing.value = result.missing_fields || []
  shopId.value = options.value!.find(o => o.can_produce !== false)?.shop_id ?? null
}
async function prepare() {
  const option = options.value?.find(o => o.shop_id === shopId.value)
  if (!option) return
  const result = await run(() => api(`dashboard/partner/quotes/${id}/prepare/`, {
    method: 'POST',
    body: {
      shop: option.shop_id,
      pricing_snapshot: { currency: 'KES', selected_shops: [{ id: option.shop_id, slug: option.shop_slug, preview: option.preview_snapshot }] },
      markup_pct: String(markup.value),
      note: note.value,
      ...newQuantity.value,
    },
  }), 'Quote prepared. Review it, then send it to the client.')
  if (!result) return
  // The shop decides which speeds it offers, and printy_api prices each one with this markup.
  // A printy_api without client_request gets the price wrong when a faster quote is priced again.
  const query = { shop: option.shop_id, base_production_cost: result.printer_total, markup_pct: markup.value, quote_request: id }
  speeds.value = !q.value.client_request ? [] : await api('pricing/speed-options/', { query }).then(r => (r.options || []).filter((o: any) => o.client_price)).catch(() => [])
  speed.value = speeds.value.some(o => o.key === asked.value.speed) ? asked.value.speed : 'standard'
  // Shown last: the Send button must not be there before the speed is chosen.
  prepared.value = result
  reload()
}
async function send() {
  const body = speed.value === 'standard' ? {} : { speed_tier: speed.value }
  const result = await run(() => api(`dashboard/partner/quotes/${id}/send-to-client/`, { method: 'POST', body }), 'Quote sent to the client.')
  if (result) { sent.value = result; prepared.value = null; options.value = null; reload() }
}
async function decline() {
  if (await run(() => api(`dashboard/partner/quotes/${id}/decline/`, { method: 'POST', body: { reason: declineReason.value } }), 'Request declined.')) reload()
}
async function createShare() {
  share.value = await run(() => api(`quotes/${id}/share/`, { method: 'POST', body: {} })) || share.value
}
async function artwork(action: 'approve' | 'manager_holds' | 'request_changes') {
  const ok = await run(() => api(`quote-requests/${id}/artwork/`, { method: 'POST', body: { action, note: artworkNote.value } }), 'Artwork decision saved.')
  if (!ok) return
  if (response.value?.id) {
    const message = action === 'approve'
      ? 'Approved'
      : action === 'manager_holds'
        ? 'I already hold the artwork file.'
        : artworkNote.value.trim() ? `Changes requested: ${artworkNote.value.trim()}` : 'Changes requested on the artwork.'
    await sendChat('manager', quoteChat('manager', q.value), message).catch(() => null)
  }
  reload()
}

type BreakdownItem = { key: string; label: string; unitLabel: string; side?: string; qty: number; unitPrice: number }
const breakdown = ref<BreakdownItem[]>([])
const breakdownSource = computed<any>(() => (
  prepared.value?.preview_snapshot
  || prepared.value?.pricing_snapshot
  || response.value?.pricing_snapshot?.selected_shops?.[0]?.preview
  || response.value?.pricing_snapshot
  || q.value?.pricing_snapshot
  || {}
))
function num(value: any): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : 0
}
watch(breakdownSource, (src) => {
  if (!src) return
  const paperQty = num(src.sheets ?? src.paper_sheets ?? src.paper_count ?? src.quantity ?? asked.value?.quantity ?? 0)
  const paperUnit = num(src.paper_unit_price ?? src.sheet_price ?? src.paper_price_per_sheet ?? 0)
  const lamQty = num(src.laminated_sheets ?? src.lamination_sheets ?? src.lamination_count ?? 0)
  const lamUnit = num(src.lamination_unit_price ?? src.lamination_price_per_sheet ?? 0)
  const lamSides = src.lamination_sides || src.lamination_type || ''
  const finQty = num(src.finishing_qty ?? src.finishing_count ?? (num(src.finishing_cost) > 0 ? 1 : 0))
  const finUnit = num(src.finishing_unit_price ?? src.finishing_cost ?? 0)
  const cutQty = num(src.cutting_qty ?? src.cutting_count ?? (num(src.cutting_cost) > 0 ? 1 : 0))
  const cutUnit = num(src.cutting_unit_price ?? src.cutting_cost ?? 0)
  breakdown.value = [
    { key: 'paper', label: 'Paper', unitLabel: 'sheets', qty: paperQty, unitPrice: paperUnit },
    { key: 'lamination', label: 'Lamination', unitLabel: 'sheets', side: lamSides ? words(String(lamSides).toLowerCase()) : 'Single / Double', qty: lamQty, unitPrice: lamUnit },
    { key: 'finishing', label: 'Finishing', unitLabel: 'pcs', qty: finQty, unitPrice: finUnit },
    { key: 'cutting', label: 'Cutting', unitLabel: 'cuts', qty: cutQty, unitPrice: cutUnit },
  ]
}, { immediate: true })
const breakdownTotal = computed(() => breakdown.value.reduce((sum, item) => sum + item.qty * item.unitPrice, 0))
</script>
<template>
  <AppShell>
    <DataState :loading="detail.loading.value" :error="detail.error.value" @retry="reload">
      <template v-if="q">
        <PageHeader back="/manager/quotes" :kicker="q.code" :title="card.data.value?.spec?.summary || words(q.product) || 'Print request'" :subtitle="`Client: ${q.client_name || q.customer_name}`"><StatusBadge v-bind="quoteStatus(q)" /></PageHeader>
        <section v-if="q.ticket?.stages" class="app-surface role-info-card mb-5 p-5"><StageList :stages="q.ticket.stages" /></section>
        <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div class="space-y-5">
            <section v-if="asked.speed || asked.delivery_location || asked.notes" class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">What the client asked for</h2>
              <dl class="role-display mt-3 grid gap-x-8 gap-y-2 rounded-lg p-3 text-sm sm:grid-cols-2">
                <div v-if="asked.speed" class="flex justify-between gap-3"><dt class="text-muted">Speed</dt><dd class="font-bold text-ink">{{ words(asked.speed) }}</dd></div>
                <div v-if="asked.delivery_location" class="flex justify-between gap-3"><dt class="text-muted">Delivery area</dt><dd class="text-right text-ink">{{ asked.delivery_location }}</dd></div>
                <div v-if="asked.notes" class="sm:col-span-2"><dt class="text-muted">Notes</dt><dd class="whitespace-pre-line text-ink">{{ asked.notes }}</dd></div>
              </dl>
            </section>
            <section v-if="canPrice" class="app-surface role-action-card price-card-needs-you relative overflow-hidden p-5">
              <span class="new-ribbon">Needs you</span>
              <div class="flex flex-wrap items-center justify-between gap-3 pr-24"><h2 class="font-bold text-white">Price this request</h2><button type="button" class="btn btn-primary" :disabled="busy" @click="findPrices">{{ options ? 'Refresh prices' : 'Find production prices' }}</button></div>
              <div v-if="asked.quantity" class="mt-3 flex flex-wrap items-center gap-3">
                <label class="label mb-0" for="qty">Quantity</label>
                <input id="qty" v-model.number="quantity" type="number" min="1" class="field w-32!" @input="quantityEdited = true">
                <span v-if="quantity && quantity !== asked.quantity" class="text-sm text-muted">The order is for {{ asked.quantity }}. It changes to {{ quantity }} when you send the new price.</span>
              </div>
              <p v-if="options && !options.length" class="mt-3 text-sm text-muted">No print shop can price this yet.<span v-if="missing.length"> Missing: {{ missing.join(', ') }}.</span></p>
              <form v-if="options?.length" class="mt-4 space-y-3" @submit.prevent="prepare">
                <label v-for="o in options" :key="o.shop_id" class="flex cursor-pointer items-center gap-3 rounded-lg border border-line p-3">
                  <input v-model="shopId" type="radio" :value="o.shop_id" :disabled="o.can_produce === false">
                  <span class="min-w-0 flex-1"><b class="block text-sm text-ink">{{ o.name }}</b><span class="text-xs text-muted">{{ o.estimated_turnaround ? `Turnaround ${o.estimated_turnaround}` : o.can_produce === false ? 'Cannot produce this' : '' }}</span></span>
                  <span class="text-sm font-bold tabular-nums text-ink">{{ money(o.production_cost) }}</span>
                </label>
                <div class="grid gap-3 sm:grid-cols-[140px_1fr]">
                  <div><label class="label" for="markup">Markup %</label><input id="markup" v-model.number="markup" type="number" min="0" step="0.5" class="field" required></div>
                  <div><label class="label" for="qnote">Note to client</label><input id="qnote" v-model="note" class="field"></div>
                </div>
                <button class="btn btn-primary" :disabled="busy || !shopId">Prepare quote</button>
              </form>
              <dl v-if="prepared" class="role-display mt-4 space-y-1 rounded-lg p-4 text-sm">
                <!-- Older versions of printy_api send only the cost and the markup, not what each side is paid. -->
                <div class="flex justify-between"><dt>{{ prepared.printer_payout ? 'Printer gets' : 'Printer total' }}</dt><dd>{{ money(prepared.printer_payout ?? prepared.printer_total) }}</dd></div>
                <div class="flex justify-between"><dt>{{ prepared.manager_payout ? 'You get' : 'Your markup' }}</dt><dd>{{ money(prepared.manager_payout ?? prepared.markup_amount) }}</dd></div>
                <div class="flex justify-between"><dt>Printy fee</dt><dd>{{ money(prepared.printy_fee) }}</dd></div>
                <div class="flex justify-between font-bold text-ink"><dt>Client pays</dt><dd>{{ money(prepared.manager_total_to_client) }}</dd></div>
                <fieldset v-if="speeds.length > 1" class="space-y-2 pt-3">
                  <legend class="label">Speed to quote</legend>
                  <label v-for="o in speeds" :key="o.key" class="flex cursor-pointer items-center gap-3 rounded-lg border border-line bg-surface p-3">
                    <input v-model="speed" type="radio" :value="o.key">
                    <span class="flex-1"><b class="block text-ink">{{ o.label }}</b><span class="text-xs text-muted">About {{ o.turnaround_hours }} working hours</span></span>
                    <span class="font-bold tabular-nums text-ink">{{ money(o.client_price) }}</span>
                  </label>
                  <p class="text-xs text-muted">The client sees every speed here and can switch before paying.</p>
                </fieldset>
                <p v-if="asked.speed && asked.speed !== 'standard' && !speeds.some(o => o.key === asked.speed)" class="text-sm text-danger">The client asked for {{ words(asked.speed).toLowerCase() }}, and this shop does not offer it. Tell the client, or pick another shop.</p>
                <button type="button" class="btn btn-primary mt-3 w-full" :disabled="busy" @click="send">Send to client</button>
              </dl>
              <button v-else-if="['draft', 'pending'].includes(response?.status)" type="button" class="btn btn-primary mt-4" :disabled="busy" @click="send">Send prepared quote ({{ money(response.total) }})</button>
            </section>
            <section v-if="sent?.claim_token || sent?.client_invite_token" class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Client has no account yet</h2>
              <p class="mt-2 break-all text-sm text-muted">Share this link so they can set a password: <NuxtLink :to="`/client-invite?token=${sent.client_invite_token || sent.claim_token}`" class="text-action underline">/client-invite?token={{ sent.client_invite_token || sent.claim_token }}</NuxtLink></p>
            </section>
            <QuoteMessages v-if="response && (response.conversation?.length || shareable)" :quote="q" role="manager" :can-approve="!q.artwork?.approved && Boolean(q.attachments?.length)" @sent="detail.reload" @approve="artwork('approve')" />
            <section class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Artwork</h2>
              <p class="mt-2 text-sm text-muted">{{ q.artwork?.approved ? 'Approved.' : q.artwork?.reference || words(q.artwork?.review?.state || q.artwork?.state) }}</p>
              <ul class="mt-2 space-y-2 text-sm"><li v-for="a in q.attachments" :key="a.id"><FilePreviewLink :file="a" quote-attachment label="Preview artwork" thumbnail /></li></ul>
              <div v-if="!q.artwork?.approved && (!q.managed_job || q.attachments?.length)" class="mt-3 space-y-2">
                <input v-model="artworkNote" class="field" aria-label="Artwork note" placeholder="Note (needed when asking for changes)">
                <div class="flex flex-wrap gap-2">
                  <button type="button" class="btn btn-primary" :disabled="busy || !q.attachments?.length" @click="artwork('approve')">Approve file</button>
                  <button type="button" class="btn btn-quiet" :disabled="busy || !q.attachments?.length" @click="artwork('request_changes')">Request changes</button>
                  <button type="button" class="btn btn-quiet" :disabled="busy" @click="artwork('manager_holds')">I already hold the file</button>
                </div>
              </div>
            </section>
          </div>
          <aside class="space-y-5">
            <ClientLink v-if="q.client_phone" :request-id="id" />
            <section v-if="shareable" class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Share this quote</h2>
              <button type="button" class="btn btn-secondary mt-3" :disabled="busy" @click="createShare">{{ share ? 'Create a new link' : 'Create share link' }}</button>
              <ShareLinkCard
                v-if="share"
                class="mt-3 border-0 bg-canvas p-0"
                title="Send this quote on WhatsApp"
                hint="The client sees the price and timeline only — no shop or cost details."
                :text="share.whatsapp_text"
                :url="share.share_url"
              />
              <p v-if="share" class="mt-2 break-all text-xs text-muted">{{ share.share_url }}</p>
            </section>
            <section class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Money</h2>
              <div class="role-display mt-3 rounded-lg p-3 text-sm">
                <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Production breakdown</p>
                <div class="space-y-2.5">
                  <div v-for="item in breakdown" :key="item.key" class="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-2 last:border-b-0 last:pb-0">
                    <div class="min-w-0">
                      <p class="font-medium text-ink">{{ item.label }}<span v-if="item.key === 'lamination'" class="ml-1 text-[11px] font-normal text-muted">({{ item.side }})</span></p>
                      <p class="text-[11px] text-muted">{{ money(item.unitPrice) }} / {{ item.unitLabel }}</p>
                    </div>
                    <div class="flex items-center gap-2">
                      <select v-if="item.key === 'lamination'" v-model="item.side" class="field h-8! w-24! px-2! py-0! text-xs" aria-label="Lamination sides">
                        <option value="Single sided">Single</option>
                        <option value="Double sided">Double</option>
                      </select>
                      <input v-model.number="item.qty" type="number" min="0" step="1" class="field h-8! w-16! px-2! py-0! text-right text-xs tabular-nums" :aria-label="`${item.label} quantity`">
                      <span class="w-16 text-right font-medium tabular-nums text-ink">{{ money(item.qty * item.unitPrice) }}</span>
                    </div>
                  </div>
                </div>
                <div v-if="breakdownTotal > 0" class="mt-2.5 flex justify-between border-t border-line pt-2 text-xs font-semibold text-ink">
                  <span>Breakdown subtotal</span>
                  <span class="tabular-nums">{{ money(breakdownTotal) }}</span>
                </div>
              </div>
              <dl class="role-display mt-3 space-y-1 rounded-lg p-3 text-sm">
                <div class="flex justify-between"><dt class="text-muted">Client total</dt><dd class="font-bold text-ink">{{ money(q.client_total) }}</dd></div>
                <div v-if="response?.speed?.label" class="flex justify-between gap-3"><dt class="text-muted">Speed</dt><dd class="text-right text-ink">{{ response.speed.label }}<span v-if="response.speed.turnaround_hours" class="block text-xs text-muted">about {{ response.speed.turnaround_hours }} working hours</span></dd></div>
                <template v-if="q.printer_payout">
                  <div class="flex justify-between"><dt class="text-muted">Printer gets</dt><dd>{{ money(breakdownTotal > 0 ? breakdownTotal : q.printer_payout) }}</dd></div>
                  <div class="flex justify-between"><dt class="text-muted">Printy fee</dt><dd>{{ money(q.printy_fee) }}</dd></div>
                  <div class="flex justify-between"><dt class="text-muted">You get</dt><dd class="font-bold text-ink">{{ money(q.manager_payout) }}</dd></div>
                </template>
                <template v-else>
                  <div class="flex justify-between"><dt class="text-muted">Production</dt><dd>{{ money(breakdownTotal > 0 ? breakdownTotal : q.production_cost) }}</dd></div>
                  <div class="flex justify-between"><dt class="text-muted">Your margin</dt><dd>{{ money(q.manager_margin ?? q.gross_margin) }}</dd></div>
                </template>
              </dl>
              <NuxtLink v-if="q.managed_job" :to="`/manager/jobs/${q.managed_job.id}`" class="btn btn-primary mt-4 w-full">Open job</NuxtLink>
            </section>
            <section v-if="canPrice" class="app-surface role-info-card p-5">
              <details><summary class="cursor-pointer text-sm text-muted">Decline this request</summary>
                <form class="mt-2 space-y-2" @submit.prevent="decline"><input v-model="declineReason" class="field" aria-label="Reason for declining" placeholder="Reason shown to client" required><button class="btn btn-danger" :disabled="busy">Decline</button></form>
              </details>
            </section>
          </aside>
        </div>
      </template>
    </DataState>
  </AppShell>
</template>
