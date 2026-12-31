<script setup lang="ts">
import { paymentOutcome, paymentStateLabel } from '~/utils/payment'
import { buyerArtworkConfirmationRequired, buyerArtworkUploadRequired, buyerPaymentRequired, buyerReceiptRequired } from '~/utils/jobCards'
import { handoverCode } from '~/utils/format'
import { words } from '~/utils/format'

/** Buyer stage panels for the canonical Job Ticket. Every mutation uses an
 * existing authorised endpoint; the backend remains authoritative. */
const props = defineProps<{ payload: any; jobId: number; quoteId: number }>()
const emit = defineEmits<{ reload: [] }>()

const { busy, run } = useAction()
const toast = useToast()
const code = ref('')
const wrong = ref('')
const changeOpen = ref(false)
const changeText = ref('')
const reason = ref('')

const tracked = useResource(async () => props.jobId ? (await api(`dashboard/client/tracked-jobs/${props.jobId}/`)).job : null)
const row = useResource(async () => asList(await api('dashboard/client/jobs/')).find(j => j.id === props.jobId) || null)
const files = useResource(async () => props.jobId ? api(`managed-jobs/${props.jobId}/files/`) : [])
const payments = useResource(async () => props.jobId ? api(`managed-jobs/${props.jobId}/payments/`) : [])
const q = computed<any>(() => props.payload?.quote || null)
const response = computed<any>(() => q.value?.latest_response || null)
const open = computed(() => ['sent', 'revised', 'modified'].includes(response.value?.status))
const artworkConfirmation = computed(() => buyerArtworkConfirmationRequired(tracked.data.value, row.data.value)
  ? tracked.data.value?.artwork_confirmation || row.data.value?.artwork_confirmation || null
  : null)
const onItsWay = computed(() => buyerReceiptRequired(tracked.data.value, row.data.value))
const needsArtwork = computed(() => props.jobId > 0 && !onItsWay.value && !artworkConfirmation.value
  && buyerArtworkUploadRequired(tracked.data.value, row.data.value))
const canPay = computed(() => buyerPaymentRequired(tracked.data.value, row.data.value))
const paymentRows = computed<any[]>(() => {
  const data = payments.data.value
  const rows = Array.isArray(data) ? data : data?.payments || data?.results || []
  return [...rows].sort((a, b) => Number(a.id || 0) - Number(b.id || 0))
})
const latestPayment = computed<any>(() => paymentRows.value.at(-1) || null)
const paymentAmount = computed(() => row.data.value?.pricing?.client_total || response.value?.total || tracked.data.value?.pricing?.client_total)
const paymentConfirmed = computed(() => Boolean(
  tracked.data.value?.payment_confirmed
  || row.data.value?.payment_confirmed
  || paymentOutcome(latestPayment.value).key === 'paid',
))
const handoverValid = computed(() => {
  const value = handoverCode(code.value)
  return value.length >= 4 && value.length <= 12
})
const brief = computed<[string, string][]>(() => {
  const inputs = q.value?.request_snapshot?.calculator_inputs || {}
  const rows = Object.entries(inputs)
    .filter(([k, v]) => !['quantity', 'product_type'].includes(k) && typeof v === 'string' && v && v !== 'none')
    .map(([k, v]) => [words(k), /^[a-z_]+$|^[A-Z_]+$/.test(v as string) ? words((v as string).toLowerCase()) : v])
  return [...rows, ['Delivery area', q.value?.request_snapshot?.request_details?.delivery_location]].filter(r => r[1]) as [string, string][]
})
const qc = computed<any>(() => props.payload?.card?.qc || null)

function reloadAll() { emit('reload') }

async function accept() {
  if (!response.value?.id) return
  const base = `client/responses/${response.value.id}`
  const ok = await run(async () => {
    if (q.value?.price_updated) await api(`${base}/acknowledge/`, { method: 'POST', body: {} })
    if (q.value?.date_updated) await api(`${base}/acknowledge-date/`, { method: 'POST', body: {} })
    return api(`${base}/accept/`, { method: 'POST', body: {} })
  }, 'Quote accepted.')
  if (ok) reloadAll()
}

async function reject() {
  if (!response.value?.id) return
  const ok = await run(() => api(`client/responses/${response.value.id}/reject/`, { method: 'POST', body: { reason: reason.value } }), 'Quote declined.')
  if (ok) reloadAll()
}

