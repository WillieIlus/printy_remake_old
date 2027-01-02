<script setup lang="ts">
import { jobCardAction, managerArtworkReviewRequired, managerArtworkUploadRequired, roleOwnsJobCardAction } from '../../../utils/jobCards'
import { managerActionRequest } from '../../../utils/jobActions'

const id = Number(useRoute().params.id)
const card = useResource(async () => (await api(`managed-jobs/${id}/card/`)).jobs?.[0])
const list = useResource(async () => asList(await api('dashboard/partner/jobs/')).find(j => j.id === id))
const files = useResource(() => api(`managed-jobs/${id}/files/`))
const shops = useResource(async () => asList(await api('dashboard/partner/production-shops/')))
const job = computed<any>(() => card.data.value)
const row = computed<any>(() => list.data.value)
const next = computed<any>(() => job.value?.next_action)
const { connection } = useLive()
// Newest first, without the bookkeeping behind an undone or repeated step.
const history = computed<any[]>(() => (job.value?.thread || []).filter((e: any) => !['Stage correction recorded', 'Action recorded'].includes(e.title)).reverse())
const { busy, run } = useAction()
const toast = useToast()
const dispatchBusy = ref(false)
const dispatchError = ref('')
const dispatchResult = ref<any>(null)
const shopId = ref<number | null>(null)
const note = ref('')
const reload = () => Promise.all([card.reload(), list.reload(), files.reload()])
// Approving or sending back the finished work is one decision, so it has its own form.
// The server card carries the quality gate (qc.state/waiting_on/blockers); the
// next_action fallback keeps older printy_api builds working.
const checking = computed(() => {
  const qc = job.value?.qc
  if (qc) return qc.state === 'waiting_for_manager' && job.value?.problem?.kind !== 'production'
  return next.value?.code === 'pass_qc' && next.value.actor === 'manager' && job.value?.problem?.kind !== 'production'
})
const qcDetail = computed(() => {
  const qc = job.value?.qc
  if (!qc) return ''
  if (qc.state === 'passed') return qc.passed_at ? `Approved ${dateTime(qc.passed_at)}. The job can now be sent to the client.` : 'Approved. The job can now be sent to the client.'
  if (qc.state === 'waiting_for_manager') return 'The printer has finished. Check the quantity and the print against the artwork and the order. Nothing can be sent before you approve it.'
  if (qc.state === 'waiting_for_printer') return 'The printer is still working. You will be asked to check the quality when the work is finished.'
  if (qc.state === 'not_started') return 'The quality check starts after payment and printing.'
  if (qc.state === 'not_required') return 'This job has no print manager, so the printer checks its own quality.'
  return ''
})
const needsShop = computed(() => ['dispatch_job', 'reassign_job'].includes(next.value?.code))
// Preselect the shop the job was priced on, when the server names one.
watch([shops.data, row], ([list, job]) => { if (list && job) shopId.value ??= job.assigned_shop_id ?? list[0]?.id ?? null })

async function act() {
  const request = managerActionRequest(id, next.value, note.value, shopId.value)
  if (await run(() => api(request.path, { method: 'POST', body: request.body }), 'Done.')) { note.value = ''; reload() }
}
async function artwork(action: 'manager_approve' | 'manager_request_changes') {
  if (await run(() => api(`managed-jobs/${id}/artwork/workflow/`, { method: 'POST', body: { action, note: note.value } }), 'Artwork decision saved.')) reload()
}
// Sending the parcel off needs a code, so it has its own form instead of the plain next-step button.
const sentCode = computed(() => dispatchResult.value?.handover_code || job.value?.delivery?.handover_code || '')
const deliveredAt = computed(() => dispatchResult.value?.delivered_at || job.value?.delivery?.delivered_at || row.value?.delivered_at || '')
const hasDelivery = computed(() => !!sentCode.value || !!deliveredAt.value || ['delivered', 'completed', 'closed'].includes(String(row.value?.status || job.value?.status || '')))
const badge = computed(() => jobStage({ ticket: job.value?.ticket, handover_code: sentCode.value, current_stage_key: row.value?.status || job.value?.stage?.key }))
const canDispatch = computed(() => !hasDelivery.value && !needsShop.value
  && (row.value?.status === 'ready' || ['coordinate_delivery', 'mark_dispatched'].includes(next.value?.code)))
const GENERIC_ACTION_CODES = new Set(['dispatch_job', 'reassign_job', 'accept_job', 'start_printing', 'advance_production'])
const canUploadArtwork = computed(() => managerArtworkUploadRequired(job.value, row.value))
const canReviewArtwork = computed(() => managerArtworkReviewRequired(job.value, row.value))
const genericAction = computed(() => Boolean(next.value && GENERIC_ACTION_CODES.has(next.value.code)
  && roleOwnsJobCardAction('manager', jobCardAction(job.value, row.value))
  && !canDispatch.value))
