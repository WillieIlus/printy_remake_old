<script setup lang="ts">
import {
  productionBreakdownLines,
  productionBreakdownTotal,
  type ProductionBreakdownLine,
} from '~/utils/productionBreakdown'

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
  const result = await run(() => api(`dashboard/partner/quotes/${id}/shop-options/`, { method: 'POST', body: addonSpecs() }))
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
  // The sent price is the backend's prepared price. Locally adjusted breakdown
  // quantities were only a what-if, so the Money card goes back to backend numbers.
  if (result) { sent.value = result; prepared.value = null; options.value = null; resetBreakdownEdits(); reload() }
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

// The Money breakdown is the backend's own pricing, never fields guessed here:
// shop-options rows carry `preview_snapshot` (paper / printing / finishings with
// per-sheet prices), `cost_lines` and `production_breakdown`. The selected
// shop's option wins; the last priced option is kept after sending so the card
// does not fall back to blank/zero rows; saved snapshots are the last resort.
const selectedOption = computed<any>(() => options.value?.find(o => o.shop_id === shopId.value) || null)
const pricedBreakdown = ref<any>(null)
watch(selectedOption, (option) => {
  if (option && (option.preview_snapshot || option.cost_lines || option.production_breakdown)) {
    pricedBreakdown.value = { ...option }
  }
}, { immediate: true })
watch(shopId, () => resetBreakdownEdits())
watch(quantity, () => { pricedBreakdown.value = null; resetBreakdownEdits() })

// Optional finishing the client may not know to ask for. Adding it re-prices
// through the backend engine (shop-options / preview-pricing specs), so the
// line, its price and the prepared quote all come from the printer's rates.
const addLamination = ref(false)
const laminationType = ref<'matt-lamination' | 'gloss-lamination' | 'soft-touch-lamination'>('matt-lamination')
const addRoundCorners = ref(false)
const addonBusy = ref(false)
const addonUnavailable = ref<string | null>(null)
function addonSpecs(): Record<string, any> {
  const specs: Record<string, any> = { ...newQuantity.value }
  if (addLamination.value) specs.lamination = laminationType.value
  if (addRoundCorners.value) {
    specs.corner_rounding = true
    specs.finishings = [{ slug: 'corner-rounding' }]
  }
  return specs
}

const backendBreakdown = ref<any>(null)
const backendBreakdownFor = ref<string | null>(null)
async function loadBackendBreakdown() {
  const quoteId = q.value?.id
  if (!quoteId) return
  // A sent/prepared quote only: preview-pricing re-prices the request's spec
  // with the backend engine, so its lines reconcile with the totals below.
  // Before any price exists there is nothing truthful to show yet.
  if (!response.value?.id && !q.value.printer_payout && !q.value.production_cost && !prepared.value) return
  const shop = response.value?.shop ?? shopId.value
  const key = `${quoteId}:${asked.value.quantity ?? ''}:${shop ?? ''}:${addLamination.value ? laminationType.value : ''}:${addRoundCorners.value ? 'corners' : ''}`
  if (backendBreakdownFor.value === key) return
  backendBreakdownFor.value = key
  try {
    const specs = addonSpecs()
    const body: Record<string, any> = {}
    if (shop) body.shop_id = shop
    if (Object.keys(specs).length) body.specs = specs
    const result = await api(`dashboard/manager/quote-requests/${id}/preview-pricing/`, { method: 'POST', body })
    backendBreakdown.value = result?.breakdown || result?.eligible_shops?.find((s: any) => s.cost_lines) || null
  } catch {
    backendBreakdown.value = null
  }
}
watch(
  () => [q.value?.id ?? null, asked.value.quantity ?? null, response.value?.id ?? null] as const,
  ([quoteId]) => {
    if (quoteId && !selectedOption.value && !pricedBreakdown.value) void loadBackendBreakdown()
  },
  { immediate: true },
)

