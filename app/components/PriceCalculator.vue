<script setup lang="ts">
// Every field, price and manager on this screen comes from the backend. Nothing is priced in the browser.
import { ArrowRight, BadgeCheck, Check, Upload } from 'lucide-vue-next'
import {
  QUOTE_SESSION_KEY, newestQuoteDraft, quoteDraftFromServer,
  quoteDraftServerBody, quoteSubmissionBody, readQuoteDraft, removeQuoteDraft, writeQuoteDraft,
} from '~/utils/quoteDraft'
import type { QuoteArtwork, QuoteDraftState } from '~/utils/quoteDraft'
import {
  defaultPaperWeightInputs, getPaperWeightRule, isCustomPaperWeight,
} from '~/utils/paperWeight'
import { buildSpeedRows, recommendedManagerId, reconcileManagerSpeed, shownManagers } from '~/utils/calculatorFlow'

const route = useRoute()
const auth = useAuth()
const toast = useToast()

const config = useResource(() => api('calculator/config/'))
const products = computed<any[]>(() => config.data.value?.products || [])
const productKey = ref('')
const product = computed(() => products.value.find(p => p.key === productKey.value))
const inputs = reactive<Record<string, any>>({})
const location = ref('')
const notes = ref('')
const artwork = ref<QuoteArtwork | null>(null)
const managerId = ref<string | null>(null)
const preview = ref<any>(null)
const previewError = ref('')
const pricing = ref(false)
const tiers = ref<Record<string, any>>({})
const sent = ref<any>(null)
const { busy, run } = useAction()
const uploading = useAction()
const sessionKey = ref('')
const draftId = ref<number | null>(null)
const draftReference = ref('')
const ownerId = ref<number | null>(null)
const speed = ref('standard')
const persistenceReady = ref(false)
const completed = ref(false)
const restoreNotice = ref('')
const saveError = ref(false)
let restored: QuoteDraftState | null = null
let restoredInputsApplied = false
let userChanged = false
let restorePromise: Promise<void> | null = null
const customPaperWeight = ref(false)
const paperCategoryTouched = ref(false)

const HINTS: Record<string, [string, string]> = {
  finished_size: ['Size', 'Finished size'], quantity: ['Quantity', 'Number of pieces'], requested_paper_category: ['Paper', 'Stock finish'],
  requested_gsm: ['Paper weight', 'GSM'], print_sides: ['Sides', 'Print sides'], color_mode: ['Colour', 'Ink'], lamination: ['Cover finish', 'Optional'], corner_rounding: ['Corners', 'Corner shape'],
}
const PRESETS = [100, 300, 500, 1000]
// Display wording only: the backend sends product names but no category text.
const CATEGORIES: Record<string, string> = {
  business_card: 'Stationery', flyer: 'Marketing print', label_sticker: 'Labels and stickers',
  letterhead: 'Office stationery', booklet: 'Bound print', large_format: 'Posters and banners',
}
const ORDER = ['finished_size', 'quantity', 'requested_paper_category', 'requested_gsm', 'color_mode', 'print_sides', 'lamination', 'corner_rounding']
const rank = (key: string) => (ORDER.indexOf(key) + 1) || ORDER.length + 1
const fields = computed<any[]>(() => [...(product.value?.fields || [])].sort((a, b) => rank(a.key) - rank(b.key)))
const quantityField = computed(() => fields.value.find(f => f.key === 'quantity'))
const optionFields = computed(() => fields.value.filter(f => f.key !== 'quantity'))
const paperWeightField = computed(() => fields.value.find(f => f.key === 'requested_gsm'))
const paperWeightRule = computed(() => paperWeightField.value
  ? getPaperWeightRule(product.value, paperWeightField.value, inputs.requested_gsm)
  : null)
const hasPaperWeightValue = computed(() => inputs.requested_gsm !== '' && inputs.requested_gsm !== null && inputs.requested_gsm !== undefined)
const customPaperWeightSelected = computed(() => {
  if (!paperWeightRule.value) return false
  return customPaperWeight.value || isCustomPaperWeight(inputs.requested_gsm, paperWeightRule.value.presets)
})
const noPaperWeightSelected = computed(() => !hasPaperWeightValue.value && !customPaperWeightSelected.value)
const title = (field: any) => HINTS[field.key]?.[0] || field.label
const hint = (field: any) => HINTS[field.key]?.[1] || (field.required ? '' : 'Optional')
const isToggle = (field: any) => field.type === 'boolean' || field.type === 'checkbox'
// Optional choices keep a "None" chip so they can be cleared.
const choices = (field: any) => isToggle(field)
  ? field.key === 'corner_rounding' ? [{ value: false, label: 'Square' }, { value: true, label: 'Round' }] : [{ value: false, label: 'No' }, { value: true, label: 'Yes' }]
  : [...(field.required || field.options.some((o: any) => /^(none|no )/i.test(o.label)) ? [] : [{ value: undefined, label: 'No preference' }]), ...field.options]