async function requestChange() {
  if (!response.value?.id) return
  const ok = await run(() => api(`client/responses/${response.value.id}/reply/`, {
    method: 'POST',
    body: { message_type: 'client_change_request', message: changeText.value.trim() },
  }), 'Change request sent to your manager.')
  if (ok) { changeText.value = ''; changeOpen.value = false; reloadAll() }
}

async function upload(file: File) {
  const form = new FormData()
  form.append('file', file)
  form.append('name', file.name)
  const endpoint = props.jobId ? `quote-requests/${props.quoteId}/attachments/` : `quote-requests/${props.quoteId}/attachments/`
  const ok = await run(() => api(endpoint, { method: 'POST', body: form }), 'Artwork sent for review.')
  if (ok) reloadAll()
}

async function confirm() {
  wrong.value = ''
  const normalized = handoverCode(code.value)
  if (normalized.length < 4 || normalized.length > 12) {
    wrong.value = 'Enter the 4 to 12 letters or digits from the parcel.'
    return
  }
  await run(async () => {
    try {
      await api(`managed-jobs/${props.jobId}/actions/next/`, { method: 'POST', body: { code: 'confirm_delivery', handover_code: normalized } })
    } catch (e) { wrong.value = errorMessage(e); return }
    toast.show('Delivery confirmed. Thank you.')
    reloadAll()
  })
}
</script>

