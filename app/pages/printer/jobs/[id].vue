<script setup lang="ts">
import { printerProofRequired } from '../../../utils/jobCards'
import { printerAdvanceRequest } from '../../../utils/jobActions'

const id = Number(useRoute().params.id)
// A job can be reassigned; the newest assignment for this shop is the live one.
const assignment = useResource(async () => asList(await api('shop/assignments/')).filter(a => a.managed_job === id).sort((a, b) => b.id - a.id)[0] || null)
const files = useResource(() => api(`managed-jobs/${id}/files/`))
// The job card carries the handover code once the parcel is on its way.
const card = useResource(async () => (await api(`managed-jobs/${id}/card/`)).jobs?.[0])
const a = computed<any>(() => assignment.data.value)
const allowed = computed<string[]>(() => a.value?.next_allowed_actions || [])
const note = ref('')
const { busy, run } = useAction()
const toast = useToast()
const dispatchBusy = ref(false)
const dispatchError = ref('')
const dispatchResult = ref<any>(null)
async function act(path: 'accept' | 'reject' | 'advance' | 'undo' | 'report-issue', message: string) {
  const request = path === 'advance'
    ? printerAdvanceRequest(a.value.id, a.value.printer_action, crypto.randomUUID())
    : { path: `job-assignments/${a.value.id}/${path}/`, body: { note: note.value } }
  if (await run(() => api(request.path, { method: 'POST', body: request.body }), message)) { note.value = ''; reload() }
}
const reload = () => Promise.all([assignment.reload(), card.reload(), files.reload()])
async function dispatch(handover_code: string) {
  if (dispatchBusy.value) return
  dispatchBusy.value = true
  dispatchError.value = ''
  try {
    const result = await api(`managed-jobs/${id}/delivery/mark-delivered/`, { method: 'POST', body: { handover_code } })
    dispatchResult.value = result && typeof result === 'object'
      ? result
      : { handover_code }
    toast.show('Marked as delivered. Send the code with the parcel.')
    await reload()
  } catch (e) {
    dispatchError.value = errorMessage(e)
  } finally {
    dispatchBusy.value = false
  }
}
// The same stages as the client and the manager see. The shop's own steps only fill in when the card is missing.
const stages = computed<any[]>(() => card.data.value?.ticket?.stages?.length ? card.data.value.ticket.stages : a.value.production_timeline_steps.map((s: any) => ({ ...s, state: s.state === 'completed' ? 'done' : s.state })))
const sentCode = computed(() => dispatchResult.value?.handover_code || card.data.value?.delivery?.handover_code || '')
const deliveredAt = computed(() => dispatchResult.value?.delivered_at || card.data.value?.delivery?.delivered_at || a.value?.delivered_at || '')
const disputed = computed(() => a.value?.managed_job_status === 'disputed')
const received = computed(() => ['completed', 'closed'].includes(a.value?.managed_job_status))
// Finished, and nothing is wrong that has to be solved first.
const checking = computed(() => waitsForCheck(a.value) && card.data.value?.problem?.kind !== 'production')
const { connection } = useLive()
useJobNews(id, reload)
// Only offer an advance step when the server says there is one.
const advanceLabel = computed(() => {
  const step = a.value?.printer_action
  return step?.stage_key && step.action !== 'none' ? step.label : ''
})
const canUploadProof = computed(() => printerProofRequired(a.value, card.data.value))
const actionPanel = computed(() => !disputed.value && !received.value && Boolean(
  allowed.value.includes('accept') || allowed.value.includes('mark_delivered')
  || advanceLabel.value || a.value?.can_undo || canUploadProof.value
  || (!sentCode.value && !received.value),
))
const spec = computed(() => Object.entries(a.value?.canonical?.spec_summary || {})
  .filter(([key, value]) => value !== null && value !== '' && value !== 'none' && (key !== 'product_type' || productName(value)))
  .map(([key, value]) => [words(key), typeof value === 'string' && /^([a-z]+(_[a-z]+)*|[A-Z_]+)$/.test(value) ? words(value.toLowerCase()) : value]))
