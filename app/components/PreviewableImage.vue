<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import FilePreviewDialog from '~/components/FilePreviewDialog.vue'
import { fileUrl } from '~/composables/useApi'
import { fileNameFromUrl, isPrivateMediaUrl, previewKind, safeFileUrl } from '~/utils/filePreview'

const props = withDefaults(defineProps<{
  src?: string
  name?: string
  alt?: string
  mime?: string
  imageClass?: string
  /** Avatars and manager photos are validated raster images by the API. */
  forceImage?: boolean
}>(), {
  src: '',
  name: '',
  alt: '',
  mime: '',
  imageClass: 'h-full w-full object-cover',
  forceImage: false,
})

const open = ref(false)
const broken = ref(false)
watch(() => props.src, () => { broken.value = false })
const thumbnailUrl = computed(() => props.src && !isPrivateMediaUrl(props.src) ? safeFileUrl(fileUrl(props.src)) : '')
const displayName = computed(() => props.name || fileNameFromUrl(props.src) || props.alt || 'Image')
const mime = computed(() => props.mime || (props.forceImage ? 'image/jpeg' : ''))
const kind = computed(() => props.forceImage ? 'image' : previewKind(displayName.value, props.src, mime.value))
const canPreview = computed(() => kind.value === 'image' && Boolean(thumbnailUrl.value) && !broken.value)
</script>

<template>
  <span class="previewable-image inline-block">
    <button v-if="canPreview" type="button" class="block h-full w-full cursor-zoom-in overflow-hidden border-0 p-0" :aria-label="`Preview ${displayName}`" aria-haspopup="dialog" @click.stop="open = true">
      <img v-if="thumbnailUrl && !broken" :src="thumbnailUrl" :alt="alt" :class="imageClass" @error="broken = true">
      <slot v-else name="fallback" />
    </button>
    <template v-else>
      <img v-if="kind === 'image' && thumbnailUrl && !broken" :src="thumbnailUrl" :alt="alt" :class="imageClass" @error="broken = true">
      <slot v-else name="fallback" />
    </template>
    <FilePreviewDialog
      v-if="open"
      :open="open"
      :url="src"
      :name="displayName"
      :mime="mime"
      :download-url="src"
      :force-image="kind === 'image'"
      @close="open = false"
    />
  </span>
</template>

<style scoped>
.previewable-image {
  vertical-align: middle;
}
</style>
