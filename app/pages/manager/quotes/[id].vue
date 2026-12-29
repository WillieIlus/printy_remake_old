<script setup lang="ts">
import {
  productionBreakdownLines,
  productionBreakdownTotal,
  type ProductionBreakdownLine,
} from '~/utils/productionBreakdown'
import { buildLiveSummary, missingAddons } from '~/utils/quotePricing'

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
// Every pricing input — quantity, printer, markup, finishings — feeds the
// one recalculation (refreshPricing, below). Prices belong to the inputs
// they were calculated for; changing any of them re-prices.
watch(quantity, () => onPricingInputsChanged())
watch(markup, () => onPricingInputsChanged())
watch(shopId, () => onPricingInputsChanged())
watch(() => q.value?.id, (quoteId) => {
  if (quoteId && canPrice.value && !options.value) schedulePricing()
}, { immediate: true })
const share = ref<{ share_url: string; whatsapp_text: string } | null>(null)
const shareable = computed(() => ['sent', 'revised', 'modified', 'accepted'].includes(response.value?.status))
const reload = () => Promise.all([detail.reload(), card.reload()])
useQuoteNews(id, reload)

// --- One pricing workspace, one authoritative calculation -------------------
// Quantity, printer, specs, lamination, round corners and markup all feed a
// single debounced, race-guarded recalculation: shop-options for the shop
// list, preview-pricing for the live totals. Prepare freezes the same
// calculation; send-to-client re-validates it server-side. No total is ever
// kept in two places, and a stale response can never overwrite a newer one.
const submitting = ref(false)
const pricingBusy = ref(false)
const pricingStale = ref(false)
const pricingError = ref<string | null>(null)
const optionsKey = ref<string | null>(null)
const preparedSignature = ref<string | null>(null)
const livePreview = ref<any>(null)
const livePreviewSignature = ref<string | null>(null)
let pricingSeq = 0
let pricingTimer: ReturnType<typeof setTimeout> | null = null

function specKey(): string {
  return JSON.stringify({
    quantity: quantity.value ?? asked.value.quantity ?? null,
    lamination: addLamination.value ? laminationType.value : null,
    roundCorners: addRoundCorners.value || null,
  })
}
function pricingSignature(): string {
  return JSON.stringify({
    ...JSON.parse(specKey()),
    shop: shopId.value ?? response.value?.shop ?? null,
    markup: Number.isFinite(Number(markup.value)) ? Number(markup.value) : null,
  })
}
function invalidatePrepared() {
  prepared.value = null
  preparedSignature.value = null
}
function onPricingInputsChanged() {
  resetBreakdownEdits()
  if (!submitting.value) {
    invalidatePrepared()
    pricingStale.value = true
  }
  schedulePricing()
}
function schedulePricing() {
  if (pricingTimer) clearTimeout(pricingTimer)
  pricingTimer = setTimeout(() => { void refreshPricing() }, 300)
}

async function speedOptionsFor(shop: number, baseProductionCost: number) {
  // The shop decides which speeds it offers, and printy_api prices each one
  // with this markup. A printy_api without client_request prices a faster
  // tier wrong when re-priced, so standard-only there (the old prepare guard).
  if (!q.value?.client_request || !baseProductionCost) return []
  return api('pricing/speed-options/', { query: { shop, base_production_cost: baseProductionCost, markup_pct: markup.value, quote_request: id } })
    .then((r: any) => (r.options || []).filter((o: any) => o.client_price))
    .catch(() => [])
}
function applySpeeds(rows: any[]) {
  speeds.value = rows
  if (!rows.some(o => o.key === speed.value)) {
    speed.value = rows.some(o => o.key === asked.value.speed) ? asked.value.speed : 'standard'
  }
}

