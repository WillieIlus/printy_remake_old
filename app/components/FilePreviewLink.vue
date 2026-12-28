<script setup lang="ts">
import { computed, ref } from 'vue'
import FilePreviewDialog from '~/components/FilePreviewDialog.vue'
import { fileUrl } from '~/composables/useApi'
import {
  downloadLocalFile,
  filePreviewDetails,
  isPrivateMediaUrl,
  safeFileUrl,
  withQuoteAttachmentDownload,
} from '~/utils/filePreview'

const props = withDefaults(defineProps<{
  /** An API attachment/row, a URL string, or a locally selected File. */
  file?: any
  url?: string
  name?: string
  mime?: string
  downloadUrl?: string
  label?: string
  quoteAttachment?: boolean
  compact?: boolean
  thumbnail?: boolean
}>(), {
  file: null,
  url: '',
  name: '',
  mime: '',
  downloadUrl: '',
  label: '',
  quoteAttachment: false,
  compact: false,
  thumbnail: false,
})

const open = ref(false)
const record = computed(() => props.quoteAttachment ? withQuoteAttachmentDownload(props.file) : props.file)
const details = computed(() => filePreviewDetails(record.value, {
  name: props.name,
  url: props.url,
  downloadUrl: props.downloadUrl,
  mime: props.mime,
}))
function localized(value: string) {
  return value && !isPrivateMediaUrl(value) ? safeFileUrl(fileUrl(value)) : ''
}
const downloadUrl = computed(() => localized(details.value.downloadUrl) || localized(details.value.url))
const thumbUrl = computed(() => props.thumbnail && details.value.kind === 'image' ? (localized(details.value.url) || localized(details.value.downloadUrl)) : '')
const canPreview = computed(() => details.value.kind !== 'other'
  && Boolean(details.value.localFile || localized(details.value.url) || localized(details.value.downloadUrl)))

function downloadLocal() {
  if (details.value.localFile) downloadLocalFile(details.value.localFile, details.value.name)
}
</script>

<template>
  <span :class="['inline-flex flex-wrap items-center gap-x-2 gap-y-1', compact ? 'text-xs' : 'text-sm']">
    <button v-if="canPreview" type="button" class="inline-flex items-center gap-2 text-action underline" :aria-label="`Preview ${details.name}`" aria-haspopup="dialog" @click.stop="open = true">
      <img v-if="thumbUrl" :src="thumbUrl" :alt="details.name" class="h-10 w-10 rounded-md border border-line bg-white object-cover">
      <span>{{ label || 'Preview artwork' }}</span>
    </button>
    <button v-if="details.localFile" type="button" class="text-xs text-action underline" @click.stop="downloadLocal">Download</button>
    <a v-else-if="downloadUrl" :href="downloadUrl" :download="details.name" target="_blank" rel="noopener" class="text-xs text-action underline" @click.stop>Download</a>
    <span v-if="!canPreview" class="text-xs text-muted">{{ details.name }} · Preview unavailable</span>
    <FilePreviewDialog
      v-if="open"
      :open="open"
      :file="details.localFile"
      :url="details.url"
      :name="details.name"
      :mime="details.mime"
      :download-url="details.downloadUrl"
      @close="open = false"
    />
  </span>
</template>
