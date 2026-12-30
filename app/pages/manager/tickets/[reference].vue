<script setup lang="ts">
import { ticketActionAllowed, ticketCurrentAction } from '~/utils/jobTicket'

const route = useRoute()
const reference = () => String(route.params.reference || '')
const ticket = useJobTicket(reference, 'manager')
const jobId = computed(() => Number(ticket.payload.value?.job_id) || 0)
const quoteId = computed(() => Number(ticket.payload.value?.quote_request_id) || 0)
const title = computed(() => String(
  ticket.payload.value?.card?.short_title
  || ticket.payload.value?.card?.title
  || ticket.payload.value?.quote?.spec?.summary
  || 'Print request',
))
const currentLabel = computed(() => ticket.stages.value.stages.find(s => s.state === 'current')?.label || (ticket.stages.value.completed ? 'Completed' : 'Quote'))
const qc = computed<any>(() => ticket.payload.value?.card?.qc || null)
const qcPassed = computed(() => qc.value?.state === 'passed')
const nextCode = computed(() => String(ticket.ticket.value?.next_action?.code || 'none'))
const needsYou = computed(() => ticket.action.value.needsYou)
const canApproveQc = computed(() => ticketActionAllowed('manager', nextCode.value, needsYou.value))
const statusLabel = computed(() => ({
  needs: 'Action required',
  overdue: 'Overdue',
  done: 'Completed',
  waiting: 'In progress',
}[ticket.action.value.tone]))
const { busy, run } = useAction()

async function approveQc() {
  const ok = await run(() => api(`managed-jobs/${jobId.value}/actions/next/`, {
    method: 'POST',
    body: { code: 'pass_qc', note: '' },
  }), 'Quality check approved.')
  if (ok) await ticket.reload()
}

function focusPrimary() {
  document.getElementById('ticket-qc-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <AppShell>
    <DataState :loading="ticket.loading.value" :error="ticket.error.value" @retry="ticket.reload">
      <template v-if="ticket.payload.value">
        <JobTicketHeader
          :reference="ticket.reference.value"
          :title="title"
          :stage-label="currentLabel"
          :status-label="statusLabel"
          :tone="ticket.action.value.tone"
          :created-at="ticket.payload.value.quote?.created_at"
          :due-at="ticket.ticket.value?.due_at"
          :legacy-references="ticket.legacyReferences.value"
          back="/manager"
        />
        <section class="app-surface role-info-card mt-5 p-5">
          <JobTicketProgress :ticket="ticket.ticket.value" role="manager" :connection="ticket.connection.value" :refresh="ticket.reload" />
        </section>
        <JobTicketCurrentAction class="mt-5" :action="ticket.action.value" :busy="busy" @primary="canApproveQc ? approveQc() : focusPrimary()" />
        <div class="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div class="space-y-5">
            <JobTicketQualityControl :qc="qc" :can-approve="canApproveQc" :busy="busy" @approve="approveQc" />
            <JobTicketProductionPanel
              :ticket="ticket.ticket.value"
              role="manager"
              :action-code="nextCode"
              :action-mine="needsYou"
              :busy="busy"
            />
            <JobTicketDispatchPanel role="manager" :qc-passed="qcPassed" />
            <p class="text-xs text-muted">
              Pricing, shop and assignment detail stays on the
              <NuxtLink :to="`/manager/quotes/${quoteId}`" class="font-semibold text-action">quote page</NuxtLink>.
            </p>
          </div>
          <aside class="space-y-5">
            <JobTicketConversation :payload="ticket.payload.value" role="manager" :reference="ticket.reference.value" @sent="ticket.reload" />
            <JobTicketTimeline :payload="ticket.payload.value" role="manager" />
          </aside>
        </div>
      </template>
    </DataState>
  </AppShell>
</template>