const selected = (field: any, value: any) => isToggle(field) ? Boolean(inputs[field.key]) === value : (inputs[field.key] ?? undefined) === value
function step(key: string, by: number) { inputs[key] = Math.max(1, (Number(inputs[key]) || 0) + by) }
function paperWeightSelected(gsm: number) {
  return !customPaperWeightSelected.value && Number(inputs.requested_gsm) === gsm
}
function chooseOption(field: any, value: any) {
  inputs[field.key] = value
  if (field.key === 'requested_paper_category') paperCategoryTouched.value = true
}
function selectPaperWeight(gsm: number) {
  customPaperWeight.value = false
  inputs.requested_gsm = gsm
  const rule = paperWeightRule.value
  if (rule?.defaultPaperCategory && !paperCategoryTouched.value && (inputs.requested_paper_category === '' || inputs.requested_paper_category == null)) {
    inputs.requested_paper_category = rule.defaultPaperCategory
  }
}
function selectNoPaperWeight() {
  const rule = paperWeightRule.value
  customPaperWeight.value = false
  inputs.requested_gsm = undefined
  // Clear only the category we supplied as part of the default pair. A
  // buyer's explicit paper-category choice is left untouched.
  if (rule?.defaultPaperCategory && !paperCategoryTouched.value && inputs.requested_paper_category === rule.defaultPaperCategory) {
    inputs.requested_paper_category = undefined
  }
  paperCategoryTouched.value = true
}
async function selectCustomPaperWeight() {
  customPaperWeight.value = true
  await nextTick()
  document.getElementById('custom-paper-weight')?.focus()
}

const speeds = computed<any[]>(() => (preview.value?.can_calculate && preview.value.speed_options) || [])
const speedKeys = computed<string[]>(() => speeds.value.map(o => o.key))
// Step 2 before Step 3: the manager shortlist comes from the first offered
// tier (standard by default) and does not reshuffle when the speed changes.
const shownInfo = computed(() => shownManagers(tiers.value, speedKeys.value))
const shown = computed<any[]>(() => shownInfo.value.managers)
const shownTierKey = computed(() => shownInfo.value.tierKey)
const recommendedId = computed(() => recommendedManagerId(shown.value))
const recommendedManager = computed<any>(() => shown.value.find(m => m.public_id === recommendedId.value) || null)
const bigManager = computed<any[]>(() => (recommendedManager.value ? [recommendedManager.value] : []))
const otherManagers = computed<any[]>(() => shown.value.filter(m => m.public_id !== recommendedId.value))
const selectedManager = computed<any>(() => (managerId.value ? shown.value.find(m => m.public_id === managerId.value) || null : null))
const managersAvailable = computed(() => shown.value.length > 0)
// Step 3 options are priced for the selected manager when one is chosen;
// with none chosen they stay the platform estimate until a manager is picked.
const speedRows = computed(() => buildSpeedRows(speeds.value, tiers.value, managerId.value, preview.value?.currency))
const chosenRow = computed(() => speedRows.value.find(r => r.key === speed.value && r.available) || speedRows.value.find(r => r.available) || null)
// No speed options at all (preview unavailable for this combination) must
// not block submission — the request still goes in for manual pricing.
const speedValid = computed(() => !speeds.value.length || Boolean(chosenRow.value && speedRows.value.some(r => r.key === speed.value && r.available)))
const ctaDisabled = computed(() => busy.value || !productKey.value || pricing.value || !speedValid.value || (managersAvailable.value && !managerId.value))
const ctaHint = computed(() => (managersAvailable.value && !managerId.value ? 'Choose a manager above to continue.' : ''))
const price = computed(() => (chosenRow.value?.total != null && chosenRow.value.total !== ''
  ? money(chosenRow.value.total, chosenRow.value.currency)
  : preview.value?.can_calculate ? preview.value.display_price_text || money(preview.value.total, preview.value.currency) : ''))
const artworkUrl = computed(() => artwork.value?.artwork_token
  ? fileUrl(`/api/calculator/artwork-upload/${encodeURIComponent(artwork.value.artwork_token)}/preview/`)
  : '')

// One authoritative selection: if a tiers refresh drops the chosen manager
// everywhere, clear it; if they no longer offer the chosen speed, fall back
// to the manager's default offered speed. A previous manager's price is
// never silently retained.
watch([tiers, managerId, speedKeys], () => {
  const next = reconcileManagerSpeed({ tiers: tiers.value, speedKeys: speedKeys.value, managerId: managerId.value, speed: speed.value })
  if (next.managerId !== managerId.value) managerId.value = next.managerId
  if (next.speed !== speed.value) speed.value = next.speed
})
const initials = (name: string) => name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
const firstName = (name: string) => name.split(/\s+/)[0]
const record = (m: any) => [m.on_time_pct != null ? `${Math.round(m.on_time_pct)}% on time` : '', m.completed_jobs ? `${m.completed_jobs} job${m.completed_jobs === 1 ? '' : 's'}` : 'New on Printy'].filter(Boolean).join(' · ')
const availability = (m: any) => m.availability?.label || words(m.availability?.status)
const pick = (id: string) => { managerId.value = managerId.value === id ? null : id }

