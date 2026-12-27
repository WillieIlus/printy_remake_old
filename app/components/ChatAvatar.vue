<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import FilePreviewDialog from '~/components/FilePreviewDialog.vue'
import { fileUrl } from '~/composables/useApi'
import { initials } from '~/utils/format'
import { fileNameFromUrl, isPrivateMediaUrl, safeFileUrl } from '~/utils/filePreview'

// `online` is left undefined when the API does not say. No dot is shown then.
const props = withDefaults(defineProps<{
  name?: string
  src?: string
  online?: boolean
  size?: number
  /** Allow the avatar itself to open an authenticated image preview. */
  preview?: boolean
}>(), { name: '', src: '', online: undefined, size: 44, preview: false })
const broken = ref(false)
const previewOpen = ref(false)
watch(() => props.src, () => { broken.value = false; previewOpen.value = false })
const TINTS = ['#8fd0f5', '#ffc46b', '#a6dcae', '#f5a3bd', '#c4a5f7', '#c9ced9']
const tint = computed(() => TINTS[[...(props.name || '')].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length])
const avatarUrl = computed(() => props.src && !isPrivateMediaUrl(props.src) ? safeFileUrl(fileUrl(props.src)) : '')
const canPreview = computed(() => props.preview && Boolean(avatarUrl.value && !broken.value))
const previewName = computed(() => props.name || fileNameFromUrl(props.src) || 'Profile photo')
</script>
<template>
  <span class="chat-avatar" :style="{ width: `${size || 44}px`, height: `${size || 44}px`, fontSize: `${(size || 44) / 3}px`, background: tint }">
    <button v-if="canPreview" type="button" class="h-full w-full cursor-zoom-in overflow-hidden rounded-full border-0 p-0" :aria-label="`Preview ${previewName}`" aria-haspopup="dialog" @click.stop.prevent="previewOpen = true">
      <img :src="avatarUrl" alt="" @error="broken = true">
    </button>
    <img v-else-if="avatarUrl && !broken" :src="avatarUrl" alt="" @error="broken = true">
    <template v-else>{{ initials(name) }}</template>
    <span v-if="online" class="chat-online" title="Online"><span class="sr-only">Online</span></span>
    <FilePreviewDialog
      v-if="previewOpen"
      :open="previewOpen"
      :url="src"
      :name="previewName"
      mime="image/jpeg"
      :download-url="src"
      force-image
      @close="previewOpen = false"
    />
  </span>
</template>
