<script setup lang="ts">
const route = useRoute()
const reference = () => String(route.params.reference || '')
const ticket = useJobTicket(reference, 'buyer')
const jobId = computed(() => Number(ticket.payload.value?.job_id) || 0)
const quoteId = computed(() => Number(ticket.payload.value?.quote_request_id) || 0)
const title = computed(() => String(
  ticket.payload.value?.card?.short_title
  || ticket.payload.value?.card?.title
  || ticket.payload.value?.quote?.spec?.summary
  || 'Print request',
))
const managerName = computed(() => String(
  ticket.payload.value?.quote?.assigned_manager?.display_name
  || ticket.payload.value?.quote?.manager_name
  || ticket.payload.value?.card?.manager_name
  || '',
))
const currentLabel = computed(() => ticket.stages.value.stages.find(s => s.state === 'current')?.label || (ticket.stages.value.completed ? 'Completed' : 'Quote'))
const statusLabel = computed(() => ({
  needs: 'Action required',
  overdue: 'Overdue',
  done: 'Completed',
  waiting: 'In progress',
}[ticket.action.value.tone]))

const PANEL_BY_ACTION: Record<string, string> = {
  accept_quote: 'ticket-quote-panel',
  reject_quote: 'ticket-quote-panel',
  pay: 'ticket-payment-panel',
  make_payment: 'ticket-payment-panel',
  pay_job: 'ticket-payment-panel',
  upload_artwork: 'ticket-artwork-panel',
  review_artwork: 'ticket-artwork-panel',
  approve_artwork: 'ticket-artwork-panel',
  confirm_delivery: 'ticket-delivery-panel',
}
function focusPrimaryAction() {
  const id = PANEL_BY_ACTION[ticket.action.value.code]
  if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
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
          :manager-name="managerName"
          :legacy-references="ticket.legacyReferences.value"
          back="/buyer"
        />
        <section class="app-surface role-info-card mt-5 p-5">
          <JobTicketProgress
            :ticket="ticket.ticket.value"
            role="buyer"
            :connection="ticket.connection.value"
            :refresh="ticket.reload"
          />
        </section>
        <JobTicketCurrentAction class="mt-5" :action="ticket.action.value" @primary="focusPrimaryAction" />
        <div class="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,1fr)]">
          <div class="space-y-5">
            <JobTicketBuyerPanels :payload="ticket.payload.value" :job-id="jobId" :quote-id="quoteId" @reload="ticket.reload" />
            <JobTicketConversation
              :payload="ticket.payload.value"
              role="buyer"
              :name="managerName"
              :reference="ticket.reference.value"
              @sent="ticket.reload"
            />
          </div>
          <aside class="space-y-5">
            <JobTicketTimeline :payload="ticket.payload.value" role="buyer" />
          </aside>
        </div>
      </template>
    </DataState>
  </AppShell>
</template>