// Quantities are adjustable (numbers only — unit prices are the backend's).
const breakdownQtyEdits = ref<Record<string, number>>({})
const breakdownEdited = ref(false)
function resetBreakdownEdits() {
  breakdownQtyEdits.value = {}
  breakdownEdited.value = false
}
function onBreakdownQty(key: string, event: Event) {
  const value = Math.max(0, Math.floor(Number((event.target as HTMLInputElement).value) || 0))
  breakdownQtyEdits.value = { ...breakdownQtyEdits.value, [key]: value }
  breakdownEdited.value = true
}
const baseBreakdown = computed<ProductionBreakdownLine[]>(() => productionBreakdownLines(
  selectedOption.value,
  pricedBreakdown.value,
  prepared.value,
  backendBreakdown.value,
  response.value?.response_snapshot,
  response.value,
  q.value,
))
const breakdown = computed<ProductionBreakdownLine[]>(() => baseBreakdown.value.map(item => ({
  ...item,
  quantity: breakdownQtyEdits.value[item.key] ?? item.quantity,
})))
const breakdownTotal = computed(() => productionBreakdownTotal(breakdown.value))
// What the breakdown adds up to, with the manager's adjusted numbers counting
// only after they actually change one. Untouched, the backend's own split
// figures stand (printer payout can differ from the raw production subtotal
// by the printer-side fee component).
const moneyPrinterGets = computed(() => {
  if (breakdownEdited.value) return breakdownTotal.value
  const backend = q.value?.printer_payout ?? prepared.value?.printer_payout
  return backend !== null && backend !== undefined ? backend : (breakdownTotal.value || q.value?.production_cost)
})
const moneyProduction = computed(() => {
  if (breakdownEdited.value) return breakdownTotal.value
  return q.value?.production_cost ?? prepared.value?.printer_total ?? (breakdownTotal.value || null)
})
// Before sending, the saved quote has no client total yet; the prepared
// (backend-priced) quote does, so the Money card shows the same figures.
const moneyClientTotal = computed(() => q.value?.client_total ?? prepared.value?.manager_total_to_client ?? prepared.value?.client_total ?? null)
const moneyMargin = computed(() => q.value?.manager_margin ?? q.value?.gross_margin ?? prepared.value?.manager_payout ?? prepared.value?.markup_amount ?? null)
const hasLaminationLine = computed(() => baseBreakdown.value.some(item => item.component === 'lamination'))
const hasRoundCornersLine = computed(() => baseBreakdown.value.some(item => item.component === 'round_corners'))

