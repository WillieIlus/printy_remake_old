<script setup lang="ts">
import {
  ArrowRight, BarChart3, CheckCircle2, CircleAlert, ClipboardList, Clock3,
  MessageCircle, Package, RefreshCw, Search, Settings2, UserRound, Wifi,
} from 'lucide-vue-next'
import {
  completedThisWeek, dateLabel, dueAt, finiteNumber, formatQuantity, isOverdue, jobCode, jobStatus,
  managerStages, nextAction, needsYou, productionSteps, progressPercent,
  productFor, quantityFor, remainingLabel, serverNow,
  timeLabel, timelineItems,
} from '~/utils/managerDashboard'
import { projectDashboardRow, projectDashboardRows, type WorkspaceRole } from '~/utils/workspaceDashboard'
import { appRoute } from '~/utils/format'
import type { UiRole } from '~/composables/useAuth'

const props = defineProps<{ role: WorkspaceRole }>()
const auth = useAuth()
const { changed, connection } = useLive()
const { formatRelative } = useRelativeTime()
const counts = useResource(() => api('dashboard/counts/'))
const attention = useResource(() => api('me/attention/'))
const home = useResource(() => api(props.role === 'buyer' ? 'dashboard/client-home/' : 'dashboard/production-home/'))
const jobsResource = useResource(() => api(props.role === 'buyer' ? 'dashboard/client/jobs/' : 'dashboard/production/jobs/'))

// Keep the unprojected rows only as redaction input for the detail merge. The
// rendered rows and selected card always come from the role projection.
const rawJobs = computed<any[]>(() => asList(jobsResource.data.value))
const jobs = computed<any[]>(() => projectDashboardRows(props.role, rawJobs.value))
const search = ref('')
const selectedId = ref<number | null>(null)
const selectedCard = ref<any>(null)
const selectedLoading = ref(false)
const selectedError = ref('')
const refreshing = ref(false)
let selectedRequest = 0

const selectedRow = computed<any>(() => jobs.value.find((row) => Number(row.id) === Number(selectedId.value)) || null)
const selectedRawRow = computed<any>(() => rawJobs.value.find((row) => Number(row.id) === Number(selectedId.value)) || null)

function chooseJob(rows: any[]) {
  if (!rows.length) { selectedId.value = null; return }
  if (rows.some((row) => Number(row.id) === Number(selectedId.value))) return
  const preferred = rows.find((row) => needsYou(row)) || rows[0]
  selectedId.value = Number(preferred.id)
}
watch(jobs, chooseJob)
watch(selectedId, () => { void loadSelected() })

async function loadSelected() {
  const id = selectedId.value
  const request = ++selectedRequest
  if (!id) {
    selectedCard.value = null
    selectedLoading.value = false
    selectedError.value = ''
    return
  }
  selectedLoading.value = true
  selectedError.value = ''
  try {
    const payload = await api(`managed-jobs/${id}/card/`)
    if (request !== selectedRequest) return
    const cardRow = payload?.jobs?.[0] || {}
    // Project the combined source, not just the rendered card.  This lets the
    // redaction pass see private values nested in any API projection.
    selectedCard.value = projectDashboardRow(props.role, { ...selectedRawRow.value, ...cardRow })
  } catch (error) {
    if (request === selectedRequest) selectedError.value = errorMessage(error)
  } finally {
    if (request === selectedRequest) selectedLoading.value = false
  }
}
onMounted(loadSelected)

async function reloadAll() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    await Promise.all([counts.reload(), attention.reload(), home.reload(), jobsResource.reload(), loadSelected()])
  } finally { refreshing.value = false }
}
watchLiveChanges(changed, () => {
  // Quote revisions and new requests do not necessarily have a job id yet.
  void counts.reload()
  void attention.reload()
  void home.reload()
  void jobsResource.reload()
  void loadSelected()
})

