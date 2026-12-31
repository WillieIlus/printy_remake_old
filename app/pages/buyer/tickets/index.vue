<script setup lang="ts">
import { TICKET_LIST_SOURCES } from '~/utils/jobTicket'
</script>

<template>
  <AppShell>
    <PageHeader title="Job Tickets" subtitle="One ticket per print request, from quote to delivery." />
    <div class="mt-5">
      <JobTicketList role="buyer" :sources="TICKET_LIST_SOURCES.buyer" new-to="/buyer/quotes/new" new-label="New request" />
    </div>
  </AppShell>
</template>
