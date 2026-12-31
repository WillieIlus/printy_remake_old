<script setup lang="ts">
import { TICKET_LIST_SOURCES } from '~/utils/jobTicket'
</script>

<template>
  <AppShell>
    <PageHeader title="Job Tickets" subtitle="Quote requests and managed jobs, one ticket each." />
    <div class="mt-5">
      <JobTicketList role="manager" :sources="TICKET_LIST_SOURCES.manager" new-to="/manager/quotes/new" new-label="New quote" />
    </div>
  </AppShell>
</template>