const query = computed(() => search.value.trim().toLowerCase())
const filteredJobs = computed(() => jobs.value.filter((row) => {
  if (!query.value) return true
  return [jobCode(row, null, null), row?.product_label, row?.reference, row?.job_reference]
    .filter(Boolean).join(' ').toLowerCase().includes(query.value)
}))
const visibleJobs = computed(() => filteredJobs.value.slice(0, 6))
const jobViews = computed(() => visibleJobs.value.map((row) => ({
  row,
  code: jobCode(row, null, null),
  product: productFor(row, null, null),
  quantity: formatQuantity(quantityFor(row, null, null)),
  progress: progressPercent(row),
  status: jobStatus(row),
  remaining: remainingLabel(row),
  needs: needsYou(row),
  overdue: isOverdue(row),
  at: row.updated_at || row.created_at,
})))

const selectedStages = computed(() => {
  const stages = managerStages(selectedCard.value)
  return stages.length ? stages : managerStages(selectedRow.value)
})
const selectedProgress = computed(() => progressPercent(selectedCard.value, selectedRow.value))
const selectedNext = computed(() => nextAction(selectedCard.value, selectedRow.value))
const selectedCanAct = computed(() => {
  if (selectedNext.value.code === 'none') return false
  const actor = String(selectedNext.value.actor || '').toLowerCase()
  return props.role === 'buyer' ? ['buyer', 'client'].includes(actor) : ['printer', 'shop', 'production'].includes(actor)
})
const selectedActionTo = computed(() => {
  const target = appRoute(selectedNext.value.target)
  if (target.startsWith(`/${props.role}`)) return target
  return selectedId.value ? `/${props.role}/jobs/${selectedId.value}` : `/${props.role}/jobs`
})
const selectedCode = computed(() => jobCode(selectedRow.value, null, selectedCard.value))
const selectedProduct = computed(() => productFor(selectedRow.value, null, selectedCard.value))
const selectedQuantity = computed(() => quantityFor(selectedRow.value, null, selectedCard.value))
const selectedProductLine = computed(() => {
  const quantity = selectedQuantity.value
  return [selectedProduct.value, quantity === null ? '' : `${formatQuantity(quantity)} pcs`].filter(Boolean).join(' · ')
})
const selectedOwner = computed(() => props.role === 'buyer' ? 'Your print manager' : 'Print manager')
const selectedDue = computed(() => dueAt(selectedCard.value, selectedRow.value))
const selectedTimeline = computed(() => {
  const fromCard = timelineItems(selectedCard.value)
  return fromCard.length ? fromCard : timelineItems(selectedRow.value)
})
const selectedProduction = computed(() => {
  const fromCard = productionSteps(selectedCard.value)
  return fromCard.length ? fromCard : productionSteps(selectedRow.value)
})
const selectedServerNow = computed(() => serverNow(selectedCard.value, selectedRow.value) || jobs.value[0]?.updated_at || null)
const lastUpdated = computed(() => formatRelative(selectedServerNow.value) || '—')
const dashboardNow = computed(() => {
  const value = serverNow(selectedCard.value, selectedRow.value, ...jobs.value.slice(0, 1))
  return value ? new Date(value) : new Date()
})
const connectionLabel = computed(() => connection.value === 'live' ? 'Live'
  : connection.value === 'reconnecting' ? 'Reconnecting'
    : connection.value === 'offline' ? 'Offline' : 'Connecting')
const connectionDescription = computed(() => connection.value === 'live'
  ? 'Receiving updates in real-time'
  : connection.value === 'reconnecting' ? 'Reconnecting to Printy; polling is active…'
    : connection.value === 'offline' ? 'Live updates are offline. Use Refresh to retry.' : 'Connecting to Printy…')
