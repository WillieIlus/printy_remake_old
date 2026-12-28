<script setup lang="ts">
import {
  ArrowRight, BarChart3, CheckCircle2, CircleAlert, ClipboardList, Clock3,
  MessageCircle, Package, RefreshCw, Search, Settings2, UserRound, Wifi,
} from 'lucide-vue-next'
import {
  activityItems, completedThisWeek, dateLabel, dueAt, finiteNumber, formatQuantity, isOverdue, jobCode, jobStatus,
  managerStages, nextAction, needsYou, ownerLabel, productionSteps, progressPercent,
  productFor, quantityFor, remainingLabel, serverNow,
  timeLabel, timelineItems, unreadNotificationCount,
} from '~/utils/managerDashboard'
import {
  adminJobCard, adminOverdueCount as summarizeAdminOverdueCount,
  adminUnmatchedCount as summarizeAdminUnmatchedCount,
  normalizeAdminTrial, overdueAdminRequests,
} from '~/utils/adminDashboard'
import { projectDashboardRow, projectDashboardRows, type WorkspaceRole } from '~/utils/workspaceDashboard'
import { appRoute, dateTime, money, words } from '~/utils/format'
import type { UiRole } from '~/composables/useAuth'

const props = defineProps<{ role: WorkspaceRole }>()
const auth = useAuth()
const { changed, connection } = useLive()
const { formatRelative } = useRelativeTime()
const counts = useResource(() => api('dashboard/counts/'))
const attention = useResource(() => props.role === 'admin' ? Promise.resolve(null) : api('me/attention/'))
const home = useResource(() => api(props.role === 'buyer' ? 'dashboard/client-home/' : props.role === 'admin' ? 'dashboard/admin/' : 'dashboard/production-home/'))
const jobsResource = useResource(() => api(props.role === 'buyer' ? 'dashboard/client/jobs/' : props.role === 'admin' ? 'admin/jobs/' : 'dashboard/production/jobs/', props.role === 'admin' ? { query: { page_size: 100 } } : {}))
// These resources are only needed by the operations workspace. Returning null
// for other roles keeps their existing request and privacy behavior unchanged.
const report = useResource(() => props.role === 'admin' ? api('admin/reporting/') : Promise.resolve(null))
const trialResource = useResource(() => {
  if (props.role !== 'admin') return Promise.resolve(null)
  return api('admin/manager-trial-metrics/').catch((error) => {
    // Older deployed backends keep this data inside admin/reporting/. A 404
    // must not hide that payload or put a toast over the whole dashboard.
    if (Number(error?.response?.status ?? error?.statusCode ?? error?.status) === 404) return null
    throw error
  })
})
const requestsResource = useResource(() => props.role === 'admin' ? api('admin/quote-requests/', { query: { page_size: 100 } }) : Promise.resolve(null))

