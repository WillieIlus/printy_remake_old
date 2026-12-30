<script setup lang="ts">
/**
 * Dispatch gate and handover information. Dispatch is a physical step by the
 * printer after manager QC approval; it is never delivery. The buyer confirms
 * receipt separately. This panel records nothing and offers no dispatch action.
 */
const props = defineProps<{ role: 'manager' | 'printer'; qcPassed: boolean }>()
</script>

<template>
  <section class="app-surface role-info-card p-5" data-testid="ticket-dispatch-panel">
    <h2 class="font-bold text-ink">Dispatch</h2>
    <p class="mt-2 text-sm text-ink">
      <template v-if="qcPassed">
        Dispatch is authorised: the manager's quality check approval is the gate.
      </template>
      <template v-else>
        Dispatch opens after the manager approves the quality check.
      </template>
    </p>
    <p v-if="role === 'manager'" class="mt-2 text-xs text-muted">
      You stay accountable for the customer; the assigned printer packs and sends the parcel. Dispatch does not mark the order delivered.
    </p>
    <p v-else class="mt-2 text-xs text-muted">
      When the parcel is ready you may pack and send it using the Job Ticket reference only. Dispatch does not mark the order delivered; the buyer confirms receipt.
    </p>
    <p class="mt-3 rounded-lg bg-[#F6F4EE] p-3 text-xs text-muted" data-testid="dispatch-recording-note">
      Recording the physical dispatch in this app is not available yet. The current dispatch action also marks the order delivered, so it is withheld until the backend separates dispatch from delivery.
    </p>
  </section>
</template>
