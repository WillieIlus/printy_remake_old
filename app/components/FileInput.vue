<script setup lang="ts">
import { Upload } from 'lucide-vue-next'
defineProps<{
  label?: string
  busy?: boolean
  /** Use the dark action style when this upload is the user's next required step. */
  needsYou?: boolean
}>()
const emit = defineEmits<{ file: [File] }>()
function pick(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files?.[0]) emit('file', input.files[0])
  input.value = ''
}
</script>
<template>
  <label class="btn" :class="[needsYou ? 'btn-needs-you' : 'btn-secondary', busy ? 'pointer-events-none opacity-60' : '']">
    <Upload :size="15" />{{ busy ? 'Uploading…' : label || 'Upload artwork' }}
    <input type="file" class="sr-only" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.ai,.eps,.psd" :disabled="busy" @change="pick">
  </label>
</template>

<style scoped>
.btn-needs-you {
  color: #fff;
  border: 1px solid #000;
  background: #000;
  box-shadow: 0 2px 0 rgb(0 0 0 / .18);
}
.btn-needs-you:hover {
  color: #fff;
  border-color: #000;
  background: #000;
}
</style>
