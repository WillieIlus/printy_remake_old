<script setup lang="ts">
import { TICKET_LIST_SOURCES } from '~/utils/jobTicket'
</script>

<template>
  <AppShell>
    <PageHeader title="Job Tickets" subtitle="Your assigned work, one ticket each." />
    <div class="mt-5">
      <JobTicketList role="printer" :sources="TICKET_LIST_SOURCES.printer" />
    </div>
  </AppShell>
</template>
