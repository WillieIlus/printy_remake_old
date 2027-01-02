<script setup lang="ts">
import { paymentOutcome, paymentStateLabel } from '../../../utils/payment'
import { buyerArtworkConfirmationRequired, buyerArtworkUploadRequired, buyerPaymentRequired, buyerReceiptRequired } from '../../../utils/jobCards'

const id = Number(useRoute().params.id)
const tracked = useResource(async () => (await api(`dashboard/client/tracked-jobs/${id}/`)).job)
const files = useResource(() => api(`managed-jobs/${id}/files/`))
const card = useResource(async () => (await api(`managed-jobs/${id}/card/`)).jobs?.[0])
// The list row is the only place that names the quote, the total and the manager together.
const row = useResource(async () => asList(await api('dashboard/client/jobs/')).find(j => j.id === id))
const payments = useResource(() => api(`managed-jobs/${id}/payments/`))
const job = computed<any>(() => tracked.data.value)
const step = computed<any>(() => job.value?.next_step)
// Dispatch and receipt are separate events. The API exposes the recorded delivery
// time even when an older job has no handover code.
const onItsWay = computed(() => buyerReceiptRequired(job.value, row.data.value))
const dispatched = computed(() => onItsWay.value || ['delivered', 'completed', 'closed'].includes(String(job.value?.status || '')) || !!job.value?.delivered_at)
const artworkConfirmation = computed(() => buyerArtworkConfirmationRequired(job.value, row.data.value)
  ? job.value?.artwork_confirmation || row.data.value?.artwork_confirmation || null
  : null)
const needsArtwork = computed(() => !dispatched.value && !artworkConfirmation.value
  && buyerArtworkUploadRequired(job.value, row.data.value))
const actionPanel = computed(() => onItsWay.value || needsArtwork.value || Boolean(artworkConfirmation.value))
const paymentRows = computed<any[]>(() => {
  const payload = payments.data.value
  const rows = Array.isArray(payload) ? payload : payload?.payments || payload?.results || []
  return [...rows].sort((a, b) => Number(a.id || 0) - Number(b.id || 0))
})
const latestPayment = computed<any>(() => paymentRows.value[paymentRows.value.length - 1] || null)
const canPay = computed(() => buyerPaymentRequired(job.value, row.data.value)
  && (!latestPayment.value || paymentOutcome(latestPayment.value).canRetry))
const paymentConfirmed = computed(() => Boolean(job.value?.payment_confirmed || row.data.value?.payment_confirmed
  || paymentOutcome(latestPayment.value).key === 'paid'))