const fallbackPolling = computed(() => connection.value === 'reconnecting' ? 'Active' : 'Standby')
const workspaceLabels: Record<UiRole, string> = { buyer: 'Buyer view', manager: 'Manager view', printer: 'Printer view', admin: 'Admin view' }
function changeWorkspace(event: Event) {
  const next = (event.target as HTMLSelectElement).value as UiRole
  auth.switchRole(next)
  navigateTo(`/${next}`)
}
const accountName = computed(() => auth.user.value?.name || auth.user.value?.email || (props.role === 'buyer' ? 'Buyer' : 'Printer'))
const summaryCards = computed(() => props.role === 'buyer' ? [
  { key: 'needs', label: 'Needs You', subtitle: 'Orders needing action', value: finiteNumber(attention.data.value?.jobs), to: '/buyer/jobs', icon: ClipboardList, tone: 'orange' },
  { key: 'active', label: 'Open Jobs', subtitle: 'Your printing orders', value: finiteNumber(home.data.value?.stats?.open_jobs), to: '/buyer/jobs', icon: Package, tone: 'charcoal' },
  { key: 'completed', label: 'Completed', subtitle: 'This week', value: completedThisWeek(jobsResource.data.value ? jobs.value : null, dashboardNow.value), to: '/buyer/jobs', icon: CheckCircle2, tone: 'green' },
  { key: 'overdue', label: 'Overdue', subtitle: 'Needs attention', value: jobsResource.data.value ? jobs.value.filter((row) => isOverdue(row)).length : null, to: '/buyer/jobs', icon: CircleAlert, tone: 'red' },
  { key: 'messages', label: 'New Messages', subtitle: 'Unread', value: finiteNumber(counts.data.value?.counts?.unread_messages), to: '/buyer/messages', icon: MessageCircle, tone: 'purple' },
] : [
  { key: 'needs', label: 'Needs You', subtitle: 'Assignments needing action', value: finiteNumber(attention.data.value?.jobs), to: '/printer/jobs', icon: ClipboardList, tone: 'orange' },
  { key: 'incoming', label: 'Incoming', subtitle: 'New assignments', value: finiteNumber(home.data.value?.stats?.incoming_assignments), to: '/printer/jobs', icon: Package, tone: 'charcoal' },
  { key: 'active', label: 'In Production', subtitle: 'Jobs active', value: finiteNumber(home.data.value?.stats?.in_production), to: '/printer/jobs', icon: Settings2, tone: 'blue' },
  { key: 'completed', label: 'Completed', subtitle: 'This week', value: completedThisWeek(jobsResource.data.value ? jobs.value : null, dashboardNow.value), to: '/printer/jobs', icon: CheckCircle2, tone: 'green' },
  { key: 'messages', label: 'New Messages', subtitle: 'Unread', value: finiteNumber(counts.data.value?.counts?.unread_messages), to: '/printer/messages', icon: MessageCircle, tone: 'purple' },
])
function selectJob(id: number) { selectedId.value = Number(id) }
function progressStyle(percent: number | null) { return { '--manager-bar': `${percent ?? 0}%` } }
function donutStyle(percent: number | null) { return { '--manager-progress': percent ?? 0 } }
</script>