// Keep the unprojected rows only as redaction input for the detail merge. The
// rendered rows and selected card always come from the role projection.
const rawJobs = computed<any[]>(() => asList(jobsResource.data.value))
const requests = computed<any[]>(() => asList(requestsResource.data.value))
function adminRow(row: any) {
  // Keep backend attention semantics: admin next steps are manager-owned, so
  // disputes must not be turned into a synthetic "needs you" action here.
  return {
    ...row,
    code: row?.code || row?.reference || row?.managed_reference,
    product_label: row?.product_label || row?.title || '',
    due_at: row?.due_at || row?.due_date || row?.requested_deadline || null,
  }
}
const jobs = computed<any[]>(() => {
  const rows = projectDashboardRows(props.role, rawJobs.value)
  return props.role === 'admin' ? rows.map(adminRow) : rows
})
const adminTrial = computed(() => normalizeAdminTrial(
  report.data.value?.manager_ownership?.trial,
  trialResource.data.value,
))
const adminOverdueCount = computed(() => summarizeAdminOverdueCount(
  report.data.value,
  adminTrial.value,
))
// A current trial response is authoritative even when a value is missing;
// never fill that gap from the older manager_ownership payload.
const adminOverdueRequests = computed(() => overdueAdminRequests(
  report.data.value?.manager_ownership,
  requests.value,
  adminTrial.value,
))
const adminUnmatchedCount = computed(() => summarizeAdminUnmatchedCount(
  report.data.value,
  adminTrial.value,
))
const search = ref('')
const selectedId = ref<number | null>(null)
const selectedCard = ref<any>(null)
const selectedDetail = ref<any>(null)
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
    selectedDetail.value = null
    selectedLoading.value = false
    selectedError.value = ''
    return
  }
  selectedLoading.value = true
  selectedError.value = ''
  try {
    const payload = props.role === 'admin'
      ? await api(`admin/jobs/${id}/`)
      : await api(`managed-jobs/${id}/card/`)
    if (request !== selectedRequest) return
    const cardRow = props.role === 'admin'
      ? adminJobCard(payload)
      : payload?.jobs?.[0] || {}
    if (props.role === 'admin') selectedDetail.value = payload
    // Project the combined source, not just the rendered card. This lets the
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
    await Promise.all([
      counts.reload(), attention.reload(), home.reload(), jobsResource.reload(),
      report.reload(), trialResource.reload(), requestsResource.reload(), loadSelected(),
    ])
  } finally { refreshing.value = false }
}
watchLiveChanges(changed, () => {
  // Quote revisions and new requests do not necessarily have a job id yet.
  void counts.reload()
  void attention.reload()
  void home.reload()
  void jobsResource.reload()
  void report.reload()
  void trialResource.reload()
  void requestsResource.reload()
  void loadSelected()
})