const actionPanel = computed(() => checking.value || canDispatch.value || canUploadArtwork.value || canReviewArtwork.value || genericAction.value)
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
useJobNews(id, reload)
</script>
<template>
  <AppShell>
    <LegacyTicketLink :key="id" kind="manager-job" :id="id" />
    <DataState :loading="card.loading.value" :error="card.error.value" @retry="reload">
      <template v-if="job">
        <PageHeader back="/manager/jobs" :kicker="job.code" :title="row ? `${words(row.product_label)} for ${row.client_name}` : 'Managed job'" :subtitle="job.owner?.label"><StatusBadge v-bind="badge" /></PageHeader>
        <NeumorphicSurface as="section" variant="raised" class="role-info-card p-5">
          <StageList
            :stages="job.ticket?.stages || job.workflow?.stages || []"
            :job="job"
            :row="row"
            :ticket="job.ticket || job.workflow"
            :status="badge"
            role="manager"
            :connection="connection"
            :refresh="reload"
          />
        </NeumorphicSurface>
        <NeumorphicSurface v-if="job.qc" as="section" variant="raised" class="role-info-card mt-5 p-5" data-testid="qc-status">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-bold text-ink">Quality check</h2>
            <span class="mini-label rounded-full border border-line px-2 py-1" :class="{ 'text-danger': job.qc.blockers?.length }">{{ job.qc.label }}</span>
          </div>
          <p v-if="qcDetail" class="mt-2 text-sm text-muted">{{ qcDetail }}</p>
          <ul v-if="job.qc.blockers?.length" class="mt-2 space-y-1 text-sm text-danger" role="alert">
            <li v-for="blocker in job.qc.blockers" :key="blocker.code">{{ blocker.label }}</li>
          </ul>
          <p v-if="job.speed?.label" class="mt-2 text-xs text-muted">Client speed: {{ job.speed.label }}<span v-if="job.speed.turnaround_hours"> · about {{ job.speed.turnaround_hours }} working hours</span></p>
        </NeumorphicSurface>
        <div class="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div class="space-y-5">
            <NeumorphicSurface as="section" :variant="actionPanel ? 'dark' : 'raised'" class="p-5" :class="actionPanel ? 'role-action-card' : 'role-info-card'">
              <h2 class="font-bold text-ink">Next step</h2>
              <p v-if="!job.problem && !checking" class="mt-1 text-sm text-muted">{{ next?.label }}</p>
              <form v-if="genericAction" class="mt-3 space-y-3" @submit.prevent="act">
                <div v-if="needsShop">
                  <label class="label" for="shop">Production shop</label>
                  <select id="shop" v-model="shopId" class="field" required><option v-for="s in shops.data.value || []" :key="s.id" :value="s.id">{{ s.name }} · {{ s.city }}</option></select>
                </div>
                <input v-model="note" class="field" aria-label="Note" placeholder="Note (optional)">
                <NeumorphicButton type="submit" variant="primary" :disabled="busy">{{ next.label }}</NeumorphicButton>
              </form>
              <ArtworkUpload v-if="canUploadArtwork" class="mt-3" :job-id="id" :busy="busy" @uploaded="reload" />
              <div v-if="canReviewArtwork" class="mt-3 flex flex-wrap gap-2">
                <NeumorphicButton type="button" variant="secondary" :disabled="busy" @click="artwork('manager_approve')">Approve artwork</NeumorphicButton>
                <NeumorphicButton type="button" variant="quiet" :disabled="busy" @click="artwork('manager_request_changes')">Request artwork changes</NeumorphicButton>
              </div>
              <HandoverCode v-if="hasDelivery" class="mt-3" :code="sentCode" :received="['completed', 'closed'].includes(row?.status)" :delivered-at="deliveredAt" />
              <HandoverForm v-else-if="canDispatch" class="mt-3" :busy="busy || dispatchBusy" @dispatch="dispatch" />
              <p v-if="dispatchError" class="mt-3 text-sm text-danger" role="alert">{{ dispatchError }}</p>
              <QualityCheck v-if="checking" class="mt-3" :job-id="id" :sent-back="job.problem?.note" @done="reload" />
              <JobProblem v-else class="mt-4" :job-id="id" role="manager" :problem="job.problem" :status="row?.status" @done="reload" />
            </NeumorphicSurface>
            <JobMessages :job-id="id" role="manager" :names="{ client: row?.client_name, printer: row?.assigned_shop_name }" :summary="job?.short_title || job?.title || row?.title" />
          </div>
          <aside class="space-y-5">
            <DisputeForm :job-id="id" :disputed="row?.status === 'disputed'" @opened="reload" />
            <NeumorphicSurface as="section" variant="raised" class="role-info-card p-5">
              <h2 class="font-bold text-ink">Files</h2>
              <NeumorphicInset as="ul" class="role-display mt-2 space-y-2 rounded-lg p-3 text-sm"><li v-for="f in asList(files.data.value)" :key="f.id"><FilePreviewLink :file="f" /></li></NeumorphicInset>
              <p v-if="!asList(files.data.value).length" class="mt-2 text-sm text-muted">No files yet.</p>
            </NeumorphicSurface>
            <NeumorphicSurface as="section" variant="raised" class="role-info-card p-5">
              <h2 class="font-bold text-ink">History</h2>
              <NeumorphicInset as="ol" class="role-display mt-3 space-y-2 rounded-lg p-3 text-sm"><li v-for="e in history" :key="e.id"><b class="text-ink">{{ e.title }}</b><span class="block text-xs text-muted">{{ e.actor?.name }} · {{ dateTime(e.at) }}</span></li></NeumorphicInset>
            </NeumorphicSurface>
          </aside>
        </div>
      </template>
    </DataState>
  </AppShell>
</template>
