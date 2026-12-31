<script setup lang="ts">
import { computed } from 'vue'
import { CheckCircle2 } from 'lucide-vue-next'
import { dateTime } from '~/utils/format'

/** Manager QC gate on the Job Ticket. The manager's approval is the normal gate for dispatch. */
const props = defineProps<{ qc: any; canApprove: boolean; busy?: boolean }>()
const emit = defineEmits<{ approve: [] }>()

const state = computed(() => String(props.qc?.state || ''))
const summary = computed(() => ({
  passed: props.qc?.passed_at ? `Approved on ${dateTime(props.qc.passed_at)}.` : 'Approved.',
  waiting_for_manager: 'The printer submitted the finished work for your check.',
  waiting_for_printer: 'Production is still in progress.',
  not_started: 'The quality check starts after printing.',
}[state.value] || 'Quality check status will appear here once production starts.'))
</script>

<template>
  <section id="ticket-qc-panel" class="app-surface role-info-card p-5" data-testid="ticket-qc-panel">
    <h2 class="font-bold text-ink">Quality check</h2>
    <p class="mt-2 flex items-start gap-2 text-sm text-ink">
      <CheckCircle2 v-if="state === 'passed'" :size="16" class="mt-0.5 shrink-0 text-[#27945D]" aria-hidden="true" />
      <span>{{ summary }}</span>
    </p>
    <button
      v-if="canApprove"
      type="button"
      class="btn btn-primary mt-4"
      :disabled="busy"
      data-testid="approve-qc"
      @click="emit('approve')"
    >
      Approve quality check
    </button>
  </section>
</template>