const paymentAmount = computed(() => row.data.value?.pricing?.client_total || job.value?.pricing?.client_total)
const qc = computed<any>(() => card.data.value?.qc || null)
const completed = computed(() => ['completed', 'closed'].includes(String(job.value?.status || '').trim().toLowerCase()))
const qcDetail = computed(() => {
  const value = qc.value
  if (!value) return ''
  if (value.state === 'passed') return value.passed_at ? `Your print manager approved the finished work on ${dateTime(value.passed_at)}.` : 'Your print manager approved the finished work.'
  if (value.state === 'waiting_for_manager') return 'Your print manager checks the finished work before it is sent to you.'
  if (value.state === 'waiting_for_printer') return 'Production is still in progress.'
  if (value.state === 'not_started') return 'The quality check starts after printing.'
  return ''
})
// Internal notes add nothing for a client, and "Delivered" is recorded when the parcel leaves, not when it arrives.
const INTERNAL = ['Action recorded', 'Production update', 'Stage started', 'Handed off', 'Stage correction recorded']
const history = computed<any[]>(() => (card.data.value?.thread || []).filter((e: any) => e.type !== 'message' && !INTERNAL.includes(e.title) && (e.title !== 'Issue raised' || e.actor?.role === 'buyer')).map((e: any) => (e.title === 'Delivered' ? { ...e, title: 'Sent to you' } : e)).reverse())
const who = (role?: string) => (role === 'buyer' ? 'You' : role === 'manager' ? 'Your print manager' : 'Printy')
const { contacts, connection } = useLive()
const code = ref('')
const wrong = ref('')
const handoverValid = computed(() => {
  const value = handoverCode(code.value)
  return value.length >= 4 && value.length <= 12
})
const { busy, run } = useAction()
const toast = useToast()
const reload = () => Promise.all([tracked.reload(), files.reload(), card.reload(), row.reload(), payments.reload()])
useJobNews(id, reload)
async function confirm() {
  wrong.value = ''
  const normalized = handoverCode(code.value)
  if (normalized.length < 4 || normalized.length > 12) {
    wrong.value = 'Enter the 4 to 12 letters or digits from the parcel.'
    return
  }
  await run(async () => {
    // The server says how many tries are left. That has to stay on screen, next to the field.
    try { await api(`managed-jobs/${id}/actions/next/`, { method: 'POST', body: { code: 'confirm_delivery', handover_code: normalized } }) }
    catch (e) { wrong.value = errorMessage(e); return }
    toast.show('Delivery confirmed. Thank you.')
    await reload()
  })
}
</script>
<template>
  <AppShell>
    <LegacyTicketLink :key="id" kind="buyer-job" :id="id" />
    <DataState :loading="tracked.loading.value" :error="tracked.error.value" @retry="reload">
      <template v-if="job">
        <PageHeader back="/buyer/jobs" :kicker="job.job_code" :title="job.short_title || job.title" :subtitle="job.short_title ? job.title : ''"><StatusBadge v-bind="jobStage(job)" /></PageHeader>
        <section class="app-surface role-info-card p-5">
          <StageList
            :stages="job.ticket?.stages || job.stages"
            :job="job"
            :row="row.data.value"
            :ticket="job.ticket"
            :status="jobStage(job)"
            role="buyer"
            :connection="connection"
            :refresh="reload"
          />
        </section>
        <div class="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div class="space-y-5">
            <section class="app-surface p-5" :class="actionPanel ? 'role-action-card' : 'role-info-card'">
              <h2 class="font-bold text-ink">Next step</h2>
              <JobProblem class="mt-3" :job-id="id" role="buyer" :problem="card.data.value?.problem" />
              <template v-if="dispatched">
                <p class="mt-1 text-sm font-semibold text-ink">Your order was sent. {{ ['completed', 'closed'].includes(String(job.status || '')) ? 'You confirmed receipt.' : 'Waiting for you to confirm receipt.' }}</p>
                <p v-if="job.delivered_at" class="mt-1 text-sm text-muted">Sent {{ dateTime(job.delivered_at) }}</p>
                <template v-if="onItsWay">
                  <p class="mt-1 text-sm text-ink">{{ job.handover_code ? 'Type the handover code that came with the parcel.' : 'Confirm that the order is in your hands.' }}</p>
                  <p class="mt-1 text-sm text-muted">Only confirm once the order is in your hands. This completes the job and releases the payment.</p>
                  <form class="mt-3 space-y-2" novalidate @submit.prevent="confirm">
                    <label class="label" for="handover">Handover code</label>
                    <input id="handover" v-model="code" class="field max-w-xs font-bold uppercase tracking-[.18em]" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" :aria-invalid="!!wrong" aria-describedby="handover-wrong" @input="wrong = ''">
                    <p id="handover-wrong" role="alert" class="text-sm text-danger">{{ wrong }}</p>
                    <div class="flex flex-wrap items-center gap-2">
                      <button class="btn btn-primary" :disabled="busy || !handoverValid">I received it</button>
                      <button v-if="job.handover_code" type="button" class="btn btn-quiet" @click="code = job.handover_code">Fill in the code from the parcel</button>
                    </div>
                  </form>
                </template>
              </template>
              <template v-else>
                <p class="mt-1 text-sm font-semibold text-ink">{{ step?.headline || job.stage_note }}</p>
                <p v-if="step?.waiting_label" class="mt-1 text-sm text-muted">{{ step.waiting_label }}{{ step.reassurance ? `. ${step.reassurance}.` : '' }}</p>
                <ArtworkResponse v-if="artworkConfirmation" class="mt-3" :job-id="id" :confirmation="artworkConfirmation" :busy="busy" @responded="reload" />
                <ArtworkUpload v-else-if="needsArtwork" class="mt-3" :job-id="id" :busy="busy" @uploaded="reload" />
              </template>
            </section>
            <section v-if="qc?.required" class="app-surface role-info-card p-5" data-testid="buyer-qc-status">
              <h2 class="font-bold text-ink">Quality check</h2>
              <p class="mt-1 text-sm font-semibold text-ink">{{ qc.label }}</p>
              <p v-if="qcDetail" class="mt-1 text-sm text-muted">{{ qcDetail }}</p>
              <p v-if="qc.state === 'waiting_for_manager'" class="mt-2 text-xs text-muted">Nothing is sent to you before your print manager approves the print.</p>
            </section>
            <JobMessages :job-id="id" role="buyer" :names="{ client: row.data.value?.manager_name }" :summary="job.short_title || job.title" />
          </div>
          <aside class="space-y-5">
            <section class="app-surface p-5" :class="canPay ? 'role-action-card' : 'role-info-card'" data-testid="managed-job-payment">
              <h2 class="font-bold text-ink">Payment</h2>
              <p class="mt-2 text-sm text-muted">{{ paymentConfirmed ? 'Payment confirmed. Your order is protected until receipt is confirmed.' : paymentStateLabel(latestPayment || row.data.value) }}</p>
              <MpesaPayment v-if="canPay || latestPayment" class="mt-3" :payment-id="latestPayment?.id" :managed-job-id="id" :amount="paymentAmount" :readonly="!canPay" @paid="reload" />
              <p v-else-if="!paymentConfirmed" class="mt-3 text-sm text-muted">Payment opens when your manager sends the quote.</p>
              <ul v-if="paymentRows.length" class="role-display mt-3 space-y-1 rounded-lg p-3 text-sm">
                <li v-for="payment in paymentRows.slice().reverse()" :key="payment.id" class="flex justify-between gap-3">
                  <span>{{ payment.reference || payment.payment_reference || `Payment ${payment.id}` }}</span>
                  <span class="font-semibold">{{ paymentStateLabel(payment) }}</span>
                </li>
              </ul>
            </section>
            <section v-if="row.data.value" class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Your order</h2>
              <dl class="role-display mt-3 space-y-2 rounded-lg p-3 text-sm">
                <div class="flex justify-between gap-3"><dt class="text-muted">{{ row.data.value.payment_confirmed ? 'Total paid' : 'Order total' }}</dt><dd class="font-bold tabular-nums text-ink">{{ money(row.data.value.pricing?.client_total) }}</dd></div>
                <div class="flex justify-between gap-3"><dt class="text-muted">Print manager</dt><dd class="text-right text-ink">{{ contacts[`job:${id}:client`]?.name || row.data.value.manager_name }}<span v-if="row.data.value.manager_verification_detail" class="block text-xs text-muted">{{ row.data.value.manager_verification_detail }}</span></dd></div>
                <div v-if="job.speed?.label" class="flex justify-between gap-3" data-testid="job-speed"><dt class="text-muted">Speed</dt><dd class="text-right text-ink">{{ job.speed.label }}<span v-if="job.speed.turnaround_hours" class="block text-xs text-muted">about {{ job.speed.turnaround_hours }} working hours</span></dd></div>
              </dl>
              <p v-if="row.data.value.payment_state" class="mt-2 text-xs text-muted">Payment: {{ paymentStateLabel(row.data.value) }}</p>
              <NuxtLink v-if="row.data.value.quote_request_id" :to="`/buyer/quotes/${row.data.value.quote_request_id}`" class="btn btn-secondary mt-4 w-full">See the quote</NuxtLink>
            </section>
            <section class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Artwork and files</h2>
              <p v-if="job.artwork_status_label" class="mt-1 text-sm text-muted">{{ job.artwork_status_label }}</p>
              <ul class="role-display mt-2 space-y-2 rounded-lg p-3 text-sm"><li v-for="f in asList(files.data.value)" :key="f.id"><FilePreviewLink :file="f" /> <span class="text-xs text-muted">v{{ f.version }}</span></li></ul>
            </section>
            <section v-if="history.length" class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">History</h2>
              <ol class="role-display mt-3 space-y-2 rounded-lg p-3 text-sm"><li v-for="e in history" :key="e.id"><b class="text-ink">{{ e.title }}</b><span class="block text-xs text-muted">{{ who(e.actor?.role) }} · {{ dateTime(e.at) }}</span></li></ol>
            </section>
            <DisputeForm :job-id="id" :disputed="job.dispute_open" @opened="reload" />
            <ReferralShare v-if="completed" data-testid="completion-share" />
          </aside>
        </div>
      </template>
    </DataState>
  </AppShell>
</template>