<template>
  <div class="space-y-5">
    <!-- Stage 1: Quote -->
    <section class="app-surface role-info-card p-5" id="ticket-quote-panel" data-testid="ticket-quote-panel">
      <h2 class="font-bold text-ink">Quote &amp; request</h2>
      <ul class="mt-3 space-y-1 text-sm text-ink">
        <li v-for="(s, i) in q?.spec_summary || []" :key="i">{{ s.quantity }} × {{ s.product_name || s.title }} <span class="text-muted">{{ s.spec_text }}</span></li>
      </ul>
      <dl v-if="brief.length" class="role-display mt-3 grid gap-x-8 gap-y-2 rounded-lg p-3 text-sm sm:grid-cols-2">
        <div v-for="[label, value] in brief" :key="label" class="flex justify-between gap-3"><dt class="text-muted">{{ label }}</dt><dd class="text-right text-ink">{{ value }}</dd></div>
      </dl>
      <template v-if="response">
        <p class="role-display mt-3 rounded-lg px-3 py-2 text-2xl font-bold tabular-nums text-ink">{{ money(response.total) }}</p>
        <p v-if="response.speed?.label" class="mt-1 text-sm text-muted">Speed: {{ response.speed.label }}</p>
        <p v-if="response.note" class="mt-2 text-sm text-muted">{{ response.note }}</p>
        <div v-if="open" class="mt-3 flex flex-wrap gap-2">
          <button type="button" class="btn btn-primary" :disabled="busy" @click="accept">Accept quote</button>
          <button type="button" class="btn btn-secondary" :aria-expanded="changeOpen" @click="changeOpen = !changeOpen">Request a change</button>
        </div>
        <form v-if="changeOpen" class="mt-3 space-y-2" @submit.prevent="requestChange">
          <label class="label" for="jt-change">What should change?</label>
          <textarea id="jt-change" v-model="changeText" class="field" rows="3" required />
          <button class="btn btn-primary" :disabled="busy || !changeText.trim()">Send change request</button>
        </form>
        <details v-if="open" class="mt-2"><summary class="cursor-pointer text-sm text-muted">Decline this quote</summary>
          <form class="mt-2 space-y-2" @submit.prevent="reject"><input v-model="reason" class="field" aria-label="Reason" placeholder="Reason" required><button class="btn btn-danger" :disabled="busy">Decline</button></form>
        </details>
      </template>
      <p v-else class="mt-3 text-sm text-muted">{{ q?.manager_ownership?.next_step?.description || 'Waiting for your print manager to send a quote.' }}</p>
    </section>

    <!-- Stage 2: Payment -->
    <section class="app-surface role-info-card p-5" :class="{ 'role-action-card': canPay }" id="ticket-payment-panel" data-testid="ticket-payment-panel">
      <h2 class="font-bold text-ink">Payment</h2>
      <p class="mt-1 text-sm text-muted">{{ paymentConfirmed ? 'Payment confirmed.' : paymentStateLabel(latestPayment || row.data.value) }}</p>
      <MpesaPayment v-if="canPay || latestPayment" class="mt-3" :payment-id="latestPayment?.id" :managed-job-id="jobId || undefined" :amount="paymentAmount" :readonly="!canPay" @paid="reloadAll" />
      <p v-else-if="!paymentConfirmed" class="mt-3 text-sm text-muted">Payment opens when your manager sends the quote.</p>
      <ul v-if="paymentRows.length" class="role-display mt-3 space-y-1 rounded-lg p-3 text-sm">
        <li v-for="payment in paymentRows" :key="payment.id" class="flex justify-between gap-3">
          <span>{{ payment.reference || `Payment ${payment.id}` }}</span>
          <span class="font-semibold">{{ paymentStateLabel(payment) }}</span>
        </li>
      </ul>
    </section>

    <!-- Stage 3: Artwork -->
    <section class="app-surface role-info-card p-5" :class="{ 'role-action-card': needsArtwork || artworkConfirmation }" id="ticket-artwork-panel" data-testid="ticket-artwork-panel">
      <h2 class="font-bold text-ink">Artwork</h2>
      <p class="mt-1 text-sm text-muted">{{ q?.artwork?.approved ? 'Artwork approved.' : q?.artwork?.review?.note || q?.artwork?.reference || (q?.artwork?.state === 'missing' ? 'No file received yet.' : 'Uploaded for review.') }}</p>
      <ul class="mt-2 space-y-2 text-sm"><li v-for="a in q?.attachments || []" :key="a.id"><FilePreviewLink :file="a" quote-attachment label="Preview artwork" thumbnail /></li></ul>
      <ul v-if="asList(files.data.value).length" class="mt-2 space-y-2 text-sm"><li v-for="f in asList(files.data.value)" :key="f.id"><FilePreviewLink :file="f" /> <span class="text-xs text-muted">v{{ f.version }}</span></li></ul>
      <ArtworkResponse v-if="artworkConfirmation" class="mt-3" :job-id="jobId" :confirmation="artworkConfirmation" :busy="busy" @responded="reloadAll" />
      <ArtworkUpload v-else-if="needsArtwork" class="mt-3" :job-id="jobId" :busy="busy" @uploaded="reloadAll" />
      <div v-else-if="quoteId && !q?.artwork?.approved" class="mt-3"><FileInput :busy="busy" @file="upload" /></div>
    </section>

    <!-- Stage 4: Production (customer-safe summary) -->
    <section v-if="qc?.required" class="app-surface role-info-card p-5" id="ticket-production-panel" data-testid="ticket-production-panel">
      <h2 class="font-bold text-ink">Production</h2>
      <p class="mt-1 text-sm font-semibold text-ink">{{ qc.label }}</p>
      <p v-if="qc.state === 'waiting_for_manager'" class="mt-2 text-xs text-muted">Nothing is sent to you before your print manager approves the print.</p>
    </section>

    <!-- Stage 5: Delivery -->
    <section v-if="jobId" class="app-surface role-info-card p-5" :class="{ 'role-action-card': onItsWay }" id="ticket-delivery-panel" data-testid="ticket-delivery-panel">
      <h2 class="font-bold text-ink">Delivery</h2>
      <p class="mt-1 text-sm font-semibold text-ink">
        {{ onItsWay ? 'Your order is on its way. Confirm receipt once it is in your hands.' : tracked.data.value?.delivered_at ? `Sent ${dateTime(tracked.data.value.delivered_at)}` : 'We will notify you when your parcel is sent.' }}
      </p>
      <form v-if="onItsWay" class="mt-3 space-y-2" novalidate @submit.prevent="confirm">
        <label class="label" for="jt-handover">Handover code</label>
        <input id="jt-handover" v-model="code" class="field max-w-xs font-bold uppercase tracking-[.18em]" maxlength="16" autocomplete="off" :aria-invalid="!!wrong" @input="wrong = ''">
        <p v-if="wrong" role="alert" class="text-sm text-danger">{{ wrong }}</p>
        <button class="btn btn-primary" :disabled="busy || !handoverValid">I received it</button>
      </form>
    </section>

    <DisputeForm v-if="jobId" :job-id="jobId" :disputed="tracked.data.value?.dispute_open" @opened="reloadAll" />
  </div>
</template>