// Re-price with the optional finishing through shop-options, exactly like
// Find production prices. On any failure the previous pricing is restored
// untouched — an add-on is only ever shown at the backend's own price.
async function refreshAddonPricing(): Promise<boolean> {
  const shop = shopId.value ?? response.value?.shop ?? null
  addonUnavailable.value = null
  if (!shop) {
    addonUnavailable.value = 'This finishing will be priced when you run Find production prices.'
    return true
  }
  if (addonBusy.value) return false
  const previous = { options: options.value, priced: pricedBreakdown.value, prepared: prepared.value }
  addonBusy.value = true
  try {
    const result = await api(`dashboard/partner/quotes/${id}/shop-options/`, { method: 'POST', body: addonSpecs() })
    const rows = result.results || []
    const row = rows.find((o: any) => o.shop_id === shop)
    const lines = productionBreakdownLines(row)
    const missingAddons: string[] = []
    if (addLamination.value && !lines.some(item => item.component === 'lamination')) missingAddons.push('lamination')
    if (addRoundCorners.value && !lines.some(item => item.component === 'round_corners')) missingAddons.push('round corners')
    if (!row || row.can_produce === false || missingAddons.length) {
      options.value = previous.options
      pricedBreakdown.value = previous.priced
      prepared.value = previous.prepared
      addonUnavailable.value = missingAddons.length
        ? `This printer can't price ${missingAddons.join(' and ')} yet — price unchanged.`
        : 'This printer cannot produce it with that finishing — price unchanged.'
      return false
    }
    options.value = rows
    missing.value = result.missing_fields || []
    if (!shopId.value) shopId.value = shop
    pricedBreakdown.value = { ...row }
    prepared.value = null
    resetBreakdownEdits()
    return true
  } catch {
    options.value = previous.options
    pricedBreakdown.value = previous.priced
    prepared.value = previous.prepared
    addonUnavailable.value = 'The printer could not be priced just now — price unchanged.'
    return false
  } finally {
    addonBusy.value = false
  }
}
async function onAddonToggle(kind: 'lamination' | 'corners', event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  const prior = { lamination: addLamination.value, corners: addRoundCorners.value }
  if (kind === 'lamination') addLamination.value = checked
  else addRoundCorners.value = checked
  if (!await refreshAddonPricing()) {
    addLamination.value = prior.lamination
    addRoundCorners.value = prior.corners
  }
}
async function onLaminationTypeChange() {
  if (!addLamination.value) return
  if (!await refreshAddonPricing()) addonUnavailable.value = 'That lamination could not be priced — price unchanged.'
}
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
              <div v-if="breakdown.length" class="role-display mt-3 rounded-lg p-3 text-sm">
                <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Production breakdown</p>
                <div class="space-y-2.5">
                  <div v-for="item in breakdown" :key="item.key" class="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-2 last:border-b-0 last:pb-0">
                    <div class="min-w-0">
                      <p class="font-medium text-ink">{{ item.label }}<span v-if="item.sideLabel" class="ml-1 text-[11px] font-normal text-muted">({{ item.sideLabel }})</span></p>
                      <p v-if="item.detail" class="text-[11px] text-muted">{{ item.detail }}</p>
                      <p class="text-[11px] text-muted">{{ money(item.unitPrice) }} / {{ item.unitLabel }}</p>
                      <p v-if="item.paperUnitPrice !== undefined && item.printingUnitPrice !== undefined" class="text-[11px] text-muted">Paper {{ money(item.paperUnitPrice) }} + Printing {{ money(item.printingUnitPrice) }}</p>
                    </div>
                    <div class="flex items-center gap-2">
                      <input
                        v-if="item.editable"
                        :value="item.quantity"
                        type="number"
                        min="0"
                        step="1"
                        class="field h-8! w-16! px-2! py-0! text-right text-xs tabular-nums"
                        :aria-label="`${item.label} quantity`"
                        @input="onBreakdownQty(item.key, $event)"
                      >
                      <span v-else class="w-16 text-right text-xs tabular-nums text-muted">{{ item.quantity }} {{ item.unitLabel }}</span>
                      <span class="w-16 text-right font-medium tabular-nums text-ink">{{ money(item.quantity * item.unitPrice) }}</span>
                    </div>
                  </div>
                </div>
                <div class="mt-2.5 flex justify-between border-t border-line pt-2 text-xs font-semibold text-ink">
                  <span>Breakdown subtotal</span>
                  <span class="tabular-nums">{{ money(breakdownTotal) }}</span>
                </div>
                <p v-if="breakdownEdited" class="mt-1.5 text-[11px] text-muted">Quantities adjusted above — the subtotal follows your numbers. Unit prices are the printer's from the backend pricing.</p>
              </div>
              <p v-else-if="q.printer_payout || q.production_cost" class="mt-3 text-xs text-muted">Production breakdown is available after Find production prices.</p>
              <div v-if="breakdown.length || canPrice" class="mt-3 rounded-lg border border-line p-3 text-sm">
                <p class="text-xs font-semibold uppercase tracking-wide text-muted">Add finishing</p>
                <p class="mt-1 text-xs text-muted">The client may not know to ask — add it here and the printer's price updates.</p>
                <div class="mt-2.5 space-y-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label class="flex items-center gap-2 font-medium text-ink" :class="{ 'opacity-60': hasLaminationLine && !addLamination }">
                      <input
                        type="checkbox"
                        class="accent-[#d64225]"
                        :checked="addLamination || hasLaminationLine"
                        :disabled="addonBusy || (hasLaminationLine && !addLamination)"
                        @change="onAddonToggle('lamination', $event)"
                      >
                      Lamination
                    </label>
                    <select
                      v-if="addLamination"
                      v-model="laminationType"
                      class="field h-8! w-36! px-2! py-0! text-xs"
                      aria-label="Lamination type"
                      :disabled="addonBusy"
                      @change="onLaminationTypeChange"
                    >
                      <option value="matt-lamination">Matt</option>
                      <option value="gloss-lamination">Gloss</option>
                      <option value="soft-touch-lamination">Soft touch</option>
                    </select>
                    <span v-else-if="hasLaminationLine" class="text-[11px] text-muted">already in the price</span>
                  </div>
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <label class="flex items-center gap-2 font-medium text-ink" :class="{ 'opacity-60': hasRoundCornersLine && !addRoundCorners }">
                      <input
                        type="checkbox"
                        class="accent-[#d64225]"
                        :checked="addRoundCorners || hasRoundCornersLine"
                        :disabled="addonBusy || (hasRoundCornersLine && !addRoundCorners)"
                        @change="onAddonToggle('corners', $event)"
                      >
                      Round corners
                    </label>
                    <span v-if="hasRoundCornersLine && !addRoundCorners" class="text-[11px] text-muted">already in the price</span>
                    <span v-else-if="addonBusy" class="text-[11px] text-muted">Pricing…</span>
                  </div>
                </div>
                <p v-if="addonUnavailable" class="mt-2 text-xs text-danger">{{ addonUnavailable }}</p>
              </div>
              <dl class="role-display mt-3 space-y-1 rounded-lg p-3 text-sm">
                <div class="flex justify-between"><dt class="text-muted">Client total</dt><dd class="font-bold text-ink">{{ money(moneyClientTotal) }}</dd></div>
                <div v-if="response?.speed?.label" class="flex justify-between gap-3"><dt class="text-muted">Speed</dt><dd class="text-right text-ink">{{ response.speed.label }}<span v-if="response.speed.turnaround_hours" class="block text-xs text-muted">about {{ response.speed.turnaround_hours }} working hours</span></dd></div>
                <template v-if="q.printer_payout">
                  <div class="flex justify-between"><dt class="text-muted">Printer gets</dt><dd>{{ money(moneyPrinterGets) }}</dd></div>
                  <div class="flex justify-between"><dt class="text-muted">Printy fee</dt><dd>{{ money(q.printy_fee) }}</dd></div>
                  <div class="flex justify-between"><dt class="text-muted">You get</dt><dd class="font-bold text-ink">{{ money(q.manager_payout) }}</dd></div>
                </template>
                <template v-else>
                  <div class="flex justify-between"><dt class="text-muted">Production</dt><dd>{{ money(moneyProduction) }}</dd></div>
                  <div class="flex justify-between"><dt class="text-muted">Your margin</dt><dd>{{ money(moneyMargin) }}</dd></div>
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