function newSessionKey() { return crypto.randomUUID().replace(/-/g, '') }
function currentDraft(): QuoteDraftState {
  return {
    productKey: productKey.value,
    inputs: { ...inputs },
    location: location.value,
    notes: notes.value,
    artwork: artwork.value ? { ...artwork.value } : null,
    managerId: managerId.value,
    speed: speed.value,
    sessionKey: sessionKey.value,
    draftId: draftId.value,
    draftReference: draftReference.value,
    ownerId: ownerId.value,
    updatedAt: new Date().toISOString(),
  }
}
function persistLocal(force = false) {
  if (!sessionKey.value) return
  try {
    sessionStorage.setItem(QUOTE_SESSION_KEY, sessionKey.value)
    localStorage.setItem(QUOTE_SESSION_KEY, sessionKey.value)
  } catch { /* storage can be disabled; the in-memory draft still works */ }
  if (!force && !userChanged && !restored) return
  if (restored && !restoredInputsApplied) return
  if (!persistenceReady.value || completed.value || !productKey.value) return
  const draft = currentDraft()
  writeQuoteDraft(sessionStorage, draft)
  writeQuoteDraft(localStorage, draft)
}
async function applyDraft(draft: QuoteDraftState, fromServer = false) {
  // Do not let the product watcher persist a half-applied restore.
  persistenceReady.value = false
  restored = draft
  restoredInputsApplied = false
  if (draft.sessionKey) sessionKey.value = draft.sessionKey
  draftId.value = draft.draftId
  draftReference.value = draft.draftReference
  ownerId.value = draft.ownerId
  location.value = draft.location || ''
  notes.value = draft.notes || ''
  artwork.value = draft.artwork || null
  managerId.value = draft.managerId ?? null
  speed.value = draft.speed || 'standard'
  productKey.value = draft.productKey
  restoreNotice.value = fromServer
    ? 'Your saved quote has been restored. You can continue without re-entering it.'
    : 'Your unfinished quote has been restored.'
  // The default product may already be selected on a fresh device. Do not
  // rely on a product-key change to fire the watcher in that case.
  if (product.value?.key === draft.productKey) {
    setProductInputs(product.value, draft.inputs)
    restoredInputsApplied = true
  }
  await nextTick()
  if (!restoredInputsApplied && product.value?.key === draft.productKey) {
    setProductInputs(product.value, draft.inputs)
    restoredInputsApplied = true
  }
  persistenceReady.value = true
  persistLocal()
}

function setProductInputs(currentProduct: any, saved: Record<string, any> | null) {
  const isRestored = saved !== null
  const savedInputs = saved || {}
  for (const key of Object.keys(inputs)) delete inputs[key]
  Object.assign(inputs, currentProduct.defaults || {}, savedInputs)
  // Fresh products get the recommended pair. Restored drafts are left intact,
  // including older drafts which predate the GSM control.
  if (!isRestored) Object.assign(inputs, defaultPaperWeightInputs(currentProduct))
  const currentField = (currentProduct.fields || []).find((field: any) => field.key === 'requested_gsm')
  const rule = currentField ? getPaperWeightRule(currentProduct, currentField, inputs.requested_gsm) : null
  customPaperWeight.value = isCustomPaperWeight(inputs.requested_gsm, rule?.presets || [])
  paperCategoryTouched.value = isRestored
    && (Object.prototype.hasOwnProperty.call(savedInputs, 'requested_gsm')
      || Object.prototype.hasOwnProperty.call(savedInputs, 'requested_paper_category'))
}

watch(products, (list) => {
  if (!list.length) return
  // An explicit product link still wins; otherwise an unsent draft wins over
  // the first available product.
  const wanted = matchProduct(list, route.query.product) || (restored ? matchProduct(list, restored.productKey) : undefined)
  if (wanted && wanted.key !== productKey.value) productKey.value = wanted.key
  else if (!productKey.value || !list.some(p => p.key === productKey.value)) {
    productKey.value = list.find(p => p.available !== false)?.key || list[0].key
  }
})
watch([productKey, product], ([key, currentProduct]) => {
  if (!key || !currentProduct) return
  const isRestoredProduct = restored?.productKey === key
  // applyDraft may already have applied these inputs synchronously. Do not
  // clear them again when the watcher flushes.
  if (isRestoredProduct && restoredInputsApplied) return
  setProductInputs(currentProduct, isRestoredProduct ? restored?.inputs || {} : null)
  if (isRestoredProduct) restoredInputsApplied = true
})

function payload() {
  const out: Record<string, any> = { product_type: productKey.value }
  for (const [key, value] of Object.entries(inputs)) if (value !== '' && value !== null && value !== undefined) out[key] = value
  return out
}

let timer: ReturnType<typeof setTimeout>
let sequence = 0
watch([productKey, inputs], () => {
  clearTimeout(timer)
  if (!productKey.value) return
  timer = setTimeout(async () => {
    const current = ++sequence
    pricing.value = true
    previewError.value = ''
    try {
      const body = payload()
      const [price, list] = await Promise.all([
        api('calculator/public-preview/', { method: 'POST', body }),
        api('public/recommended-managers/', { method: 'POST', body }).catch(() => null),
      ])
      if (current !== sequence) return
      preview.value = price
      tiers.value = list?.tiers || {}
    } catch (e) {
      if (current === sequence) { preview.value = null; previewError.value = errorMessage(e) }
    } finally {
      if (current === sequence) pricing.value = false
    }
  }, 450)
}, { deep: true })