async function refreshPricing() {
  if (pricingTimer) { clearTimeout(pricingTimer); pricingTimer = null }
  const seq = ++pricingSeq
  const key = specKey()
  let signature: string | null = null
  pricingBusy.value = true
  pricingError.value = null
  try {
    if (optionsKey.value !== key) {
      const result = await api(`dashboard/partner/quotes/${id}/shop-options/`, { method: 'POST', body: addonSpecs() })
      if (seq !== pricingSeq) return
      options.value = result.results || []
      missing.value = result.missing_fields || []
      optionsKey.value = key
      const current = options.value!.find((o: any) => o.shop_id === shopId.value)
      if (!current || current.can_produce === false) {
        shopId.value = options.value!.find((o: any) => o.can_produce !== false)?.shop_id ?? null
      }
    }
    const shop = shopId.value ?? response.value?.shop ?? null
    if (shop) {
      signature = pricingSignature()
      const result = await api(`dashboard/manager/quote-requests/${id}/preview-pricing/`, {
        method: 'POST',
        body: { shop_id: shop, markup_pct: Number(markup.value) || 0, specs: addonSpecs() },
      })
      if (seq !== pricingSeq) return
      livePreview.value = result
      livePreviewSignature.value = signature
      const lines = productionBreakdownLines(result?.breakdown, result?.eligible_shops?.find((s: any) => s.shop_id === shop))
      const gone = missingAddons(lines, { lamination: addLamination.value, roundCorners: addRoundCorners.value })
      if (gone.length) {
        addonUnavailable.value = `This printer can't price ${gone.join(' and ')} yet — it isn't included in the price.`
      } else {
        if (addLamination.value || addRoundCorners.value) addonUnavailable.value = null
        if (lines.some(line => line.component === 'lamination')) pricedLaminationType.value = laminationType.value
      }
      const base = Number(result?.breakdown?.printer_total ?? result?.printer_total) || 0
      const rows = await speedOptionsFor(shop, base)
      if (seq !== pricingSeq) return
      applySpeeds(rows)
    }
    if (signature && pricingSignature() === signature) pricingStale.value = false
  } catch (e) {
    if (seq !== pricingSeq) return
    pricingError.value = errorMessage(e)
    pricingStale.value = true
  } finally {
    if (seq === pricingSeq) pricingBusy.value = false
  }
}

// Prepare is no longer a separate step the manager clicks through: it runs
// inside Prepare and send (below), freezing the backend's calculation for
// exactly the inputs on screen. Switching finishing/quantity/markup/shop
// invalidates it, so a changed price is always re-prepared, never resent stale.
async function prepareQuote(): Promise<boolean> {
  const option = options.value?.find(o => o.shop_id === shopId.value)
  if (!option) return false
  const signature = pricingSignature()
  const result = await run(() => api(`dashboard/partner/quotes/${id}/prepare/`, {
    method: 'POST',
    body: {
      shop: option.shop_id,
      pricing_snapshot: { currency: 'KES', selected_shops: [{ id: option.shop_id, slug: option.shop_slug, preview: option.preview_snapshot }] },
      markup_pct: String(markup.value),
      note: note.value,
      ...addonSpecs(),
    },
  }))
  if (!result) return false
  // Inputs changed while the printer was pricing: this preparation no longer
  // matches the screen, so it is not frozen as current.
  if (pricingSignature() !== signature) return false
  applySpeeds(await speedOptionsFor(option.shop_id, Number(result.printer_total) || 0))
  if (pricingSignature() !== signature) return false
  prepared.value = result
  preparedSignature.value = signature
  pricingStale.value = false
  return true
}

async function sendPrepared() {
  const body = speed.value === 'standard' ? {} : { speed_tier: speed.value }
  const result = await run(() => api(`dashboard/partner/quotes/${id}/send-to-client/`, { method: 'POST', body }), 'Quote sent to the client.')
  // The sent price is the backend's prepared price. Locally adjusted breakdown
  // quantities were only a what-if, so the figures go back to backend numbers.
  if (result) {
    sent.value = result
    invalidatePrepared()
    options.value = null
    optionsKey.value = null
    livePreview.value = null
    livePreviewSignature.value = null
    resetBreakdownEdits()
    reload()
    schedulePricing()
  }
  return result
}

