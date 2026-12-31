<script setup lang="ts">
import {
  mergeTicketRows,
  ticketBadges,
  ticketMatchesFilter,
  ticketRouteFor,
  TICKET_LIST_FILTERS,
  type TicketListFilter,
} from '~/utils/jobTicket'

/** One list of Job Tickets. Jobs and quotes are read-only inputs; each ticket is opened from its canonical JT page. */
const jobs = useResource(async () => asList(await api('dashboard/client/jobs/')))
const quotes = useResource(async () => asList(await api('dashboard/client/quotes/')))
const filter = ref<TicketListFilter>('all')

const loading = computed(() => jobs.loading.value || quotes.loading.value)
const error = computed(() => jobs.error.value || quotes.error.value)
const entries = computed(() => mergeTicketRows(jobs.data.value || [], quotes.data.value || [])
  .map(row => ({ row, flags: ticketBadges(row), to: ticketRouteFor('buyer', row) }))
  .filter(entry => entry.to && ticketMatchesFilter(filter.value, entry.flags)))

function reload() { return Promise.all([jobs.reload(), quotes.reload()]) }
</script>

<template>
  <AppShell>
    <PageHeader title="Job Tickets" subtitle="One ticket per print request, from quote to delivery." />
    <nav class="mt-5 flex flex-wrap gap-2" aria-label="Ticket filters">
      <button
        v-for="option in TICKET_LIST_FILTERS"
        :key="option.key"
        type="button"
        :class="['btn', filter === option.key ? 'btn-primary' : 'btn-secondary', 'min-h-9 py-1 text-xs']"
        :aria-pressed="filter === option.key"
        @click="filter = option.key"
      >
        {{ option.label }}
      </button>
    </nav>
    <DataState :loading="loading" :error="error" @retry="reload">
      <div v-if="entries.length" class="mt-5 grid gap-4 md:grid-cols-2" data-testid="ticket-list">
        <JobTicketCard
          v-for="entry in entries"
          :key="entry.to"
          :payload="entry.row"
          role="buyer"
          :to="entry.to"
        />
      </div>
      <p v-else class="app-surface mt-5 p-6 text-sm text-muted" data-testid="ticket-list-empty">
        No tickets match this view yet. Request a print quote to open your first Job Ticket.
      </p>
    </DataState>
  </AppShell>
</template>
