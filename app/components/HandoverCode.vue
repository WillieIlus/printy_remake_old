<script setup lang="ts">
defineProps<{ code?: string; received?: boolean; deliveredAt?: string }>()
</script>
<template>
  <div class="rounded-lg border border-line bg-canvas p-4">
    <p class="mini-label">{{ code ? 'Handover code' : 'Delivery' }}</p>
    <p v-if="code" class="mt-1 text-2xl font-bold tracking-[.18em] text-ink">{{ code }}</p>
    <p v-else class="mt-1 text-lg font-bold text-ink">Delivery recorded</p>
    <p class="mt-1 text-sm text-muted">{{ received ? 'The client confirmed receipt. The job is complete.' : 'Waiting for the client to confirm receipt. ' + (code ? 'The client types this code when the parcel arrives.' : '') }}</p>
    <button type="button" class="btn btn-secondary mt-3" disabled>Marked as delivered</button>
    <p v-if="deliveredAt" class="mt-2 text-xs text-muted">Marked <time :datetime="deliveredAt">{{ dateTime(deliveredAt) }}</time></p>
  </div>
</template>
