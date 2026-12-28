<script setup lang="ts">
// Row 9: three-stage printer onboarding. Every price, preview and readiness
// rule (score, missing items, review status/ETA, can_submit_for_review) comes
// from the backend `onboarding_readiness` block; the page never invents one.
const auth = useAuth()
const route = useRoute()
const shops = useResource(async () => asList(await api('shops/')))
const card = useResource<any>(async () => ((await api('shops/')).count ? api('shops/rate-card/setup/') : null))
const shop = computed<any>(() => shops.data.value?.[0])
const create = reactive({ name: '', city: '', service_area: '', phone_number: '' })
const details = reactive<Record<string, any>>({ shop_name: '', whatsapp_number: '', location_area: '', standard_turnaround_hours: '' })
const papers = ref<any[]>([])
const finishings = ref<any[]>([])
watch(card.data, (value: any) => {
  if (!value) return
  Object.assign(details, value.shop_details)
  papers.value = value.paper_rows.map((r: any) => ({ ...r }))
  finishings.value = value.finishing_rows.map((r: any) => ({ ...r }))
})
const readiness = computed<any | null>(() => card.data.value?.onboarding_readiness || shop.value?.onboarding_readiness || null)

const STAGES = [
  { key: 'shop_details', id: 'shop-details', index: 1, label: 'Shop details' },
  { key: 'pricing_speed', id: 'prices-speeds', index: 2, label: 'Prices & speeds' },
  { key: 'review_go_live', id: 'review-go-live', index: 3, label: 'Review & go live' },
] as const
const activeStage = ref<string>('shop_details')
const stageTouched = ref(false)
const stageInfo = computed(() => readiness.value?.stages?.find((s: any) => s.key === activeStage.value))

