<script setup lang="ts">
import { customerTicketStages, type JobTicketRole } from '~/utils/jobTicket'

const props = withDefaults(defineProps<{
  ticket?: any
  role?: JobTicketRole
  connection?: string
  refresh?: (() => unknown) | undefined
  compact?: boolean
}>(), {
  ticket: null,
  role: 'buyer',
  connection: undefined,
  refresh: undefined,
  compact: false,
})

const projection = computed(() => customerTicketStages(props.ticket))
</script>

<template>
  <StageList
    :stages="projection.stages"
    :job="ticket"
    :ticket="ticket"
    :role="role"
    :connection="connection"
    :refresh="refresh"
    title="Job Ticket progress"
    :compact="compact"
  />
</template>
