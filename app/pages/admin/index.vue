<script setup lang="ts">
const home = useResource(() => api('dashboard/admin/'))
const report = useResource(() => api('admin/reporting/'))
const ownership = computed(() => report.data.value?.manager_ownership)
const trial = computed(() => ownership.value?.trial)
const overdueRequests = computed<any[]>(() => ownership.value?.overdue_requests || [])
const formatRate = (value: any) => value == null ? 'Not enough data' : `${Math.round(Number(value) * 100)}%`
const formatDuration = (seconds: any) => {
  if (seconds == null) return 'Not enough data'
  const value = Number(seconds)
  if (value < 60) return `${value}s`
  if (value < 3600) return `${Math.round(value / 60)} min`
  return `${(value / 3600).toFixed(1)} h`
}
// Only counters with a list behind them are shown. The API also counts unsent calculator drafts and
// everyone's notifications, but has no admin list for either.
const PAGES: Record<string, string> = {
  users: '/admin/users', shops: '/admin/printers', quote_requests: '/admin/quotes/requests', quotes: '/admin/quotes',
  managed_jobs: '/admin/jobs', job_assignments: '/admin/jobs', job_files: '/admin/jobs', payments: '/admin/payments',
}
</script>
<template>
  <AppShell>
    <PageHeader kicker="Operations" title="Operations desk" />
    <DataState :loading="home.loading.value" :error="home.error.value" @retry="home.reload">
      <StatCards v-if="home.data.value" :stats="Object.entries(home.data.value.counts).filter(([key]) => PAGES[key]).map(([label, value]) => ({ label: words(label), value: value as number, to: PAGES[label] }))" />
    </DataState>
    <StatCards v-if="report.data.value" class="mt-5" :stats="[
      { label: 'Managers awaiting review', value: report.data.value.managers.pending, to: '/admin/managers' },
      { label: 'Printers awaiting review', value: report.data.value.printers.pending, to: '/admin/printers' },
      { label: 'Disputed jobs', value: report.data.value.jobs.disputed, to: '/admin/exceptions' },
      { label: 'Client money held', value: money(report.data.value.custody.held_amounts.client_total), to: '/admin/payments' },
    ]" />
    <section v-if="ownership" class="app-surface mt-5 p-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div><h2 class="font-bold text-ink">Manager ownership</h2><p class="mt-1 text-sm text-muted">Requests waiting on a person, and requests still waiting for a match.</p></div>
        <NuxtLink to="/admin/quotes/requests" class="text-sm text-action underline">All quote requests</NuxtLink>
      </div>
      <div class="mt-4 grid gap-3 sm:grid-cols-3">
        <div class="rounded-lg bg-canvas p-3"><p class="mini-label">Overdue responses</p><p class="mt-1 text-2xl font-bold text-ink">{{ ownership.overdue_count }}</p></div>
        <div class="rounded-lg bg-canvas p-3"><p class="mini-label">Unmatched requests</p><p class="mt-1 text-2xl font-bold text-ink">{{ ownership.unmatched_count }}</p></div>
        <div class="rounded-lg bg-canvas p-3"><p class="mini-label">Managers in trial</p><p class="mt-1 text-2xl font-bold text-ink">{{ trial?.managers?.length || 0 }}</p></div>
      </div>
      <div v-if="overdueRequests.length" class="mt-5">
        <h3 class="font-bold text-ink">Needs action</h3>
        <ul class="mt-2 divide-y divide-line">
          <li v-for="request in overdueRequests" :key="request.id" class="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div><NuxtLink :to="`/admin/quotes/requests/${request.id}`" class="font-semibold text-action underline">{{ request.reference }}</NuxtLink><p class="mt-1 text-muted">{{ request.customer_name || 'Client' }} · {{ request.manager_name || 'No manager assigned' }}</p></div>
            <p v-if="request.response_by" class="text-muted">Response was due {{ dateTime(request.response_by) }}</p>
          </li>
        </ul>
      </div>
      <p v-else class="mt-4 text-sm text-muted">No overdue manager responses.</p>
    </section>
    <section v-if="trial" class="app-surface mt-5 p-5">
      <h2 class="font-bold text-ink">Manager trial metrics</h2>
      <p class="mt-1 text-sm text-muted">Measured from quote-request assignments. Rates show their sample sizes; pending requests are not counted as acceptance.</p>
      <dl class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div><dt class="mini-label">Median time to first response</dt><dd class="mt-1 font-bold text-ink">{{ formatDuration(trial.median_time_to_first_response_seconds) }}</dd><dd class="text-xs text-muted">{{ trial.response_count }} timed responses</dd></div>
        <div><dt class="mini-label">Manager acceptance rate</dt><dd class="mt-1 font-bold text-ink">{{ formatRate(trial.acceptance_rate) }}</dd><dd class="text-xs text-muted">{{ trial.accepted_count }} accepted / {{ trial.resolved_count }} resolved</dd></div>
        <div><dt class="mini-label">Response rate</dt><dd class="mt-1 font-bold text-ink">{{ formatRate(trial.response_rate) }}</dd><dd class="text-xs text-muted">{{ trial.responded_count }} / {{ trial.assignment_count }} assignments</dd></div>
        <div><dt class="mini-label">Buyer quote acceptance</dt><dd class="mt-1 font-bold text-ink">{{ formatRate(trial.buyer_quote_acceptance?.rate) }}</dd><dd class="text-xs text-muted">{{ trial.buyer_quote_acceptance?.accepted || 0 }} / {{ trial.buyer_quote_acceptance?.decided || 0 }} decided versions</dd></div>
        <div><dt class="mini-label">Unmatched requests</dt><dd class="mt-1 font-bold text-ink">{{ trial.unmatched_count }}</dd><dd class="text-xs text-muted">No real manager assigned</dd></div>
      </dl>
      <div v-if="trial.managers?.length" class="mt-5 overflow-x-auto">
        <table class="w-full min-w-[720px] text-left text-sm">
          <thead class="mini-label"><tr><th class="py-2">Manager</th><th>Assigned</th><th>Responded</th><th>Accepted</th><th>Median response</th><th>Acceptance</th></tr></thead>
          <tbody class="divide-y divide-line"><tr v-for="manager in trial.managers" :key="manager.manager_id"><td class="py-2 font-semibold text-ink">{{ manager.manager_name || `Manager ${manager.manager_id}` }}</td><td>{{ manager.assigned_count }}</td><td>{{ manager.responded_count }}</td><td>{{ manager.accepted_count }}</td><td>{{ formatDuration(manager.median_time_to_first_response_seconds) }}</td><td>{{ formatRate(manager.acceptance_rate) }}</td></tr></tbody>
        </table>
      </div>
    </section>
  </AppShell>
</template>