function goStage(key: string, scroll = true) {
  stageTouched.value = true
  activeStage.value = key
  const stage = STAGES.find(s => s.key === key)
  if (scroll && stage && import.meta.client) nextTick(() => document.getElementById(stage.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}
// Anchors from the backend checklist (#shop-details, #prices-speeds, #review-go-live) open their stage.
function applyHash() {
  const hash = route.hash.replace('#', '')
  const found = STAGES.find(s => s.id === hash)
  if (found) goStage(found.key, false)
}
watch(() => route.hash, applyHash)
watch(readiness, (value: any) => {
  if (!value || stageTouched.value) return
  activeStage.value = value.current_stage === 'live' ? 'review_go_live' : value.current_stage
}, { immediate: true })
onMounted(applyHash)

const { busy, run } = useAction()
// Clients can only be offered a faster print when the shop says it can do one.
const speeds = ref<any[]>([])
const loadSpeeds = async () => { if (shop.value) speeds.value = (await api('pricing/shop-speed-settings/', { query: { shop: shop.value.id } }).catch(() => ({}))).tiers || [] }
watch(shop, loadSpeeds)

// Prefill from the account phone so the form starts mostly done.
watchEffect(() => {
  if (!create.phone_number && auth.user.value?.phone) create.phone_number = String(auth.user.value.phone)
})
async function createShop() {
  if (!(await run(() => api('shops/', { method: 'POST', body: { ...create } }), 'Shop created. Now add your prices.'))) return
  localStorage.removeItem('printy-printer-applicant')
  await auth.fetchMe()
  await Promise.all([shops.reload(), card.reload()])
}
const PAPER_KEYS = ['key', 'id', 'label', 'paper_name', 'gsm', 'paper_type', 'category', 'size', 'paper_base_price', 'single_print_base', 'double_print_base', 'heavy_paper_surcharge', 'surcharge_threshold_gsm', 'single_side_price', 'double_side_price', 'override_single_print', 'override_double_print', 'override_surcharge', 'supports_double_side', 'quantity_in_stock', 'active']
const pick = (row: any, keys: string[]) => Object.fromEntries(keys.filter(k => row[k] !== undefined && row[k] !== '').map(k => [k, row[k]]))
async function save(message = 'Price list saved.') {
  const body = {
    shop_slug: shop.value.slug,
    expected_version: card.data.value.version,
    paper_rows: papers.value.map(r => pick(r, PAPER_KEYS)),
    finishing_rows: finishings.value.map(r => pick(r, ['key', 'id', 'label', 'name', 'pricing_mode', 'unit', 'price', 'minimum_charge', 'override_rate', 'override_minimum', 'active'])),
    shop_details: Object.fromEntries(Object.entries(details).filter(([, v]) => v !== '' && v !== null && v !== undefined)),
  }
  const result = await run(() => api('shops/rate-card/setup/', { method: 'PATCH', body }), message)
  if (result) {
    card.data.value = result
    return true
  }
  return false
}
async function saveAndContinue() {
  if (await save('Shop details saved.')) goStage('pricing_speed')
}
async function saveSpeeds() {
  const tiers = speeds.value.map(t => ({ key: t.key, enabled: t.enabled, hours: t.hours || null }))
  const result = await run(() => api('pricing/shop-speed-settings/', {
    method: 'POST',
    body: { shop: shop.value.id, standard_turnaround_hours: details.standard_turnaround_hours || null, tiers },
  }), 'Speeds saved.')
  if (result) {
    speeds.value = result.tiers
    await card.reload()
  }
}
const missingSteps = ref<any[]>([])
const goLive = async () => {
  missingSteps.value = []
  const done = await run(async () => {
    try {
      return await api('shops/rate-card/onboarding-complete/', { method: 'POST', body: { shop_slug: shop.value.slug } })
    } catch (e: any) {
      // Name every missing field here, not only in the toast.
      missingSteps.value = e?.response?.data?.missing_steps || []
      throw e
    }
  }, 'Your shop is live. The Printy team reviews new shops within 24 hours.')
  if (done) {
    await Promise.all([card.reload(), shops.reload()])
    goStage('review_go_live', false)
  }
}
function stageDone(key: string) {
  return Boolean(readiness.value?.stages?.find((s: any) => s.key === key)?.done)
}
const activePaperCount = computed(() => papers.value.filter(r => r.active).length)
const activeFinishingCount = computed(() => finishings.value.filter(r => r.active).length)
const enabledSpeedCount = computed(() => speeds.value.filter(t => t.key !== 'standard' && t.enabled).length)
</script>
<template>
  <AppShell>
    <PageHeader title="My shop" subtitle="Three steps: your shop details, your prices and speeds, then review and go live. Printy prices jobs from what you enter here." />
    <DataState :loading="shops.loading.value" :error="shops.error.value" @retry="shops.reload">
      <form v-if="!shop" class="app-surface max-w-xl space-y-3 p-5" data-testid="create-shop" @submit.prevent="createShop">
        <p class="mini-label">Step 1 of 3 · Shop details</p>
        <h2 class="font-bold text-ink">Create your shop</h2>
        <div><label class="label" for="s-name">Shop name</label><input id="s-name" v-model="create.name" class="field" required></div>
        <div><label class="label" for="s-city">City</label><input id="s-city" v-model="create.city" class="field" required></div>
        <div><label class="label" for="s-area">Areas served</label><input id="s-area" v-model="create.service_area" class="field"></div>
        <div><label class="label" for="s-phone">Phone</label><input id="s-phone" v-model="create.phone_number" class="field" required></div>
        <button class="btn btn-primary" :disabled="busy">Create shop</button>
      </form>
      <DataState v-else :loading="card.loading.value" :error="card.error.value" @retry="card.reload">
        <div v-if="card.data.value" class="space-y-5">
          <!-- Readiness: score, stage, missing items and review ETA all come from the API. -->
          <section v-if="readiness" class="app-surface p-5" data-testid="onboarding-readiness" aria-labelledby="readiness-title">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="readiness-title" class="font-bold text-ink">{{ shop.name || 'Your shop' }} <StatusBadge :status="readiness.review_status === 'live' ? 'confirmed' : readiness.review_status === 'live_needs_attention' ? 'pending' : readiness.can_submit_for_review ? 'ready' : 'draft'" :label="readiness.review_status_label" /></h2>
                <p class="mt-1 text-sm text-muted">Review ETA: {{ readiness.review_eta.label }}. {{ readiness.review_eta.note }}</p>
              </div>
              <p class="role-display text-2xl font-bold tabular-nums text-ink" data-testid="onboarding-score"><span class="sr-only">Onboarding score </span>{{ readiness.score }}%</p>
            </div>
            <div class="mt-3 h-2 overflow-hidden rounded-full bg-canvas" role="progressbar" :aria-valuenow="readiness.score" aria-valuemin="0" aria-valuemax="100" aria-label="Onboarding score">
              <div class="h-full rounded-full bg-action" :style="{ width: `${readiness.score}%` }" />
            </div>
            <ol class="mt-4 grid gap-2 sm:grid-cols-3" data-testid="onboarding-stages" aria-label="Onboarding stages">
              <li v-for="stage in STAGES" :key="stage.key">
                <button
                  type="button"
                  class="w-full rounded-lg border px-3 py-2 text-left text-sm"
                  :class="activeStage === stage.key ? 'border-action bg-canvas font-semibold text-ink' : 'border-line text-muted'"
                  :aria-current="activeStage === stage.key ? 'step' : undefined"
                  :data-testid="`stage-tab-${stage.key}`"
                  @click="goStage(stage.key)"
                >
                  <span class="mini-label block">Stage {{ stage.index }}<span v-if="stageDone(stage.key)" class="ml-1 text-ok">✓ done</span></span>
                  {{ stage.label }}
                </button>
              </li>
            </ol>
            <div v-if="readiness.missing_items?.length" class="mt-4 rounded-lg border border-line bg-canvas p-4" role="status" data-testid="onboarding-missing">
              <p class="text-sm font-semibold text-ink">Still needed before you can go live:</p>
              <ul class="mt-2 space-y-1 text-sm text-muted">
                <li v-for="item in readiness.missing_items" :key="item.code">
                  <button type="button" class="text-left underline decoration-dotted" @click="goStage(item.stage)"><b class="text-ink">{{ item.label }}.</b></button>
                  {{ item.hint }}
                </li>
              </ul>
            </div>
            <p v-else-if="readiness.can_submit_for_review" class="mt-4 text-sm font-medium text-ok" data-testid="onboarding-ready">Everything is complete. Review your shop below and go live.</p>
            <p v-else-if="readiness.review_status === 'live'" class="mt-4 text-sm font-medium text-ok" data-testid="onboarding-live">Your shop is live. Buyers can find you and send requests.</p>
          </section>

          <div class="space-y-5">
            <!-- Stage 1: Shop details -->
            <section v-show="activeStage === 'shop_details'" id="shop-details" class="app-surface scroll-mt-24 p-5" data-testid="stage-shop-details">
              <form @submit.prevent="saveAndContinue">
                <p class="mini-label">Stage 1 of 3</p>
                <h2 class="font-bold text-ink">Shop details</h2>
                <p class="mt-1 text-sm text-muted">How clients and Printy reach you. This is the first thing buyers see.</p>
                <div class="mt-3 grid gap-3 sm:grid-cols-2">
                  <div><label class="label" for="d-name">Shop name</label><input id="d-name" v-model="details.shop_name" class="field" required></div>
                  <div><label class="label" for="d-wa">WhatsApp number</label><input id="d-wa" v-model="details.whatsapp_number" class="field" required></div>
                  <div><label class="label" for="d-loc">Location</label><input id="d-loc" v-model="details.location_area" class="field" required></div>
                </div>
                <div class="mt-4 flex flex-wrap gap-3">
                  <button class="btn btn-primary" :disabled="busy">Save &amp; continue to prices</button>
                </div>
              </form>
            </section>

            <!-- Stage 2: Prices & speeds -->
            <div v-show="activeStage === 'pricing_speed'" id="prices-speeds" class="scroll-mt-24 space-y-5" data-testid="stage-prices-speeds">
              <section class="app-surface p-5">
                <p class="mini-label">Stage 2 of 3</p>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h2 class="font-bold text-ink">Prices &amp; speeds</h2>
                  <button type="button" class="btn btn-quiet" @click="goStage('shop_details')">← Shop details</button>
                </div>
                <p class="mt-1 text-sm text-muted">Tick the offers you sell and fill in your prices. Printy prices every job from this list.</p>
                <div class="mt-3 max-w-xs">
                  <label class="label" for="d-hours">Standard turnaround (working hours)</label>
                  <input id="d-hours" v-model.number="details.standard_turnaround_hours" type="number" min="1" class="field" required>
                  <p class="mt-1 text-xs text-muted">Faster options are calculated from this. You set how many hours each faster option takes below.</p>
                </div>
              </section>
              <section class="app-surface overflow-x-auto p-5">
                <h2 class="font-bold text-ink">Papers and printing (KES per sheet)</h2>
                <table class="mt-3 w-full min-w-[640px] text-left text-sm [&_td]:py-1 [&_td]:pr-3 [&_th]:pr-4">
                  <thead><tr class="mini-label"><th class="py-2">Offer</th><th>Paper</th><th>Paper cost</th><th>Print 1 side</th><th>Print 2 sides</th></tr></thead>
                  <tbody>
                    <tr v-for="row in papers" :key="row.key" class="border-t border-line">
                      <td class="py-2"><input v-model="row.active" type="checkbox" :aria-label="`Offer ${row.label}`"></td>
                      <td>{{ row.label }} <span class="text-xs text-muted">{{ row.size }}</span></td>
                      <td><input v-model="row.paper_base_price" type="number" min="0" step="0.01" class="field w-28" :aria-label="`${row.label} paper cost`"></td>
                      <td><input v-model="row.single_print_base" type="number" min="0" step="0.01" class="field w-28" :aria-label="`${row.label} single sided`"></td>
                      <td><input v-model="row.double_print_base" type="number" min="0" step="0.01" class="field w-28" :aria-label="`${row.label} double sided`"></td>
                    </tr>
                  </tbody>
                </table>
              </section>
              <section class="app-surface overflow-x-auto p-5">
                <h2 class="font-bold text-ink">Finishing (KES)</h2>
                <p class="mt-1 text-sm text-muted">Optional. Add finishing only if your shop sells it.</p>
                <table class="mt-3 w-full min-w-[520px] text-left text-sm [&_td]:py-1 [&_td]:pr-3 [&_th]:pr-4">
                  <thead><tr class="mini-label"><th class="py-2">Offer</th><th>Finishing</th><th>Price</th><th>Minimum charge</th></tr></thead>
                  <tbody>
                    <tr v-for="row in finishings" :key="row.key" class="border-t border-line">
                      <td class="py-2"><input v-model="row.active" type="checkbox" :aria-label="`Offer ${row.label}`"></td>
                      <td>{{ row.label }} <span class="text-xs text-muted">per {{ row.unit }}</span></td>
                      <td><input v-model="row.price" type="number" min="0" step="0.01" class="field w-28" :aria-label="`${row.label} price`"></td>
                      <td><input v-model="row.minimum_charge" type="number" min="0" step="0.01" class="field w-28" :aria-label="`${row.label} minimum`"></td>
                    </tr>
                  </tbody>
                </table>
              </section>
              <div class="flex flex-wrap gap-3">
                <button type="button" class="btn btn-primary" :disabled="busy" @click="save()">Save prices &amp; speeds</button>
                <button type="button" class="btn btn-secondary" :disabled="busy" @click="goStage('review_go_live')">Continue to review</button>
              </div>
              <form v-if="speeds.length" class="app-surface p-5" @submit.prevent="saveSpeeds">
                <h2 class="font-bold text-ink">Faster printing <span class="font-normal text-muted">(optional)</span></h2>
                <p class="mt-1 text-sm text-muted">Clients can ask for a faster print. Tick what your shop can do. Printy adds the extra charge to your price.</p>
                <ul class="mt-3 space-y-2">
                  <li v-for="t in speeds" :key="t.key" class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line p-3 text-sm">
                    <label class="flex min-w-[160px] flex-1 cursor-pointer items-center gap-3"><input v-model="t.enabled" type="checkbox" :disabled="t.key === 'standard'"><span><b class="block text-ink">{{ t.label }}</b><span class="text-xs text-muted">{{ t.surcharge_percent }}% extra on production</span></span></label>
                    <label class="flex items-center gap-2 text-muted">Ready in <input v-model.number="t.hours" type="number" min="1" class="field w-20!" :disabled="!t.enabled || t.key === 'standard'" :aria-label="`${t.label} working hours`"> working hours</label>
                  </li>
                </ul>
                <button class="btn btn-primary mt-3" :disabled="busy">Save speeds</button>
              </form>
            </div>

            <!-- Stage 3: Review & go live -->
            <section v-show="activeStage === 'review_go_live'" id="review-go-live" class="app-surface scroll-mt-24 p-5" data-testid="stage-review-go-live">
              <p class="mini-label">Stage 3 of 3</p>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="font-bold text-ink">Review &amp; go live</h2>
                <button type="button" class="btn btn-quiet" @click="goStage('pricing_speed')">← Prices &amp; speeds</button>
              </div>
              <p class="mt-1 text-sm text-muted">Check what buyers will see. Going live publishes your shop so print managers can find you and send work.</p>
              <dl class="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div class="rounded-lg border border-line p-3"><dt class="mini-label">Shop</dt><dd class="mt-1 text-ink">{{ details.shop_name || shop.name }}</dd><dd class="text-muted">{{ details.location_area || 'No location yet' }} · {{ details.whatsapp_number || 'No WhatsApp yet' }}</dd></div>
                <div class="rounded-lg border border-line p-3"><dt class="mini-label">Standard turnaround</dt><dd class="mt-1 text-ink">{{ details.standard_turnaround_hours ? `${details.standard_turnaround_hours} working hours` : 'Not set yet' }}</dd><dd class="text-muted">{{ enabledSpeedCount }} faster option{{ enabledSpeedCount === 1 ? '' : 's' }} switched on</dd></div>
                <div class="rounded-lg border border-line p-3"><dt class="mini-label">Paper offers active</dt><dd class="mt-1 text-ink">{{ activePaperCount }}</dd></div>
                <div class="rounded-lg border border-line p-3"><dt class="mini-label">Finishing offers active</dt><dd class="mt-1 text-ink">{{ activeFinishingCount }}</dd></div>
              </dl>
              <div v-if="missingSteps.length" class="mt-3 rounded-lg border border-line bg-canvas p-4" role="alert">
                <p class="text-sm font-semibold text-ink">Your shop is not ready to go live yet. Still needed:</p>
                <ul class="mt-2 space-y-1 text-sm text-muted">
                  <li v-for="s in missingSteps" :key="s.code"><b class="text-ink">{{ s.title }}.</b> {{ s.hint }}</li>
                </ul>
              </div>
              <p v-if="readiness?.review_status === 'live_needs_attention'" class="mt-3 text-sm text-danger" role="status">Your shop is live, but some details are missing again. Complete the checklist above to keep receiving work.</p>
              <p v-else-if="readiness?.review_status === 'live'" class="mt-3 text-sm font-medium text-ok" role="status">Your shop is live. Review ETA: {{ readiness.review_eta.label }}.</p>
              <p v-else-if="!readiness?.can_submit_for_review" class="mt-3 text-sm text-muted">Finish the missing items in stages 1 and 2 to unlock go live.</p>
              <div class="mt-4 flex flex-wrap gap-3">
                <button type="button" class="btn btn-primary" :disabled="busy || !readiness?.can_submit_for_review" data-testid="go-live" @click="goLive">{{ readiness?.review_status === 'live' ? 'Shop is live' : 'Go live' }}</button>
              </div>
            </section>
          </div>
        </div>
      </DataState>
    </DataState>
  </AppShell>
</template>
