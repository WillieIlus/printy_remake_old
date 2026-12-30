<script setup lang="ts">
import { computed } from 'vue'
import { productionSteps } from '~/utils/managerDashboard'
import { ticketActionAllowed, type JobTicketRole } from '~/utils/jobTicket'

/**
 * Internal Production detail for manager and printer views: the Production
 * stage plus its Finishing and QC overlays. Buyers never see this panel.
 */
const props = defineProps<{ ticket: any; role: JobTicketRole; actionCode: string; actionMine: boolean; busy?: boolean; actionLabel?: string }>()
const emit = defineEmits<{ action: [code: string] }>()

const steps = computed(() => productionSteps({ ticket: props.ticket }))
const canAct = computed(() => ticketActionAllowed(props.role, props.actionCode, props.actionMine))
</script>

<template>
  <section id="ticket-production-panel" class="app-surface role-info-card p-5" data-testid="ticket-production-panel">
    <h2 class="font-bold text-ink">Production</h2>
    <ol v-if="steps.length" class="mt-3 space-y-2 text-sm">
      <li v-for="step in steps" :key="step.key" class="flex items-center justify-between gap-3">
        <span class="text-ink">{{ step.label }}</span>
        <span class="text-xs text-muted">{{ step.stateLabel }}</span>
      </li>
    </ol>
    <p v-else class="mt-2 text-sm text-muted">Production detail appears once the job is assigned to a printer.</p>
    <button
      v-if="canAct"
      type="button"
      class="btn btn-primary mt-4"
      :disabled="busy"
      data-testid="production-action"
      @click="emit('action', actionCode)"
    >
      {{ actionLabel || 'Continue' }}
    </button>
  </section>
</template>