const query = computed(() => search.value.trim().toLowerCase())
const filteredJobs = computed(() => jobs.value.filter((row) => {
  if (!query.value) return true
  const fields = props.role === 'admin'
    ? [jobCode(row, null, null), row?.title, row?.product_label, row?.client_name, row?.manager_name, row?.shop_name, row?.reference]
    : [jobCode(row, null, null), row?.product_label, row?.reference, row?.job_reference]
  return fields.filter(Boolean).join(' ').toLowerCase().includes(query.value)
}))
const matchingRequests = computed(() => {
  if (props.role !== 'admin' || !query.value) return []
  return requests.value.filter((row) => [
    row?.reference, row?.customer_name, row?.assigned_manager_name, row?.product_name, row?.item_label, row?.status_label,
  ].filter(Boolean).join(' ').toLowerCase().includes(query.value)).slice(0, 4)
})
const visibleJobs = computed(() => filteredJobs.value.slice(0, 6))
const jobViews = computed(() => visibleJobs.value.map((row) => ({
  row,
  code: jobCode(row, null, null),
  product: props.role === 'admin' ? String(row?.title || row?.product_label || 'Production job') : productFor(row, null, null),
  quantity: formatQuantity(props.role === 'admin' ? finiteNumber(row?.quantity) ?? quantityFor(row, null, null) : quantityFor(row, null, null)),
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
  if (props.role === 'admin' || selectedNext.value.code === 'none') return false
  const actor = String(selectedNext.value.actor || '').toLowerCase()
  return props.role === 'buyer' ? ['buyer', 'client'].includes(actor) : ['printer', 'shop', 'production'].includes(actor)
})
const selectedActionTo = computed(() => {
  if (props.role === 'admin') return selectedId.value ? `/admin/jobs/${selectedId.value}` : '/admin/jobs'
  const target = appRoute(selectedNext.value.target)
  if (target.startsWith(`/${props.role}`)) return target
  return selectedId.value ? `/${props.role}/jobs/${selectedId.value}` : `/${props.role}/jobs`
})
const selectedCode = computed(() => jobCode(selectedRow.value, selectedDetail.value, selectedCard.value))
const selectedProduct = computed(() => props.role === 'admin'
  ? String(selectedRow.value?.title || selectedCard.value?.title || selectedDetail.value?.title || productFor(selectedRow.value, null, selectedCard.value))
  : productFor(selectedRow.value, null, selectedCard.value))
const selectedQuantity = computed(() => props.role === 'admin'
  ? finiteNumber(selectedRow.value?.quantity) ?? quantityFor(selectedRow.value, null, selectedCard.value)
  : quantityFor(selectedRow.value, null, selectedCard.value))
const selectedProductLine = computed(() => {
  const quantity = selectedQuantity.value
  return [selectedProduct.value, quantity === null ? '' : `${formatQuantity(quantity)} pcs`].filter(Boolean).join(' · ')
})
const selectedOwner = computed(() => props.role === 'admin'
  ? ownerLabel(selectedCard.value, selectedRow.value)
  : props.role === 'buyer' ? 'Your print manager' : 'Print manager')
const selectedDue = computed(() => dueAt(selectedCard.value, selectedRow.value))
const selectedTimeline = computed(() => {
  const fromCard = timelineItems(selectedCard.value)
  return fromCard.length ? fromCard : timelineItems(selectedRow.value)
})
const selectedProduction = computed(() => {
  const fromCard = productionSteps(selectedCard.value)
  return fromCard.length ? fromCard : productionSteps(selectedRow.value)
})
const selectedActivity = computed(() => props.role === 'buyer' ? [] : activityItems(selectedCard.value, props.role))
const selectedServerNow = computed(() => serverNow(selectedCard.value, selectedRow.value)
  || (props.role === 'admin' ? report.data.value?.generated_at : null)
  || jobs.value[0]?.updated_at || null)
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
const roleLabel = computed(() => props.role === 'buyer' ? 'Buyer' : props.role === 'printer' ? 'Printer' : 'Admin / superadmin')
const accountName = computed(() => auth.user.value?.name || auth.user.value?.email || roleLabel.value)
const PAGES: Record<string, string> = {
  users: '/admin/users', shops: '/admin/printers', quote_requests: '/admin/quotes/requests', quotes: '/admin/quotes',
  managed_jobs: '/admin/jobs', job_assignments: '/admin/jobs', job_files: '/admin/jobs', payments: '/admin/payments',
}
const platformStats = computed(() => Object.entries(home.data.value?.counts || {})
  .filter(([key]) => PAGES[key])
  .map(([label, value]) => ({ label: words(label), value: finiteNumber(value), to: PAGES[label] })))
const reportingStats = computed(() => {
  const value = report.data.value
  if (!value) return []
  return [
    { label: 'Managers awaiting review', value: finiteNumber(value.managers?.pending), to: '/admin/managers' },
    { label: 'Printers awaiting review', value: finiteNumber(value.printers?.pending), to: '/admin/printers' },
    { label: 'Disputed jobs', value: finiteNumber(value.jobs?.disputed), to: '/admin/exceptions' },
    { label: 'Client money held', value: money(value.custody?.held_amounts?.client_total), to: '/admin/payments' },
  ]
})
const formatRate = (value: any) => {
  if (value === null || value === undefined || value === '') return 'Not enough data'
  const rate = Number(value)
  return Number.isFinite(rate) ? `${Math.round(rate * 100)}%` : 'Not enough data'
}
const formatDuration = (seconds: any) => {
  if (seconds === null || seconds === undefined || seconds === '') return 'Not enough data'
  const value = Number(seconds)
  if (!Number.isFinite(value)) return 'Not enough data'
  if (value < 60) return `${value}s`
  if (value < 3600) return `${Math.round(value / 60)} min`
  return `${(value / 3600).toFixed(1)} h`
}
const adminAcceptanceLabel = computed(() => adminTrial.value?.acceptance_basis === 'responded'
  ? 'Manager response acceptance'
  : 'Manager acceptance rate')
const adminAcceptanceSample = computed(() => {
  const trial = adminTrial.value
  if (!trial) return ''
  return trial.acceptance_basis === 'responded'
    ? `${trial.responded_count ?? '—'} responded / ${trial.decided_count ?? '—'} decided`
    : `${trial.accepted_count ?? '—'} accepted / ${trial.resolved_count ?? '—'} resolved`
})
const completedCount = computed(() => {
  if (!jobsResource.data.value) return null
  return jobs.value.filter((row) => (
    String(row?.status || '').toLowerCase() === 'completed'
    || Boolean(row?.workflow?.completed || row?.workflow?.completed_at || row?.completed_at)
  )).length
})
const needsYouCount = computed(() => {
  const fromAttention = finiteNumber(attention.data.value?.jobs)
  const fromJobs = jobsResource.data.value ? jobs.value.filter((row) => needsYou(row)).length : null
  if (fromAttention === null) return fromJobs
  if (fromJobs !== null && fromJobs > fromAttention) return fromJobs
  return fromAttention
})
const buyerQuotesCount = computed(() => (
  requestsResource.data.value ? asList(requestsResource.data.value).length : null
))
const summaryCards = computed(() => {
  if (props.role === 'admin') return [
    { key: 'attention', label: 'Disputed Jobs', subtitle: 'Open disputes', value: finiteNumber(report.data.value?.jobs?.disputed), to: '/admin/exceptions', icon: CircleAlert, tone: 'red' },
    { key: 'active', label: 'Active Jobs', subtitle: 'Across the platform', value: finiteNumber(report.data.value?.jobs?.active), to: '/admin/jobs', icon: Settings2, tone: 'charcoal' },
    { key: 'completed', label: 'Completed', subtitle: 'All reported jobs', value: finiteNumber(report.data.value?.jobs?.completed), to: '/admin/jobs', icon: CheckCircle2, tone: 'green' },
    { key: 'manager-reviews', label: 'Managers to Review', subtitle: 'Awaiting review', value: finiteNumber(report.data.value?.managers?.pending), to: '/admin/managers', icon: ClipboardList, tone: 'orange' },
    { key: 'printer-reviews', label: 'Printers to Review', subtitle: 'Awaiting review', value: finiteNumber(report.data.value?.printers?.pending), to: '/admin/printers', icon: ClipboardList, tone: 'orange' },
    { key: 'messages', label: 'Unread Notifications', subtitle: 'Admin updates', value: unreadNotificationCount(counts.data.value), to: '/admin/notifications', icon: MessageCircle, tone: 'purple' },
  ]
  if (props.role === 'buyer') return [
    { key: 'needs', label: 'Needs You', subtitle: 'Orders needing action', value: needsYouCount.value, to: '/buyer/jobs', icon: ClipboardList, tone: 'orange' },
    { key: 'active', label: 'Open Jobs', subtitle: 'Your printing orders', value: finiteNumber(home.data.value?.stats?.open_jobs) ?? activeJobCount(jobsResource.data.value ? jobs.value : null), to: '/buyer/jobs', icon: Package, tone: 'charcoal' },
    { key: 'quotes', label: 'Quotes Sent', subtitle: 'Quote requests', value: buyerQuotesCount.value, to: '/buyer/quotes', icon: ClipboardList, tone: 'blue' },
    { key: 'completed', label: 'Completed', subtitle: 'Total completed', value: completedCount.value, to: '/buyer/jobs', icon: CheckCircle2, tone: 'green' },
    { key: 'overdue', label: 'Overdue', subtitle: 'Needs attention', value: jobsResource.data.value ? jobs.value.filter((row) => isOverdue(row)).length : null, to: '/buyer/jobs', icon: CircleAlert, tone: 'red' },
    { key: 'messages', label: 'Unread Notifications', subtitle: 'Unread', value: unreadNotificationCount(counts.data.value), to: '/buyer/notifications', icon: MessageCircle, tone: 'purple' },
  ]
  return [
    { key: 'needs', label: 'Needs You', subtitle: 'Assignments needing action', value: needsYouCount.value, to: '/printer/jobs', icon: ClipboardList, tone: 'orange' },
    { key: 'incoming', label: 'Incoming', subtitle: 'New assignments', value: finiteNumber(home.data.value?.stats?.incoming_assignments), to: '/printer/jobs', icon: Package, tone: 'charcoal' },
    { key: 'active', label: 'In Production', subtitle: 'Jobs active', value: finiteNumber(home.data.value?.stats?.in_production) ?? activeJobCount(jobsResource.data.value ? jobs.value : null), to: '/printer/jobs', icon: Settings2, tone: 'blue' },
    { key: 'completed', label: 'Completed', subtitle: 'Total completed', value: completedCount.value, to: '/printer/jobs', icon: CheckCircle2, tone: 'green' },
    { key: 'messages', label: 'Unread Notifications', subtitle: 'Unread', value: unreadNotificationCount(counts.data.value), to: '/printer/notifications', icon: MessageCircle, tone: 'purple' },
  ]
})
function selectJob(id: number) { selectedId.value = Number(id) }
function progressStyle(percent: number | null) { return { '--manager-bar': `${percent ?? 0}%` } }
function donutStyle(percent: number | null) { return { '--manager-progress': percent ?? 0 } }
</script>

<template>
  <div class="manager-reference workspace-reference">
    <AppShell>
      <h1 class="sr-only">{{ roleLabel }} dashboard</h1>
      <div class="manager-topbar">
        <label class="manager-search">
          <Search :size="18" aria-hidden="true" />
          <span class="sr-only">Search {{ role === 'admin' ? 'jobs and customers' : 'jobs' }}</span>
          <input v-model="search" type="search" :placeholder="role === 'admin' ? 'Search jobs, customers…' : 'Search jobs…'" autocomplete="off">
        </label>
        <span class="manager-connection-pill" :class="{ 'is-live': connection === 'live' }"><span class="manager-dot" />{{ connectionLabel }}</span>
        <span class="manager-updated">Last updated {{ lastUpdated }}</span>
        <button type="button" class="btn btn-secondary manager-refresh-top" :disabled="refreshing" aria-label="Refresh dashboard" @click="reloadAll"><RefreshCw :size="17" :class="{ 'manager-spin': refreshing }" /></button>
        <select v-if="auth.roles.value.length > 1" class="field manager-role-switch" aria-label="Switch workspace" :value="auth.role.value || role" @change="changeWorkspace">
          <option v-for="item in auth.roles.value" :key="item" :value="item">{{ workspaceLabels[item] }}</option>
        </select>
        <NuxtLink :to="`/${role}/settings`" class="manager-account" :aria-label="`${role} account settings`">
          <ChatAvatar :name="accountName" :src="auth.user.value?.avatar" :size="38" />
          <span><b>{{ accountName }}</b><small>{{ roleLabel }}</small></span>
        </NuxtLink>
      </div>

      <p v-if="counts.error.value || attention.error.value || jobsResource.error.value || report.error.value || trialResource.error.value || requestsResource.error.value" class="manager-error" role="alert">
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
          <header class="manager-panel-header"><h2><Package :size="19" /> {{ role === 'admin' ? 'Operational Jobs' : 'My Jobs' }}</h2><NuxtLink :to="`/${role}/jobs`">View all <ArrowRight :size="15" /></NuxtLink></header>
          <DataState :loading="jobsResource.loading.value && !jobs.length" :error="jobsResource.error.value" :empty="!jobs.length && !matchingRequests.length" :empty-text="role === 'buyer' ? 'No printing orders yet.' : role === 'admin' ? 'No managed jobs yet.' : 'No assigned production jobs yet.'" @retry="jobsResource.reload">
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
            <div v-if="matchingRequests.length" class="manager-quote-results">
              <p class="manager-mini-label">Quote requests</p>
              <NuxtLink v-for="request in matchingRequests" :key="request.id" :to="`/admin/quotes/requests/${request.id}`">
                <span>{{ request.customer_name || 'Client' }} · {{ request.product_name || request.item_label || request.reference || 'Quote request' }}</span><ArrowRight :size="14" />
              </NuxtLink>
            </div>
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
              <div v-if="role !== 'buyer'" class="manager-activity">
                <header><h3>Live Activity</h3><span class="manager-live-badge" :class="{ 'is-live': connection === 'live' }"><span class="manager-dot" />{{ connectionLabel }}</span></header>
                <ol v-if="selectedActivity.length">
                  <li v-for="item in selectedActivity" :key="item.id || `${item.at}-${item._dashboardIndex}`" class="manager-activity-row">
                    <span :class="['manager-activity-dot', { 'is-done': item.type === 'payment' || item.type === 'stage' }]" />
                    <div><time :datetime="item.at">{{ timeLabel(item.at) }}</time><div><b>{{ item.title }}</b><p v-if="item.body || item.actor?.name || item.stage">{{ item.body || item.actor?.name || item.stage }}</p></div></div>
                  </li>
                </ol>
                <p v-else class="manager-muted">No activity yet.</p>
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

      <template v-if="role === 'admin'">
        <section class="manager-panel admin-section">
          <header class="manager-panel-header"><h2><Package :size="19" /> Platform records</h2><NuxtLink to="/admin/jobs">Operations <ArrowRight :size="15" /></NuxtLink></header>
          <div class="p-5">
            <StatCards v-if="platformStats.length" :stats="platformStats" />
            <p v-else class="manager-muted">No platform counts are available yet.</p>
          </div>
        </section>

        <section v-if="report.data.value" class="manager-panel admin-section">
          <header class="manager-panel-header"><h2><BarChart3 :size="19" /> Operations reporting</h2><span class="manager-muted">{{ report.data.value.generated_at ? dateTime(report.data.value.generated_at) : '' }}</span></header>
          <div class="p-5"><StatCards :stats="reportingStats" /></div>
        </section>

        <section v-if="report.data.value?.manager_ownership || adminTrial" class="manager-panel admin-section">
          <header class="manager-panel-header"><h2><UserRound :size="19" /> Manager ownership</h2><NuxtLink to="/admin/quotes/requests">All quote requests <ArrowRight :size="15" /></NuxtLink></header>
          <div class="p-5">
            <p class="manager-muted">Requests waiting on a person, and requests still waiting for a match.</p>
            <div class="mt-4 grid gap-3 sm:grid-cols-3">
              <div class="rounded-lg bg-canvas p-3"><p class="mini-label">Overdue responses</p><p class="mt-1 text-2xl font-bold text-ink">{{ adminOverdueCount ?? '—' }}</p></div>
              <div class="rounded-lg bg-canvas p-3"><p class="mini-label">Unmatched requests</p><p class="mt-1 text-2xl font-bold text-ink">{{ adminUnmatchedCount ?? '—' }}</p></div>
              <div class="rounded-lg bg-canvas p-3"><p class="mini-label">Managers in trial</p><p class="mt-1 text-2xl font-bold text-ink">{{ adminTrial?.managers ? adminTrial.managers.length : '—' }}</p></div>
            </div>
            <div v-if="adminOverdueRequests.length" class="mt-5">
              <h3 class="font-bold text-ink">Needs action</h3>
              <ul class="mt-2 divide-y divide-line">
                <li v-for="request in adminOverdueRequests" :key="request.id" class="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div><NuxtLink :to="`/admin/quotes/requests/${request.id}`" class="font-semibold text-action underline">{{ request.reference || `QR-${request.id}` }}</NuxtLink><p class="mt-1 text-muted">{{ request.customer_name || 'Client' }} · {{ request.manager_name || request.assigned_manager_name || 'No manager assigned' }}</p></div>
                  <p v-if="request.response_by || request.manager_response_by || request.expected_manager_response_by" class="text-muted">Response was due {{ dateTime(request.response_by || request.manager_response_by || request.expected_manager_response_by) }}</p>
                </li>
              </ul>
            </div>
            <p v-else-if="adminOverdueCount" class="mt-4 text-sm text-muted">The total includes overdue requests. Open Quote requests to review them.</p>
            <p v-else-if="adminOverdueCount === null" class="mt-4 text-sm text-muted">Overdue response total is unavailable.</p>
            <p v-else class="mt-4 text-sm text-muted">No overdue manager responses.</p>
          </div>
        </section>

        <section v-if="adminTrial" class="manager-panel admin-section">
          <header class="manager-panel-header"><h2><Clock3 :size="19" /> Manager trial metrics</h2><span class="manager-muted">{{ adminTrial.response_window_minutes ? `Response window: ${adminTrial.response_window_minutes} min` : 'Server-reported sample' }}</span></header>
          <div class="p-5">
            <p class="manager-muted">Measured from quote-request assignments. Rates show their sample sizes; pending requests are not counted as acceptance.</p>
            <dl class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt class="mini-label">Median time to first response</dt><dd class="mt-1 font-bold text-ink">{{ formatDuration(adminTrial.median_time_to_first_response_seconds) }}</dd><dd class="text-xs text-muted">{{ adminTrial.median_time_to_first_response_seconds === null ? 'No server median supplied' : `${adminTrial.response_count ?? '—'} timed responses` }}</dd></div>
              <div><dt class="mini-label">{{ adminAcceptanceLabel }}</dt><dd class="mt-1 font-bold text-ink">{{ formatRate(adminTrial.acceptance_rate) }}</dd><dd class="text-xs text-muted">{{ adminAcceptanceSample }}</dd></div>
              <div><dt class="mini-label">Response rate</dt><dd class="mt-1 font-bold text-ink">{{ formatRate(adminTrial.response_rate) }}</dd><dd class="text-xs text-muted">{{ adminTrial.responded_count ?? '—' }} / {{ adminTrial.assignment_count ?? '—' }} assignments</dd></div>
              <div><dt class="mini-label">Buyer quote acceptance</dt><dd class="mt-1 font-bold text-ink">{{ adminTrial.buyer_quote_acceptance ? formatRate(adminTrial.buyer_quote_acceptance.rate) : 'Not supplied' }}</dd><dd v-if="adminTrial.buyer_quote_acceptance" class="text-xs text-muted">{{ adminTrial.buyer_quote_acceptance.accepted ?? '—' }} / {{ adminTrial.buyer_quote_acceptance.decided ?? '—' }} decided versions</dd></div>
              <div><dt class="mini-label">Unmatched requests</dt><dd class="mt-1 font-bold text-ink">{{ adminUnmatchedCount ?? '—' }}</dd><dd class="text-xs text-muted">No real manager assigned</dd></div>
              <div><dt class="mini-label">Overdue open</dt><dd class="mt-1 font-bold text-ink">{{ adminOverdueCount ?? '—' }}</dd><dd class="text-xs text-muted">Requests past their response window</dd></div>
            </dl>
            <div v-if="adminTrial.managers?.length" class="mt-5 overflow-x-auto">
              <table class="w-full min-w-[860px] text-left text-sm">
                <thead class="mini-label"><tr><th class="py-2">Manager</th><th>Assigned</th><th>Responded</th><th>Declined</th><th>Overdue</th><th>Pending</th><th>Median response</th><th>Acceptance</th></tr></thead>
                <tbody class="divide-y divide-line"><tr v-for="manager in adminTrial.managers" :key="manager.manager_id"><td class="py-2 font-semibold text-ink">{{ manager.manager_name || `Manager ${manager.manager_id}` }}</td><td>{{ manager.assigned_count ?? '—' }}</td><td>{{ manager.responded_count ?? '—' }}</td><td>{{ manager.declined_count ?? '—' }}</td><td>{{ manager.overdue_count ?? '—' }}</td><td>{{ manager.pending_count ?? '—' }}</td><td>{{ formatDuration(manager.median_time_to_first_response_seconds) }}</td><td>{{ formatRate(manager.acceptance_rate) }}</td></tr></tbody>
              </table>
            </div>
            <p v-else class="mt-4 text-sm text-muted">No manager response records yet.</p>
          </div>
        </section>
      </template>
    </AppShell>
  </div>
</template>

<style src="~/assets/css/manager-dashboard.css"></style>