<template>
  <div class="manager-reference workspace-reference">
    <AppShell>
      <h1 class="sr-only">{{ role === 'buyer' ? 'Buyer' : 'Printer' }} dashboard</h1>
      <div class="manager-topbar">
        <label class="manager-search">
          <Search :size="18" aria-hidden="true" />
          <span class="sr-only">Search jobs</span>
          <input v-model="search" type="search" placeholder="Search jobs…" autocomplete="off">
        </label>
        <span class="manager-connection-pill" :class="{ 'is-live': connection === 'live' }"><span class="manager-dot" />{{ connectionLabel }}</span>
        <span class="manager-updated">Last updated {{ lastUpdated }}</span>
        <button type="button" class="btn btn-secondary manager-refresh-top" :disabled="refreshing" aria-label="Refresh dashboard" @click="reloadAll"><RefreshCw :size="17" :class="{ 'manager-spin': refreshing }" /></button>
        <select v-if="auth.roles.value.length > 1" class="field manager-role-switch" aria-label="Switch workspace" :value="auth.role.value || role" @change="changeWorkspace">
          <option v-for="item in auth.roles.value" :key="item" :value="item">{{ workspaceLabels[item] }}</option>
        </select>
        <NuxtLink :to="`/${role}/settings`" class="manager-account" :aria-label="`${role} account settings`">
          <ChatAvatar :name="accountName" :src="auth.user.value?.avatar" :size="38" />
          <span><b>{{ accountName }}</b><small>{{ role === 'buyer' ? 'Buyer' : 'Printer' }}</small></span>
        </NuxtLink>
      </div>

      <p v-if="counts.error.value || attention.error.value || jobsResource.error.value" class="manager-error" role="alert">
        Some dashboard totals could not be loaded. <button type="button" @click="reloadAll">Try again</button>
      </p>

      <section class="manager-summary" :aria-label="`${role} summary`">
        <NuxtLink v-for="card in summaryCards" :key="card.key" :to="card.to" :class="['manager-summary-card', `tone-${card.tone}`]">
          <span class="manager-summary-icon"><component :is="card.icon" :size="26" :stroke-width="1.8" /></span>
          <span class="manager-summary-copy">
            <span :key="card.value ?? 'empty'" class="manager-counter manager-summary-value">{{ card.value ?? '—' }}</span>
            <span class="manager-summary-label">{{ card.label }}</span>
            <span class="manager-summary-subtitle">{{ card.subtitle }}</span>
          </span>
          <ArrowRight class="manager-summary-arrow" :size="18" aria-hidden="true" />
        </NuxtLink>
      </section>

      <div class="manager-main-grid">
        <section class="manager-panel manager-jobs-panel">
          <header class="manager-panel-header"><h2><Package :size="19" /> My Jobs</h2><NuxtLink :to="`/${role}/jobs`">View all <ArrowRight :size="15" /></NuxtLink></header>
          <DataState :loading="jobsResource.loading.value && !jobs.length" :error="jobsResource.error.value" :empty="!jobs.length" :empty-text="role === 'buyer' ? 'No printing orders yet.' : 'No assigned production jobs yet.'" @retry="jobsResource.reload">
            <ul v-if="jobViews.length" class="manager-job-list">
              <li v-for="view in jobViews" :key="view.row.id">
                <button type="button" :class="['manager-job-row', 'relative overflow-hidden', { 'is-selected': Number(view.row.id) === Number(selectedId), 'is-needs': view.needs }]" :aria-pressed="Number(view.row.id) === Number(selectedId)" @click="selectJob(view.row.id)">
                  <span class="manager-job-icon"><Package :size="25" :stroke-width="1.6" /></span>
                  <span class="manager-job-copy">
                    <span class="manager-job-title"><b>{{ view.code }}</b><span :class="['manager-status', `tone-${view.status.tone}`]">{{ view.status.label }}</span></span>
                    <span class="manager-job-product">{{ view.product }}<template v-if="view.quantity !== '—'"> · {{ view.quantity }} pcs</template></span>
                    <span class="manager-track" role="img" :aria-label="view.progress === null ? 'Progress unavailable' : `Job progress ${view.progress}%`"><span v-if="view.progress !== null" :key="`${view.row.id}-${view.progress}`" class="manager-fill" :style="progressStyle(view.progress)" /></span>
                  </span>
                  <span class="manager-job-side"><span v-if="view.overdue" class="manager-overdue-label">Overdue</span><time v-if="view.at" :datetime="view.at" :title="timeLabel(view.at)" class="text-[10px] text-muted">{{ formatRelative(view.at) }}</time><span class="manager-job-time"><Clock3 :size="14" />{{ view.remaining }}</span></span>
                </button>
              </li>
            </ul>
            <p v-else-if="query" class="manager-empty">No jobs match “{{ search }}”.</p>
          </DataState>
        </section>

        <section class="manager-panel manager-selected-panel">
          <div v-if="selectedLoading" class="manager-state" role="status">Loading job…</div>
          <div v-else-if="selectedError" class="manager-state manager-state-error" role="alert"><p>{{ selectedError }}</p><button type="button" class="btn btn-secondary" @click="loadSelected">Try again</button></div>
          <div v-else-if="!selectedCard" class="manager-state">Select a job to see its progress and next action.</div>
          <div v-else class="manager-selected-content">
            <div class="manager-selected-body">
              <StageList
                class="manager-stage-list"
                :stages="selectedStages"
                :job="selectedCard"
                :row="selectedRow"
                :ticket="selectedCard?.ticket || selectedCard?.workflow"
                :status="jobStatus(selectedCard || selectedRow)"
                :title="selectedCode"
                :subtitle="selectedProductLine"
                :role="role"
                :connection="connection"
                :refresh="reloadAll"
                :show-action="false"
              />
              <div class="manager-selected-grid manager-selected-grid-single">
                <div class="manager-next-action">
                  <h3>Next Action</h3><p class="manager-owner"><UserRound :size="16" />{{ selectedOwner }}</p><p class="manager-next-label">{{ selectedNext.label }}</p>
                  <NuxtLink :to="selectedActionTo" :class="['btn', selectedCanAct ? 'btn-primary' : 'btn-secondary', 'manager-action-button']">{{ selectedCanAct ? selectedNext.label : 'View job' }} <ArrowRight :size="16" /></NuxtLink>
                  <p v-if="selectedDue" class="manager-due">Due {{ dateLabel(selectedDue) }}</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="manager-bottom-grid">
        <section class="manager-panel manager-production-panel">
          <header class="manager-panel-header"><h2><BarChart3 :size="19" /> Production Progress</h2><span class="manager-live-badge" :class="{ 'is-live': connection === 'live' }"><span class="manager-dot" />{{ connectionLabel }}</span></header>
          <div class="manager-production-content">
            <div class="manager-donut" :style="donutStyle(selectedProgress)" role="img" :aria-label="selectedProgress === null ? 'Job progress unavailable' : `Job progress ${selectedProgress}%`"><div><b>{{ selectedProgress === null ? '—' : `${selectedProgress}%` }}</b><span>Job progress</span></div></div>
            <ol class="manager-production-steps">
              <li v-for="step in selectedProduction" :key="step.key"><span :class="['manager-step-icon', `state-${step.state}`]"><CheckCircle2 v-if="step.state === 'done'" :size="17" /><Clock3 v-else-if="step.state === 'current'" :size="17" /><CircleAlert v-else-if="step.state === 'overdue'" :size="17" /><span v-else /></span><div><b>{{ step.label }}</b><span>{{ step.stateLabel }}</span></div></li>
              <li v-if="!selectedProduction.length" class="manager-muted">No production steps available.</li>
            </ol>
          </div>
        </section>
        <section class="manager-panel manager-timeline-panel">
          <header class="manager-panel-header"><h2><Clock3 :size="19" /> Job Timeline</h2><NuxtLink :to="selectedActionTo">View all <ArrowRight :size="15" /></NuxtLink></header>
          <ol v-if="selectedTimeline.length" class="manager-timeline-list"><li v-for="item in selectedTimeline" :key="item.key" class="manager-timeline-row"><span :class="['manager-timeline-dot', `state-${item.state}`]" /><div><b>{{ item.label }}</b><span>{{ item.stateLabel }}</span></div><time :datetime="item.at || undefined">{{ item.at ? timeLabel(item.at) : '—' }}</time></li></ol>
          <p v-else class="manager-muted manager-padded">No timeline available.</p>
        </section>
        <section class="manager-panel manager-connection-panel">
          <header class="manager-panel-header"><h2><Wifi :size="19" /> Connection Status</h2><span class="manager-live-badge" :class="{ 'is-live': connection === 'live' }"><span class="manager-dot" />{{ connectionLabel }}</span></header>
          <p class="manager-connection-description">{{ connectionDescription }}</p>
          <div class="manager-connection-status"><span :class="['manager-dot', { 'is-live': connection === 'live' }]" /><b>{{ connectionLabel }}</b></div>
          <dl class="manager-connection-details"><div><dt>Fallback polling</dt><dd>{{ fallbackPolling }}</dd></div></dl>
          <button type="button" class="btn btn-secondary manager-refresh" :disabled="refreshing" @click="reloadAll"><RefreshCw :size="16" :class="{ 'manager-spin': refreshing }" />{{ refreshing ? 'Refreshing…' : 'Refresh' }}</button>
        </section>
      </div>
    </AppShell>
  </div>
</template>

<style src="~/assets/css/manager-dashboard.css"></style>
