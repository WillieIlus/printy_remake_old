<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Upload } from 'lucide-vue-next'
import FilePreviewLink from '~/components/FilePreviewLink.vue'

const props = withDefaults(defineProps<{
  jobId: number
  kind?: 'artwork' | 'proof'
  busy?: boolean
  label?: string
  showNote?: boolean
}>(), {
  kind: 'artwork',
  busy: false,
  label: '',
  showNote: false,
})

const emit = defineEmits<{ uploaded: [] }>()
const selected = ref<File | null>(null)
const note = ref('')
const localBusy = ref(false)
const error = ref('')
const notice = ref('')
const working = computed(() => props.busy || localBusy.value)
const actionLabel = computed(() => props.label || (props.kind === 'proof' ? 'Upload proof' : 'Upload artwork'))

watch(() => props.jobId, () => {
  // A different job must not inherit the previous job's draft. Ordinary live
  // refreshes have the same id and deliberately leave this state untouched.
  selected.value = null
  note.value = ''
  error.value = ''
  notice.value = ''
})

function choose(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] || null
  input.value = ''
  error.value = ''
  notice.value = ''
  if (!file) { selected.value = null; return }
  if (file.size > 50 * 1024 * 1024 || !/\.(pdf|png|jpe?g|ai|eps|psd|tiff?)$/i.test(file.name)) {
    selected.value = null
    error.value = 'Choose a PDF, image, AI, EPS or TIFF file up to 50 MB.'
    return
  }
  selected.value = file
}

async function upload() {
  if (!selected.value || working.value) return
  localBusy.value = true
  error.value = ''
  notice.value = ''
  try {
    const form = new FormData()
    form.append('file', selected.value)
    if (props.kind === 'proof') form.append('file_type', 'proof')
    if (note.value.trim()) form.append('note', note.value.trim())
    const endpoint = props.kind === 'proof' ? 'proofs' : 'artwork'
    await api(`managed-jobs/${props.jobId}/files/${endpoint}/`, { method: 'POST', body: form })
    // The server confirmed the upload. A failed request leaves the draft intact.
    selected.value = null
    note.value = ''
    notice.value = props.kind === 'proof' ? 'Production proof uploaded.' : 'Artwork uploaded.'
    emit('uploaded')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    localBusy.value = false
  }
}
</script>

<template>
  <form class="role-upload space-y-3" @submit.prevent="upload">
    <label class="block">
      <span class="label">{{ kind === 'proof' ? 'Production proof' : 'Artwork file' }}</span>
      <input type="file" class="field cursor-pointer py-2" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.ai,.eps,.psd" :disabled="working" @change="choose">
    </label>
    <p v-if="selected" class="role-display break-all rounded-lg px-3 py-2 text-sm" data-testid="selected-upload">
      Selected: {{ selected.name }}
    </p>
    <FilePreviewLink v-if="selected" :file="selected" label="Preview selected file" compact />
    <label v-if="showNote" class="block">
      <span class="label">Note (optional)</span>
      <textarea v-model="note" class="field" rows="2" :disabled="working" />
    </label>
    <p v-if="notice" class="text-sm font-semibold" role="status">{{ notice }}</p>
    <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    <button class="btn btn-primary" type="submit" :disabled="working || !selected">
      <Upload :size="16" aria-hidden="true" />{{ working ? 'Uploading…' : actionLabel }}
    </button>
  </form>
</template>
