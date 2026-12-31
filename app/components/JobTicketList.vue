<script setup lang="ts">
import { ticketListEntries, TICKET_LIST_FILTERS, type TicketListFilter } from '~/utils/jobTicket'

/** One Job Ticket list for a role. Each card opens the canonical ticket page for that role. */
const props = defineProps<{
  role: 'buyer' | 'manager' | 'printer'
  sources: readonly string[]
  newTo?: string
  newLabel?: string
}>()

const lists = useResource(() => Promise.all(props.sources.map(source => api(source).then(asList))))
const filter = ref<TicketListFilter>('all')
const entries = computed(() => ticketListEntries(props.role, lists.data.value || [], filter.value))
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <nav class="flex flex-wrap gap-2" aria-label="Ticket filters">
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
      <NuxtLink v-if="newTo" :to="newTo" class="btn btn-primary min-h-9 py-1 text-xs">{{ newLabel || 'New' }}</NuxtLink>
    </div>
    <DataState :loading="lists.loading.value" :error="lists.error.value" @retry="lists.reload">
      <div v-if="entries.length" class="mt-5 grid gap-4 md:grid-cols-2" data-testid="ticket-list">
        <JobTicketCard v-for="entry in entries" :key="entry.to" :payload="entry.row" :role="role" :to="entry.to" />
      </div>
      <p v-else class="app-surface mt-5 p-6 text-sm text-muted" data-testid="ticket-list-empty">
        No tickets match this view yet.
      </p>
    </DataState>
  </div>
</template>