</script>
<template>
  <AppShell>
    <LegacyTicketLink :key="id" kind="printer-job" :id="id" />
    <DataState :loading="assignment.loading.value" :error="assignment.error.value" :empty="!a" empty-text="This job is not assigned to your shop." @retry="assignment.reload">
      <template v-if="a">
        <PageHeader back="/printer/jobs" :kicker="a.quote_request_reference" :title="[productName(a.canonical?.spec_summary?.product_type) || 'Print job', a.canonical?.quantity && `${a.canonical.quantity} units`].filter(Boolean).join(' · ')" :subtitle="`${a.shop_name} · ${a.assignment_reference}`"><StatusBadge v-bind="printerStage(a)" /></PageHeader>
        <section class="app-surface role-info-card p-5">
          <StageList
            :stages="stages"
            :job="card.data.value || a"
            :row="a"
            :ticket="card.data.value?.ticket || a.ticket"
            :status="printerStage(a)"
            role="printer"
            :connection="connection"
            :refresh="reload"
          />
        </section>
        <div class="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div class="space-y-5">
            <section class="app-surface p-5" :class="actionPanel ? 'role-action-card' : 'role-info-card'">
              <h2 class="font-bold text-ink">Production</h2>
              <JobProblem v-if="!checking" class="mt-3" :job-id="id" role="printer" :problem="card.data.value?.problem" />
              <p v-if="disputed" class="mt-3 text-sm text-ink" role="status">A dispute is open on this job. Stop here until Printy has looked at it. Payouts are on hold.</p>
              <p v-else-if="checking" class="mt-3 text-sm text-ink" role="status">Finished. Your print manager checks the work now, and you get a message when it can be sent.</p>
              <p v-else-if="card.data.value?.qc?.required" class="mt-3 text-sm text-ink" role="status" data-testid="printer-qc-status">
                Quality check: {{ card.data.value.qc.label }}<span v-if="card.data.value.qc.state === 'passed'"> — approved by your print manager. Pack it, it is ready to go out.</span>
              </p>
              <div v-if="!disputed" class="mt-3 flex flex-wrap gap-2 empty:hidden">
                <template v-if="allowed.includes('accept')">
                  <button type="button" class="btn btn-primary" :disabled="busy" @click="act('accept', 'Job accepted.')">Accept job</button>
                  <button type="button" class="btn btn-danger" :disabled="busy" @click="act('reject', 'Job rejected.')">Reject</button>
                </template>
                <button v-else-if="advanceLabel" type="button" class="btn btn-primary" :disabled="busy" @click="act('advance', 'Progress recorded.')">{{ advanceLabel }}</button>
                <button v-if="a.can_undo" type="button" class="btn btn-quiet" :disabled="busy" @click="act('undo', 'Last step undone.')">Undo last step</button>
              </div>
              <ArtworkUpload v-if="canUploadProof" kind="proof" show-note class="mt-3" :job-id="id" :busy="busy" @uploaded="reload" />
              <HandoverCode v-if="sentCode" class="mt-3" :code="sentCode" :received="received" :delivered-at="deliveredAt" />
              <HandoverForm v-else-if="!disputed && allowed.includes('mark_delivered')" class="mt-3" :busy="busy || dispatchBusy" @dispatch="dispatch" />
              <p v-if="dispatchError" class="mt-3 text-sm text-danger" role="alert">{{ dispatchError }}</p>
              <template v-if="!disputed && !sentCode && !received">
                <input v-model="note" class="field mt-3" aria-label="Note or issue" placeholder="Note, reason for rejecting, or issue">
                <button type="button" class="btn btn-quiet mt-2" :disabled="busy || !note.trim()" @click="act('report-issue', 'Issue reported to the manager.')">Report an issue</button>
              </template>
            </section>
            <JobMessages :job-id="id" role="printer" />
          </div>
          <aside class="space-y-5">
            <section class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Specification</h2>
              <p v-if="!a.canonical?.quantity" class="mt-2 text-sm text-danger">The full specification is missing from this job. Confirm it with the print manager before printing.</p>
              <dl class="role-display mt-3 space-y-1 rounded-lg p-3 text-sm"><div v-for="[label, value] in spec" :key="String(label)" class="flex justify-between gap-3"><dt class="text-muted">{{ label }}</dt><dd class="text-ink">{{ value }}</dd></div></dl>
              <p class="mt-4 text-sm">Your payout <b class="text-ink">{{ money(a.payout_amount) }}</b></p>
              <p class="text-xs text-muted">{{ a.payout_status_label }}</p>
              <p v-if="a.due_at || a.timing?.due_date" class="mt-2 text-xs text-muted">Due {{ dateTime(a.due_at || a.timing?.due_date) }}</p>
            </section>
            <section class="app-surface role-info-card p-5">
              <h2 class="font-bold text-ink">Production files</h2>
              <ul class="role-display mt-2 space-y-2 rounded-lg p-3 text-sm"><li v-for="f in asList(files.data.value)" :key="f.id"><FilePreviewLink :file="f" /></li></ul>
              <p v-if="!asList(files.data.value).length" class="mt-2 text-sm text-muted">{{ a.printer_action?.stage_key === 'artwork_check' ? 'No file here: your print manager has the artwork and gives it to you. Confirm the step under Production once you have it.' : 'No files yet.' }}</p>
            </section>
          </aside>
        </div>
      </template>
    </DataState>
  </AppShell>
</template>