let saveTimer: ReturnType<typeof setTimeout>
let serverSequence = 0
function scheduleServerSave() {
  persistLocal()
  // Opening a calculator is not configuring a quote. Wait for a real edit or
  // an existing draft so a visitor does not get a default draft to resume.
  if (!userChanged && !restored) return
  if (restored && !restoredInputsApplied) return
  if (!persistenceReady.value || completed.value || !productKey.value) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void syncServerDraft() }, 700)
}
function markUserChange() {
  userChanged = true
  scheduleServerSave()
}
watch([productKey, inputs, location, notes, artwork, managerId, speed], () => {
  persistLocal()
  if (userChanged || restored) scheduleServerSave()
}, { deep: true })

async function claimOrCreateDraft(state: QuoteDraftState) {
  const user = auth.user.value
  if (!user) throw new Error('Sign in to save this quote.')
  const body = quoteDraftServerBody(state, product.value?.label || state.productKey)
  if (state.ownerId === user.id && state.draftId) {
    return api(`calculator/drafts/${state.draftId}/`, { method: 'PATCH', body })
  }
  // Claim first: this covers a guest draft and avoids creating a second row.
  if (state.sessionKey) {
    try {
      const claimed = await api('calculator/drafts/claim/', { method: 'POST', body: { session_key: state.sessionKey } })
      return api(`calculator/drafts/${claimed.id}/`, { method: 'PATCH', body })
    } catch (error: any) {
      if (error?.response?.status !== 404) throw error
    }
  }
  // Sign-up may already have claimed it. A detail lookup is safe because the
  // backend scopes this query to the signed-in owner.
  if (state.draftId) {
    try {
      await api(`calculator/drafts/${state.draftId}/`)
      return api(`calculator/drafts/${state.draftId}/`, { method: 'PATCH', body })
    } catch (error: any) {
      if (error?.response?.status !== 404) throw error
    }
  }
  // Reconcile older browser drafts which predate the stored draft id. Never
  // overwrite an unrelated sole draft when this browser belonged to another
  // account.
  if (!state.ownerId || state.ownerId === user.id) {
    const candidates = asList(await api('calculator/drafts/')).filter((draft: any) => (draft.raw_status || draft.status) === 'draft')
    const matching = candidates.find((draft: any) => state.draftReference && draft.draft_reference === state.draftReference)
      || candidates.find((draft: any) => {
        const candidate = quoteDraftFromServer(draft, state.sessionKey, user.id)
        return candidate && candidate.productKey === state.productKey
          && JSON.stringify(candidate.inputs) === JSON.stringify(state.inputs)
          && candidate.location === state.location && candidate.notes === state.notes
      })
    const chosen = matching || (state.ownerId === user.id && !state.draftId && candidates.length === 1 ? candidates[0] : null)
    if (chosen) return api(`calculator/drafts/${chosen.id}/`, { method: 'PATCH', body })
  }
  return api('calculator/drafts/', { method: 'POST', body })
}

async function syncServerDraft(state = currentDraft(), required = false) {
  if (!state.productKey || completed.value) return null
  const current = ++serverSequence
  try {
    const result = auth.user.value
      ? await claimOrCreateDraft(state)
      : await api('calculator/guest-drafts/', { method: 'POST', body: quoteDraftServerBody(state, product.value?.label || state.productKey) })
    if (current === serverSequence && !completed.value) {
      draftId.value = Number(result.id) || null
      draftReference.value = String(result.draft_reference || '')
      ownerId.value = auth.user.value?.id || null
      saveError.value = false
      persistLocal(true)
    }
    return result
  } catch (error) {
    if (current === serverSequence) {
      saveError.value = true
      if (required) throw error
    }
    return null
  }
}

async function restoreServerDraft() {
  if (restorePromise) return restorePromise
  restorePromise = (async () => {
    const user = auth.user.value
    if (!user || completed.value) return
    const requested = Number(route.query.draft)
    const canAutoResume = route.path === '/quote' || requested > 0 || route.query.resume === 'latest'
    try {
      if (Number.isInteger(requested) && requested > 0) {
        const server = await api(`calculator/drafts/${requested}/`)
        const draft = quoteDraftFromServer(server, sessionKey.value, user.id)
        if (draft) await applyDraft(draft, true)
        return
      }
      // A local draft is newer than an automatic server restore. The sync path
      // below will claim it or reconcile its id instead of replacing it.
      if (restored || !canAutoResume) return
      const saved = asList(await api('calculator/drafts/')).find((draft: any) => (draft.raw_status || draft.status) === 'draft')
      if (!saved) return
      const draft = quoteDraftFromServer(saved, sessionKey.value, user.id)
      if (draft) {
        await applyDraft(draft, true)
        scheduleServerSave()
      }
    } catch (error: any) {
      if (error?.response?.status !== 401 && !restored) restoreNotice.value = 'We could not load the server draft. Your browser copy is still safe.'
    }
  })().finally(() => { restorePromise = null })
  return restorePromise
}

