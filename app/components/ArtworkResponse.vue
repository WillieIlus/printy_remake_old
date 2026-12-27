<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  jobId: number
  confirmation?: { state?: string; note?: string } | null
  busy?: boolean
}>()
const emit = defineEmits<{ responded: [] }>()
const note = ref('')
const localBusy = ref(false)
const error = ref('')
const notice = ref('')
const working = computed(() => props.busy || localBusy.value)
const requested = computed(() => props.confirmation?.state === 'requested')

watch(() => props.jobId, () => { note.value = ''; error.value = ''; notice.value = '' })

async function respond(action: 'approve' | 'reject') {
  if (!requested.value || working.value) return
  localBusy.value = true
  error.value = ''
  notice.value = ''
  try {
    await api(`managed-jobs/${props.jobId}/artwork-confirmation/respond/`, {
      method: 'POST',
      body: { action, note: note.value.trim() },
    })
    note.value = ''
    notice.value = 'Artwork decision saved.'
    emit('responded')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    localBusy.value = false
  }
}
</script>

<template>
  <div v-if="requested" class="role-artwork-response space-y-3" data-testid="artwork-confirmation-response">
    <p class="text-sm font-semibold">Your manager asked you to confirm the artwork.</p>
    <p v-if="confirmation?.note" class="whitespace-pre-line text-sm opacity-80">{{ confirmation.note }}</p>
    <label class="block">
      <span class="label">Note (optional)</span>
      <textarea v-model="note" class="field" rows="2" :disabled="working" placeholder="Anything your manager should know" />
    </label>
    <p v-if="notice" class="text-sm font-semibold" role="status">{{ notice }}</p>
    <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="btn btn-primary" :disabled="working" @click="respond('approve')">Approve artwork</button>
      <button type="button" class="btn btn-secondary" :disabled="working" @click="respond('reject')">Ask for a fix</button>
    </div>
  </div>
</template>
