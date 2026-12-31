<script setup lang="ts">
import { ticketActionAllowed } from '~/utils/jobTicket'

/** Printer view of a Job Ticket: assigned work only. The server returns 403 for anything else. */
const route = useRoute()
const reference = () => String(route.params.reference || '')
const ticket = useJobTicket(reference, 'printer')
const jobId = computed(() => Number(ticket.payload.value?.job_id) || 0)
const title = computed(() => String(
  ticket.payload.value?.card?.short_title
  || ticket.payload.value?.card?.title
  || ticket.payload.value?.card?.canonical?.spec_summary?.product_type
  || 'Print job',
))
const currentLabel = computed(() => ticket.stages.value.stages.find(s => s.state === 'current')?.label || (ticket.stages.value.completed ? 'Completed' : 'Production'))
const qcPassed = computed(() => ticket.payload.value?.card?.qc?.state === 'passed')
const nextCode = computed(() => String(ticket.ticket.value?.next_action?.code || 'none'))
const needsYou = computed(() => ticket.action.value.needsYou)
const canAct = computed(() => ticketActionAllowed('printer', nextCode.value, needsYou.value))
const statusLabel = computed(() => ({
  needs: 'Action required',
  overdue: 'Overdue',
  done: 'Completed',
  waiting: 'In progress',
}[ticket.action.value.tone]))
const { busy, run } = useAction()

async function act(code: string) {
  const ok = await run(() => api(`managed-jobs/${jobId.value}/actions/next/`, {
    method: 'POST',
    body: { code, note: '' },
  }), 'Job updated.')
  if (ok) await ticket.reload()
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
          :due-at="ticket.ticket.value?.due_at"
          back="/printer"
        />
        <section class="app-surface role-info-card mt-5 p-5">
          <JobTicketProgress :ticket="ticket.ticket.value" role="printer" :connection="ticket.connection.value" :refresh="ticket.reload" />
        </section>
        <JobTicketCurrentAction class="mt-5" :action="ticket.action.value" :busy="busy" :disabled="!canAct" @primary="act(nextCode)" />
        <div class="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div class="space-y-5">
            <JobTicketProductionPanel
              :ticket="ticket.ticket.value"
              role="printer"
              :action-code="nextCode"
              :action-mine="needsYou"
              :busy="busy"
              :action-label="ticket.action.value.label"
              @action="act"
            />
            <JobTicketDispatchPanel role="printer" :qc-passed="qcPassed" />
            <p class="text-xs text-muted">
              Assignment actions, problems and proof uploads stay on the
              <NuxtLink :to="`/printer/jobs/${jobId}`" class="font-semibold text-action">production detail page</NuxtLink>.
            </p>
          </div>
          <aside class="space-y-5">
            <JobTicketConversation :payload="ticket.payload.value" role="printer" :reference="ticket.reference.value" @sent="ticket.reload" />
            <JobTicketTimeline :payload="ticket.payload.value" role="printer" />
          </aside>
        </div>
      </template>
    </DataState>
  </AppShell>
</template>