onMounted(async () => {
  const saved = newestQuoteDraft(readQuoteDraft(sessionStorage), readQuoteDraft(localStorage))
  let storedKey = ''
  try { storedKey = localStorage.getItem(QUOTE_SESSION_KEY) || sessionStorage.getItem(QUOTE_SESSION_KEY) || '' } catch { /* disabled storage */ }
  sessionKey.value = saved?.sessionKey || storedKey || newSessionKey()
  if (saved) await applyDraft(saved)
  else {
    persistenceReady.value = true
    persistLocal()
  }
  if (saved) scheduleServerSave()
  if (auth.user.value) await restoreServerDraft()
  else {
    const stop = watch(auth.user, (user) => {
      if (!user) return
      stop()
      void restoreServerDraft().then(() => scheduleServerSave())
    })
  }
})

async function upload(file: File) {
  if (!sessionKey.value) sessionKey.value = newSessionKey()
  const form = new FormData()
  form.append('file', file)
  form.append('session_key', sessionKey.value)
  const result = await uploading.run(() => api('calculator/artwork-upload/', { method: 'POST', body: form }), 'Artwork uploaded.')
  if (result) {
    artwork.value = result
    scheduleServerSave()
  }
}

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files?.[0]) upload(input.files[0])
  input.value = ''
}

const guestPanelOpen = ref(false)
const referralCode = computed(() => auth.user.value?.referral_code || '')
const shareUrl = computed(() => {
  const origin = import.meta.client ? window.location.origin : ''
  return `${origin}/quote${referralCode.value ? `?ref=${referralCode.value}` : ''}`
})
const shareText = computed(() => `I asked Printy for a print quote: ${product.value?.label || 'a print job'}, ${inputs.quantity} pieces. A manager is pricing it. Get your own instant price here:`)
const shareHint = computed(() => referralCode.value
  ? 'Friends who join or request a quote through your link are linked to your account. No reward is promised.'
  : 'Share the price calculator with a colleague.')
async function prepareGuestDraft() {
  persistLocal()
  await syncServerDraft(currentDraft(), true)
}
function onGuestSent(result: any) {
  completed.value = true
  sent.value = { ...result, guest: true }
  clearTimeout(saveTimer)
  removeQuoteDraft(sessionStorage)
  removeQuoteDraft(localStorage)
}

