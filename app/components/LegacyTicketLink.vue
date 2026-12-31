<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
import { legacyTicketReference, legacyTicketSource, type LegacyTicketKind } from '~/utils/jobTicket'

/**
 * Link from a retained per-record page to its canonical Job Ticket. The page
 * keeps its own operational actions; this only adds the ticket as the front
 * door. Renders nothing when the record has no ticket reference or lookup fails.
 */
const props = defineProps<{ kind: LegacyTicketKind; id: number }>()
const source = computed(() => legacyTicketSource(props.kind, props.id))
const reference = useResource(async () => legacyTicketReference(source.value.pick(await api(source.value.endpoint))))
const to = computed(() => reference.data.value ? `/${source.value.role}/tickets/${encodeURIComponent(reference.data.value)}` : '')
</script>

<template>
  <div v-if="to" class="mb-4 flex justify-end">
    <NuxtLink :to="to" class="btn btn-secondary min-h-9 py-1 text-xs" data-testid="open-job-ticket">
      Open Job Ticket {{ reference.data.value }} <ArrowRight :size="14" aria-hidden="true" />
    </NuxtLink>
  </div>
</template>