// The one final action. Re-prepares when the inputs on screen are not the
// ones the prepared quote was frozen at, then sends that exact preparation.
// The submitting guard makes a double-click (or Enter mashing) send once.
async function prepareAndSend() {
  if (busy.value || submitting.value) return
  if (!shopId.value) {
    pricingError.value = 'Choose a printer first — then send the quote.'
    return
  }
  submitting.value = true
  try {
    const signature = pricingSignature()
    if (preparedSignature.value !== signature || !prepared.value) {
      if (!await prepareQuote()) {
        pricingError.value = 'The printer could not be priced just now — nothing was sent.'
        return
      }
    }
    if (pricingSignature() !== signature) {
      pricingError.value = 'Prices changed while preparing — press Prepare and send quote again.'
      return
    }
    await sendPrepared()
  } finally {
    submitting.value = false
  }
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
// Quantity / printer changes reset adjusted quantities and re-price via
// onPricingInputsChanged (top of file); stale shop rows are gated out of the
// breakdown sources below by their signature, not cleared here.

// Optional finishing the client may not know to ask for. Adding it re-prices
// through the backend engine (shop-options / preview-pricing specs), so the
// line, its price and the prepared quote all come from the printer's rates.
const addLamination = ref(false)
const laminationType = ref<'matt-lamination' | 'gloss-lamination' | 'soft-touch-lamination'>('matt-lamination')
const addRoundCorners = ref(false)
// The lamination type the backend last actually priced, so a type the
// printer cannot price rolls the select back to a priced one.
const pricedLaminationType = ref(laminationType.value)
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

// The live preview-pricing result (livePreview, top of file) replaced the
// old sent-quote-only breakdown loader: it re-prices the current inputs
// through the backend engine on every change, so the lines below always
// reconcile with the summary totals.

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
  optionBreakdownSource.value,
  pricedBreakdownSource.value,
  preparedBreakdownSource.value,
  liveBreakdownSource.value,
  response.value?.response_snapshot,
  response.value,
  q.value,
))
const breakdown = computed<ProductionBreakdownLine[]>(() => baseBreakdown.value.map(item => ({
  ...item,
  quantity: breakdownQtyEdits.value[item.key] ?? item.quantity,
})))
const breakdownTotal = computed(() => productionBreakdownTotal(breakdown.value))
// Sources are gated by signature: a calculation only feeds the screen while
// the inputs it was priced for are still the inputs on screen. That is what
// stops a slow earlier response overwriting newer figures.
const signatureCurrent = (sig: string | null) => Boolean(sig) && sig === pricingSignature()
const specCurrent = computed(() => Boolean(optionsKey.value) && optionsKey.value === specKey())
const liveBreakdownSource = computed<any>(() =>
  signatureCurrent(livePreviewSignature.value)
    ? (livePreview.value?.breakdown || livePreview.value?.eligible_shops?.find((s: any) => s.cost_lines || s.production_breakdown) || null)
    : null)
const optionBreakdownSource = computed<any>(() => (specCurrent.value ? selectedOption.value : null))
const pricedBreakdownSource = computed<any>(() => (specCurrent.value ? pricedBreakdown.value : null))
const preparedBreakdownSource = computed<any>(() => (preparedSignature.value && signatureCurrent(preparedSignature.value) ? prepared.value : null))

// The one summary. A just-prepared quote (frozen at these inputs) wins over
// the live preview; otherwise the preview stands. Quantities the manager
// adjusted locally count only in the Production row, with the note below the
// breakdown saying so — Client pays is always the backend's figure.
const speedOption = computed<any>(() => speeds.value.find((o: any) => o.key === speed.value) || null)
const liveSummary = computed(() => buildLiveSummary({
  preview: preparedBreakdownSource.value ? null : (signatureCurrent(livePreviewSignature.value) ? livePreview.value : null),
  prepared: preparedBreakdownSource.value,
  speedOption: speedOption.value,
  speed: speed.value,
}))
const displayProduction = computed(() => (breakdownEdited.value && breakdown.value.length ? breakdownTotal.value : liveSummary.value.production))
const hasLaminationLine = computed(() => baseBreakdown.value.some(item => item.component === 'lamination'))
const hasRoundCornersLine = computed(() => baseBreakdown.value.some(item => item.component === 'round_corners'))