async function submit() {
  if (completed.value || busy.value) return
  if (!(Number(inputs.quantity) > 0)) return toast.show('Enter a quantity.', 'error')
  if (shown.value.length && !managerId.value) return toast.show('Choose a manager to continue.', 'error')
  if (managerId.value && speedRows.value.length && !speedRows.value.some(r => r.key === speed.value && r.available)) return toast.show('Pick a speed this manager offers.', 'error')
  // Do not let a debounced draft save race the intake submission.
  clearTimeout(saveTimer)
  if (!auth.user.value) {
    // A guest sends from this page by phone. The draft is saved first so the request has something to send.
    persistLocal()
    const saved = await syncServerDraft(currentDraft(), true).catch(() => null)
    if (!saved) return toast.show('We could not save your quote. Check your connection and try again.', 'error')
    guestPanelOpen.value = true
    await nextTick()
    document.getElementById('guest-request-title')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  const result = await run(async () => {
    await syncServerDraft(currentDraft(), true)
    const state = currentDraft()
    if (!state.draftId) throw new Error('Your quote could not be saved. Please try again.')
    return api('intake/submit/', {
      method: 'POST',
      body: quoteSubmissionBody(state, product.value?.label || state.productKey),
    })
  })
  if (result) {
    completed.value = true
    sent.value = result
    clearTimeout(saveTimer)
    removeQuoteDraft(sessionStorage)
    removeQuoteDraft(localStorage)
    // The intake endpoint returns the existing intake on a retry, so this is
    // safe after a lost response as well as after a double click.
    if (result.intake_id) await navigateTo(`/buyer/quotes/${result.intake_id}`)
  }
}
</script>
<template>
  <div class="calc">
    <section class="calc-head">
      <div>
        <p class="eyebrow">Instant price</p>
        <h1>Plan your print job</h1>
        <p class="calc-sub">Tell us what you need and see a live price in seconds. Your manager confirms the final quote.</p>
      </div>
      <span class="head-chip">Server-priced preview</span>
    </section>

    <p v-if="restoreNotice" class="calc-sub" role="status">{{ restoreNotice }}</p>
    <p v-if="saveError" class="calc-sub" role="status">Your entries are saved in this browser. We will sync the saved quote when the server is available.</p>

    <section v-if="sent" class="console-card is-completed" style="padding: 32px; text-align: center">
      <h2>Request sent</h2>
      <p class="calc-sub" style="margin-inline: auto">
        <template v-if="sent.guest">Your reference is <strong>{{ sent.intake_reference }}</strong>. We texted it to your phone, and your manager replies there with the quotation.</template>
        <template v-else-if="sent.manager_ownership?.state === 'unmatched'">No manager is available yet. Your request is saved; you do not need to resubmit.</template>
        <template v-else-if="sent.manager_name">{{ sent.manager_name }} will prepare your quote.</template>
        <template v-else>Your request was received. A manager will be matched when one is available.</template>
        <span v-if="sent.expected_response_by"> Expect a reply by {{ dateTime(sent.expected_response_by) }}.</span>
      </p>
      <NuxtLink v-if="!sent.guest" :to="sent.intake_id ? `/buyer/quotes/${sent.intake_id}` : '/buyer/quotes'" class="btn primary cta" style="width: auto; margin-top: 18px">View my quote <ArrowRight :size="15" /></NuxtLink>
      <ShareLinkCard class="mx-auto mt-6 max-w-md text-left" title="Send this to a colleague" :hint="shareHint" :text="shareText" :url="shareUrl" />
    </section>

    <DataState v-else :loading="config.loading.value" :error="config.error.value" :empty="!products.length" empty-text="No printing services are available right now." @retry="config.reload">
      <form @submit.prevent="submit" @input="markUserChange" @change="markUserChange" @click="markUserChange">
        <section class="console-card" aria-labelledby="job-details-title">
            <div class="console-lip">
              <div><p class="eyebrow" style="margin-bottom: 4px">Job details</p><h2 id="job-details-title">Build your print job</h2></div>
              <span class="corner-ribbon">Estimate</span>
            </div>
            <div class="console-tray">
              <div class="field-card">
                <div class="field-head"><p class="field-label">Product</p><p class="field-hint">Estimated buyer prices</p></div>
                <div class="product-grid" role="group" aria-label="Product">
                  <button v-for="p in products" :key="p.key" type="button" class="product-card" :class="{ 'is-selected': productKey === p.key }" :aria-pressed="productKey === p.key" :disabled="p.available === false" :title="p.unavailable_reason || undefined" @click="productKey = p.key">
                    <span class="product-card-name">{{ p.label }}</span>
                    <span class="product-card-category">{{ p.available === false ? 'Not available yet' : CATEGORIES[p.key] || 'Print' }}</span>
                  </button>
                </div>
              </div>

              <div class="field-card split">
                <div v-if="quantityField">
                  <div class="field-head"><p class="field-label">Quantity</p><p class="field-hint">Number of pieces</p></div>
                  <div class="qty-row">
                    <div class="chip-row" role="group" aria-label="Quantity presets">
                      <button v-for="n in PRESETS" :key="n" type="button" class="chip" :class="{ 'is-selected': inputs.quantity === n }" :aria-pressed="inputs.quantity === n" @click="inputs.quantity = n">{{ n.toLocaleString('en-KE') }}</button>
                    </div>
                    <div class="quantity-field">
                      <button type="button" class="qty-key" aria-label="Decrease quantity" :disabled="!(Number(inputs.quantity) > 1)" @click="step('quantity', -50)">−</button>
                      <input v-model.number="inputs.quantity" class="qty-input" type="number" min="1" aria-label="Custom quantity" required>
                      <button type="button" class="qty-key" aria-label="Increase quantity" @click="step('quantity', 50)">+</button>
                    </div>
                  </div>
                </div>
                <div>
                  <div class="field-head"><p class="field-label"><label for="calc-location">Delivery / collection location</label></p><p class="field-hint">Optional</p></div>
                  <input id="calc-location" v-model="location" class="well-input" type="text" placeholder="e.g. Westlands, weekday morning">
                </div>
              </div>

              <div v-for="field in optionFields" :key="field.key" class="field-card">
                <div class="field-head"><p class="field-label">{{ title(field) }}</p><p class="field-hint">{{ hint(field) }}</p></div>
                <div v-if="field.key === 'requested_gsm' && paperWeightRule" class="paper-weight-control">
                  <div class="chip-row" role="group" :aria-label="title(field)">
                    <button type="button" class="chip" :class="{ 'is-selected': noPaperWeightSelected }" :aria-pressed="noPaperWeightSelected" @click="selectNoPaperWeight">No preference</button>
                    <button v-for="preset in paperWeightRule.presets" :key="preset" type="button" class="chip" :class="{ 'is-selected': paperWeightSelected(preset) }" :aria-pressed="paperWeightSelected(preset)" @click="selectPaperWeight(preset)">
                      {{ preset }} gsm <span v-if="preset === paperWeightRule.defaultGsm" class="gsm-default">Default</span>
                    </button>
                    <button type="button" class="chip" :class="{ 'is-selected': customPaperWeightSelected }" :aria-pressed="customPaperWeightSelected" @click="selectCustomPaperWeight">Custom GSM</button>
                  </div>
                  <div v-if="customPaperWeightSelected" class="gsm-custom-row">
                    <input id="custom-paper-weight" v-model.number="inputs[field.key]" type="number" :min="paperWeightRule.minGsm" :max="paperWeightRule.maxGsm || undefined" step="1" class="well-input" aria-label="Custom paper weight in GSM" placeholder="e.g. 275" :required="field.required || customPaperWeightSelected" @input="customPaperWeight = true">
                    <span class="gsm-unit">gsm</span>
                  </div>
                  <p class="gsm-note"><template v-if="paperWeightRule.defaultGsm">{{ paperWeightRule.defaultGsm }} gsm recommended. </template>Final paper is matched from available stock.</p>
                </div>
                <div v-else-if="field.options || isToggle(field)" class="chip-row" role="group" :aria-label="field.label">
                  <button v-for="o in choices(field)" :key="String(o.value)" type="button" class="chip" :class="{ 'is-selected': selected(field, o.value) }" :aria-pressed="selected(field, o.value)" @click="chooseOption(field, o.value)">{{ o.label }}</button>
                </div>
                <input v-else-if="field.type === 'number'" v-model.number="inputs[field.key]" type="number" min="1" class="well-input" :aria-label="field.label" :placeholder="field.required ? '' : 'Optional'" :required="field.required">
                <input v-else v-model="inputs[field.key]" class="well-input" :aria-label="field.label" :required="field.required">
              </div>

              <div class="field-card">
                <div class="field-head"><p class="field-label">Artwork</p><p class="field-hint">Optional for an estimate</p></div>
                <div class="upload-well">
                  <div class="upload-copy">
                    <p class="upload-title">{{ artwork ? artwork.filename : 'Have artwork ready?' }}</p>
                    <p class="upload-note">PDF, AI, PNG or JPG — print-ready files preferred.</p>
                    <FilePreviewLink v-if="artworkUrl" :url="artworkUrl" :download-url="artworkUrl" :name="artwork?.filename || 'Saved artwork'" label="View saved artwork" />
                  </div>
                  <label class="upload-button">
                    <Upload :size="14" />{{ uploading.busy.value ? 'Uploading…' : artwork ? 'Replace file' : 'Upload artwork' }}
                    <input type="file" class="sr-only" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.ai,.eps,.psd" :disabled="uploading.busy.value" @change="onFile">
                  </label>
                </div>
              </div>

              <div class="field-card">
                <div class="field-head"><p class="field-label">Note for your manager</p><p class="field-hint">Optional</p></div>
                <input v-model="notes" class="well-input" type="text" placeholder="Anything else your manager should know" aria-label="Notes for your manager">
              </div>
            </div>
          </section>



        <section v-if="shown.length" class="managers" aria-labelledby="managers-heading">
          <div class="managers-head">
            <div>
              <p class="eyebrow">Verified managers</p>
              <h2 id="managers-heading">Managers who can handle this job</h2>
              <p class="calc-sub" style="margin-top: 6px">Based on your spec. Pick who runs your job — the orange corner tab marks our recommendation.</p>
            </div>
            <span class="head-chip"><span class="pulse-dot" />Live availability</span>
          </div>
          <div class="manager-grid" :class="{ solo: shown.length === 1, 'has-chosen': Boolean(managerId) }">
            <article v-for="m in bigManager" :key="m.public_id" class="manager-card big" :class="{ 'is-chosen': managerId === m.public_id }" @click="pick(m.public_id)">
              <span class="corner-ribbon">Recommended</span>
              <span v-if="managerId === m.public_id" class="your-stamp">Your manager</span>
              <div class="manager-top">
                <span class="avatar"><PreviewableImage v-if="m.photo_url" class="h-full w-full" :src="m.photo_url" :name="m.display_name" force-image image-class="h-full w-full rounded-full object-cover"><template #fallback>{{ initials(m.display_name) }}</template></PreviewableImage><template v-else>{{ initials(m.display_name) }}</template></span>
                <div class="who">
                  <p class="manager-name">{{ m.display_name }}</p>
                  <div class="trust-row">
                    <span v-if="m.verified" class="verified"><BadgeCheck :size="13" />Verified</span>
                    <span class="on-time">{{ record(m) }}</span>
                  </div>
                  <span v-if="availability(m)" class="availability"><span class="pulse-dot" :class="{ busy: m.availability?.status !== 'available_now' }" />{{ availability(m) }}</span>
                </div>
              </div>
              <div class="manager-divider">
                <div>
                  <p class="eyebrow" style="margin-bottom: 3px">{{ words(shownTierKey || 'standard') }} speed</p>
                  <p v-if="m.ready_label" class="manager-ready">{{ m.ready_label }}</p>
                </div>
                <div v-if="m.price" style="text-align: right">
                  <p class="manager-price">{{ money(m.price.total, m.price.currency) }}</p>
                  <p class="manager-note">Estimated buyer price</p>
                </div>
              </div>
              <div class="manager-actions">
                <button type="button" class="btn" :class="managerId === m.public_id ? 'primary' : 'outline'" :aria-pressed="managerId === m.public_id"><Check v-if="managerId === m.public_id" :size="16" />{{ managerId === m.public_id ? `${firstName(m.display_name)} selected` : `Choose ${firstName(m.display_name)}` }}</button>
              </div>
            </article>

            <div v-if="otherManagers.length" class="smalls" :class="{ one: otherManagers.length === 1 }">
              <article v-for="m in otherManagers" :key="m.public_id" class="manager-card small" :class="{ 'is-chosen': managerId === m.public_id }" @click="pick(m.public_id)">
                <span v-if="managerId === m.public_id" class="your-stamp">Your manager</span>
                <div class="manager-top">
                  <span class="avatar"><PreviewableImage v-if="m.photo_url" class="h-full w-full" :src="m.photo_url" :name="m.display_name" force-image image-class="h-full w-full rounded-full object-cover"><template #fallback>{{ initials(m.display_name) }}</template></PreviewableImage><template v-else>{{ initials(m.display_name) }}</template></span>
                  <div class="who">
                    <p class="manager-name">{{ m.display_name }}</p>
                    <div class="trust-row">
                      <span v-if="m.verified" class="verified"><BadgeCheck :size="12" />Verified</span>
                      <span class="on-time">{{ record(m) }}</span>
                    </div>
                  </div>
                </div>
                <div class="manager-divider">
                  <div>
                    <p v-if="m.ready_label" class="manager-ready">{{ m.ready_label }}</p>
                    <span v-if="availability(m)" class="availability" style="margin-top: 6px; font-size: 11px"><span class="pulse-dot" :class="{ busy: m.availability?.status !== 'available_now' }" />{{ availability(m) }}</span>
                  </div>
                  <div v-if="m.price" style="text-align: right">
                    <p class="manager-price">{{ money(m.price.total, m.price.currency) }}</p>
                    <p class="manager-note">Estimated buyer price</p>
                  </div>
                </div>
                <div class="manager-actions"><button type="button" class="btn" :class="managerId === m.public_id ? 'primary' : 'outline'" :aria-pressed="managerId === m.public_id"><Check v-if="managerId === m.public_id" :size="14" />{{ managerId === m.public_id ? `${firstName(m.display_name)} selected` : `Choose ${firstName(m.display_name)}` }}</button></div>
              </article>
            </div>
          </div>
          <p class="footnote"><Check :size="16" />Not a marketplace. Your manager runs production for you.</p>
        </section>

        <div class="calc-grid calc-finish">
          <section v-if="speedRows.length" class="speed-section" aria-labelledby="speed-heading">
            <h3 id="speed-heading">Choose your <span>turnaround</span></h3>
            <p v-if="managersAvailable && !managerId" class="micro" style="margin-top: 6px">Select a manager above to see speeds priced for them.</p>
            <p v-else-if="selectedManager" class="micro" style="margin-top: 6px">Priced for {{ selectedManager.display_name }}.</p>
            <p v-else-if="managerId" class="micro" style="margin-top: 6px">Priced for your selected manager.</p>
            <div class="speed-grid" role="group" aria-labelledby="speed-heading">
              <button v-for="row in speedRows" :key="row.key" type="button" class="speed-card" :class="{ 'is-selected': row.available && speed === row.key, 'is-unavailable': !row.available }" :aria-pressed="row.available && speed === row.key" :disabled="!row.available" @click="speed = row.key">
                <span class="corner-tab">Selected</span>
                <span class="speed-label">Speed <strong>{{ row.label }}</strong></span>
                <span class="speed-price">{{ row.total != null ? money(row.total, row.currency) : '—' }}</span>
                <span v-if="row.available && row.readyLabel" class="speed-ready">{{ row.readyLabel }}</span>
                <span class="speed-note">{{ row.available ? `Estimated · ${row.note}` : `Not offered${selectedManager ? ` by ${firstName(selectedManager.display_name)}` : ''}` }}</span>
              </button>
            </div>
            <p class="micro">Price and date are locked once you accept and pay. Estimates can move if you change the artwork or job.</p>
          </section>
          <aside class="estimate-column">
            <section class="price-panel" aria-label="Estimated buyer price" aria-live="polite">
              <div class="price-top"><p class="price-top-label">Estimated buyer price</p></div>
              <span class="corner-ribbon">Live</span>
              <p class="price-value">{{ pricing ? '…' : price || '—' }}</p>
              <p v-if="previewError" class="price-sub">{{ previewError }}</p>
              <p v-else-if="chosenRow" class="price-sub"><template v-if="selectedManager">{{ firstName(selectedManager.display_name) }} · </template>{{ words(chosenRow.key) }} speed<template v-if="chosenRow.readyLabel"> · {{ chosenRow.readyLabel }}</template></p>
              <p v-else-if="!pricing && preview && !price" class="price-sub">No instant estimate for this combination. A manager will price it.</p>
              <p class="price-note">Your manager confirms the final price. No payment now.</p>
            </section>
            <button class="btn primary cta" :disabled="ctaDisabled">{{ busy ? 'Sending…' : 'Continue with this price' }} <ArrowRight :size="15" /></button>
            <p v-if="ctaHint" class="micro center">{{ ctaHint }}</p>
            <p v-else class="micro center">You only pay after you accept the quote</p>
            <GuestQuoteByPhone v-if="guestPanelOpen && !auth.user.value" :session-key="sessionKey" :prepare="prepareGuestDraft" @sent="onGuestSent" />
          </aside>
        </div>
      </form>
    </DataState>
  </div>
</template>

<style scoped src="~/assets/css/calculator.css"></style>