// Toggling a finishing re-prices immediately through the one calculation.
// If the backend returns no line for it, the toggle rolls back and the
// previous price is restored untouched — an add-on is only ever shown at
// the printer's own price.
async function onAddonToggle(kind: 'lamination' | 'corners', event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  const prior = { lamination: addLamination.value, corners: addRoundCorners.value }
  if (kind === 'lamination') addLamination.value = checked
  else addRoundCorners.value = checked
  addonUnavailable.value = null
  onPricingInputsChanged()
  await refreshPricing()
  const row = options.value?.find((o: any) => o.shop_id === shopId.value)
  const gone = missingAddons(baseBreakdown.value, { lamination: addLamination.value, roundCorners: addRoundCorners.value })
  if (gone.length || (row && row.can_produce === false && (addLamination.value || addRoundCorners.value))) {
    addLamination.value = prior.lamination
    addRoundCorners.value = prior.corners
    addonUnavailable.value = gone.length
      ? `This printer can't price ${gone.join(' and ')} yet — price unchanged.`
      : 'This printer cannot produce it with that finishing — price unchanged.'
    onPricingInputsChanged()
    await refreshPricing()
  }
}
async function onLaminationTypeChange() {
  if (!addLamination.value) return
  onPricingInputsChanged()
  await refreshPricing()
  if (missingAddons(baseBreakdown.value, { lamination: true, roundCorners: addRoundCorners.value }).length) {
    laminationType.value = pricedLaminationType.value
    addonUnavailable.value = 'That lamination could not be priced — price unchanged.'
    onPricingInputsChanged()
    await refreshPricing()
  }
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
            <section v-if="canPrice" class="pw-workspace">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p class="pw-eyebrow">Needs you</p>
                  <h2 class="font-bold text-ink">Price this request</h2>
                  <p class="mt-0.5 text-sm text-muted">Quantity, printer, finishings and your markup — one price, updated together.</p>
                </div>
                <button type="button" class="btn btn-quiet" :disabled="pricingBusy || busy" @click="refreshPricing">Refresh prices</button>
              </div>
              <p v-if="pricingBusy" class="pw-banner" role="status">Pricing with the printer…</p>
              <p v-else-if="pricingError" class="pw-banner pw-banner-error" role="alert">{{ pricingError }} The figures below are the last ones calculated.</p>
              <p v-else-if="pricingStale" class="pw-banner" role="status">Recalculating…</p>

              <div class="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(290px,1fr)]">
                <div class="space-y-4">
                  <div v-if="asked.quantity" class="flex flex-wrap items-center gap-3">
                    <label class="label mb-0" for="qty">Quantity</label>
                    <input id="qty" v-model.number="quantity" type="number" min="1" class="field w-32!" :disabled="submitting" @input="quantityEdited = true">
                    <span v-if="quantity && quantity !== asked.quantity" class="text-sm text-muted">The order is for {{ asked.quantity }}. It changes to {{ quantity }} when you send the new price.</span>
                  </div>

                  <fieldset>
                    <legend class="label">Printer</legend>
                    <p v-if="pricingBusy && !options?.length" class="text-sm text-muted">Finding printers…</p>
                    <p v-else-if="options && !options.length" class="text-sm text-muted">No print shop can price this yet.<span v-if="missing.length"> Missing: {{ missing.join(', ') }}.</span></p>
                    <div v-else-if="options?.length" class="space-y-2" :class="{ 'opacity-60': pricingBusy }">
                      <label v-for="o in options" :key="o.shop_id" class="pw-choice" :class="{ 'pw-choice-selected': shopId === o.shop_id }">
                        <input v-model="shopId" type="radio" :value="o.shop_id" :disabled="o.can_produce === false || submitting" class="accent-[#d64225]">
                        <span class="min-w-0 flex-1"><b class="block text-sm text-ink">{{ o.name }}</b><span class="text-xs text-muted">{{ o.estimated_turnaround ? `Turnaround ${o.estimated_turnaround}` : o.can_produce === false ? 'Cannot produce this' : '' }}</span></span>
                        <span class="text-sm font-bold tabular-nums text-ink">{{ money(o.production_cost) }}</span>
                      </label>
                    </div>
                  </fieldset>

                  <div class="grid gap-3 sm:grid-cols-[140px_1fr]">
                    <div><label class="label" for="markup">Markup %</label><input id="markup" v-model.number="markup" type="number" min="0" step="0.5" class="field" :disabled="submitting"></div>
                    <div><label class="label" for="qnote">Note to client</label><input id="qnote" v-model="note" class="field" :disabled="submitting"></div>
                  </div>

                  <fieldset v-if="speeds.length > 1" class="space-y-2">
                    <legend class="label">Speed to quote</legend>
                    <label v-for="o in speeds" :key="o.key" class="pw-choice" :class="{ 'pw-choice-selected': speed === o.key }">
                      <input v-model="speed" type="radio" :value="o.key" :disabled="submitting" class="accent-[#d64225]">
                      <span class="flex-1"><b class="block text-ink">{{ o.label }}</b><span class="text-xs text-muted">About {{ o.turnaround_hours }} working hours</span></span>
                      <span class="font-bold tabular-nums text-ink">{{ money(o.client_price) }}</span>
                    </label>
                    <p class="text-xs text-muted">The client sees every speed here and can switch before paying.</p>
                  </fieldset>
                  <p v-if="asked.speed && asked.speed !== 'standard' && speeds.length && !speeds.some(o => o.key === asked.speed)" class="text-sm text-danger">The client asked for {{ words(asked.speed).toLowerCase() }}, and this shop does not offer it. Tell the client, or pick another shop.</p>

                  <div class="pw-inset p-3">
                    <p class="text-xs font-semibold uppercase tracking-wide text-muted">Add finishing</p>
                    <p class="mt-1 text-xs text-muted">The client may not know to ask — add it here and the printer's price updates.</p>
                    <div class="mt-2.5 space-y-2.5">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <label class="flex items-center gap-2 font-medium text-ink" :class="{ 'opacity-60': hasLaminationLine && !addLamination }">
                          <input
                            type="checkbox"
                            class="accent-[#d64225]"
                            :checked="addLamination || hasLaminationLine"
                            :disabled="pricingBusy || submitting || (hasLaminationLine && !addLamination)"
                            @change="onAddonToggle('lamination', $event)"
                          >
                          Lamination
                        </label>
                        <select
                          v-if="addLamination"
                          v-model="laminationType"
                          class="field h-8! w-36! px-2! py-0! text-xs"
                          aria-label="Lamination type"
                          :disabled="pricingBusy || submitting"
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
                            :disabled="pricingBusy || submitting || (hasRoundCornersLine && !addRoundCorners)"
                            @change="onAddonToggle('corners', $event)"
                          >
                          Round corners
                        </label>
                        <span v-if="hasRoundCornersLine && !addRoundCorners" class="text-[11px] text-muted">already in the price</span>
                        <span v-else-if="pricingBusy" class="text-[11px] text-muted">Pricing…</span>
                      </div>
                    </div>
                    <p v-if="addonUnavailable" class="mt-2 text-xs text-danger">{{ addonUnavailable }}</p>
                  </div>
                </div>

                <div class="space-y-4">
                  <div class="pw-inset p-3 text-sm">
                    <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Production breakdown</p>
                    <template v-if="breakdown.length">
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
                              :disabled="submitting"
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
                    </template>
                    <p v-else class="text-xs text-muted">{{ pricingBusy ? 'Working out the printer\'s breakdown…' : 'The breakdown appears here once a printer is priced.' }}</p>
                  </div>

                  <div class="pw-raised p-4">
                    <dl class="space-y-1.5 text-sm">
                      <div class="flex justify-between"><dt class="text-muted">Production</dt><dd class="tabular-nums">{{ money(displayProduction) }}</dd></div>
                      <div class="flex justify-between"><dt class="text-muted">You earn</dt><dd class="tabular-nums">{{ money(liveSummary.earnings) }}</dd></div>
                      <div class="flex justify-between"><dt class="text-muted">Printy fee</dt><dd class="tabular-nums">{{ money(liveSummary.fee) }}</dd></div>
                      <div class="mt-2 flex items-baseline justify-between border-t border-line pt-2.5">
                        <dt class="text-xs font-bold uppercase tracking-widest text-ink">Client pays</dt>
                        <dd class="pw-client-pays tabular-nums">{{ money(liveSummary.clientPays) }}</dd>
                      </div>
                      <p v-if="liveSummary.speedLabel" class="text-right text-xs text-muted">at {{ liveSummary.speedLabel }} speed</p>
                    </dl>
                    <button type="button" class="btn btn-primary mt-4 w-full" :disabled="busy || submitting || pricingBusy || !shopId" @click="prepareAndSend">{{ submitting ? 'Preparing and sending…' : pricingBusy ? 'Pricing…' : 'Prepare and send quote' }}</button>
                    <p class="mt-2 text-center text-[11px] text-muted">The price is re-checked with the printer as you send — what you see here is what the client gets.</p>
                  </div>
                </div>
              </div>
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
            <section v-if="!canPrice" class="app-surface role-info-card p-5">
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
                      <span class="w-16 text-right text-xs tabular-nums text-muted">{{ item.quantity }} {{ item.unitLabel }}</span>
                      <span class="w-16 text-right font-medium tabular-nums text-ink">{{ money(item.quantity * item.unitPrice) }}</span>
                    </div>
                  </div>
                </div>
                <div class="mt-2.5 flex justify-between border-t border-line pt-2 text-xs font-semibold text-ink">
                  <span>Breakdown subtotal</span>
                  <span class="tabular-nums">{{ money(breakdownTotal) }}</span>
                </div>
              </div>
              <dl class="role-display mt-3 space-y-1 rounded-lg p-3 text-sm">
                <div v-if="q.client_total !== null && q.client_total !== undefined" class="flex justify-between"><dt class="text-muted">Client total</dt><dd class="font-bold text-ink">{{ money(q.client_total) }}</dd></div>
                <div v-if="response?.speed?.label" class="flex justify-between gap-3"><dt class="text-muted">Speed</dt><dd class="text-right text-ink">{{ response.speed.label }}<span v-if="response.speed.turnaround_hours" class="block text-xs text-muted">about {{ response.speed.turnaround_hours }} working hours</span></dd></div>
                <template v-if="q.printer_payout !== null && q.printer_payout !== undefined">
                  <div class="flex justify-between"><dt class="text-muted">Printer gets</dt><dd>{{ money(q.printer_payout) }}</dd></div>
                  <div v-if="q.printy_fee !== null && q.printy_fee !== undefined" class="flex justify-between"><dt class="text-muted">Printy fee</dt><dd>{{ money(q.printy_fee) }}</dd></div>
                  <div v-if="q.manager_payout !== null && q.manager_payout !== undefined" class="flex justify-between"><dt class="text-muted">You get</dt><dd class="font-bold text-ink">{{ money(q.manager_payout) }}</dd></div>
                </template>
                <div v-else-if="q.production_cost !== null && q.production_cost !== undefined" class="flex justify-between"><dt class="text-muted">Production</dt><dd>{{ money(q.production_cost) }}</dd></div>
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

<style scoped>
.pw-workspace {
  padding: 1.25rem;
  border-radius: 1.25rem;
  background: var(--card-stock);
  border: 1px solid var(--hairline);
  box-shadow: var(--shadow-paper);
}
.pw-eyebrow {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #c93a1e;
}
.pw-banner {
  margin-top: 0.75rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.8rem;
  color: var(--ink);
  background: var(--paper-2);
  border: 1px solid var(--hairline);
  border-radius: 0.75rem;
  box-shadow: var(--shadow-inset);
}
.pw-banner-error { color: #a62b1f; }
.pw-inset {
  background: var(--paper);
  border: 1px solid var(--hairline);
  border-radius: 0.9rem;
  box-shadow: var(--shadow-inset);
}
.pw-raised {
  background: var(--card-stock);
  border: 1px solid var(--hairline);
  border-radius: 0.9rem;
  box-shadow: var(--shadow-paper);
}
.pw-choice {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.7rem 0.8rem;
  cursor: pointer;
  background: var(--card-stock);
  border: 1px solid var(--hairline);
  border-radius: 0.85rem;
  box-shadow: var(--shadow-paper);
}
.pw-choice-selected {
  border-color: rgb(214 66 37 / 0.55);
  box-shadow: inset 3px 0 0 #d64225, var(--shadow-inset);
}
.pw-client-pays {
  font-size: 1.55rem;
  line-height: 1.1;
  font-weight: 800;
  color: var(--ink);
}
</style>
