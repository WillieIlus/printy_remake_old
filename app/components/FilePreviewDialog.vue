<script setup lang="ts">
import { computed, ref, watch, nextTick, onBeforeUnmount, onMounted } from 'vue'
import { fileUrl, apiOrigin } from '~/composables/useApi'
import {
  downloadLocalFile,
  fileNameFromUrl,
  isPrivateMediaUrl,
  previewKind,
  previewMimeType,
  safeFileUrl,
  validatePreviewBlob,
  type FilePreviewKind,
} from '~/utils/filePreview'

const props = withDefaults(defineProps<{
  open?: boolean
  /** A selected local upload; remote files are fetched with their session. */
  file?: File | null
  url?: string
  name?: string
  mime?: string
  downloadUrl?: string
  /** Remote avatars/photos are known raster images even without a filename. */
  forceImage?: boolean
}>(), {
  open: false,
  file: null,
  url: '',
  name: '',
  mime: '',
  downloadUrl: '',
  forceImage: false,
})
const emit = defineEmits<{ close: [] }>()

const objectUrl = ref('')
const loading = ref(false)
const error = ref('')
const closeEl = ref<HTMLButtonElement | null>(null)
let sequence = 0

const kind = computed<FilePreviewKind>(() => props.forceImage && !props.file
  ? 'image'
  : props.file
    ? previewKind(props.file.name, '', props.file.type)
    : previewKind(props.name, props.url || props.downloadUrl, props.mime))
const displayName = computed(() => props.name || props.file?.name || fileNameFromUrl(props.url || props.downloadUrl) || 'Uploaded file')

/** Normalize backend URLs, then never send credentials to an unrelated origin. */
function previewUrl(value?: string): string {
  if (!value || isPrivateMediaUrl(value)) return ''
  const localized = safeFileUrl(fileUrl(value))
  if (!localized) return ''
  if (typeof window === 'undefined') return localized
  const current = new URL(window.location.origin)
  const allowed = new Set([current.origin])
  try {
    const api = apiOrigin()
    if (api) allowed.add(new URL(api, current).origin)
  } catch { /* the route guard will handle an unavailable API configuration */ }
  try {
    return allowed.has(new URL(localized, current).origin) ? localized : ''
  } catch {
    return ''
  }
}

function downloadHref(value?: string): string {
  return value && !isPrivateMediaUrl(value) ? safeFileUrl(fileUrl(value)) : ''
}

const sourceUrl = computed(() => previewUrl(props.url) || previewUrl(props.downloadUrl))
const originalUrl = computed(() => downloadHref(props.downloadUrl) || downloadHref(props.url))
const canPreview = computed(() => kind.value !== 'other' && Boolean(props.file || sourceUrl.value))

function accessHeaders(): Record<string, string> {
  // Keep local selected-file previews independent of Nuxt's runtime state.
  if (typeof useState !== 'function') return {}
  const role = useState<string>('activeRole', () => '')
  const storageAccess = useState<boolean>('storageAccess', () => false)
  return {
    ...(role.value ? { 'X-Printy-Active-Role': role.value } : {}),
    ...(storageAccess.value ? { 'x-storage-access': '1' } : {}),
  }
}

function releaseObjectUrl() {
  if (objectUrl.value && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(objectUrl.value)
  objectUrl.value = ''
}

function readableError(cause: any): string {
  const status = cause?.response?.status || cause?.status
  if (status === 401) return 'Your session has expired. Sign in again, then try the preview.'
  if (status === 403) return 'You do not have access to this file.'
  if (status === 404 || status === 410) return 'This file is no longer available.'
  return cause?.message || 'The preview could not be loaded. You can still download the original.'
}

async function load() {
  const current = ++sequence
  releaseObjectUrl()
  error.value = ''
  loading.value = false
  if (!props.open || typeof window === 'undefined') return
  if (kind.value === 'other') {
    error.value = 'Preview is not available for this file type. Download the original to open it.'
    return
  }
  if (!canPreview.value) {
    error.value = 'Preview is unavailable for this file. Download the original instead.'
    return
  }
  loading.value = true
  try {
    let blob: Blob | null = props.file || null
    if (!blob) {
      const response = await fetch(sourceUrl.value, {
        credentials: 'include',
        headers: accessHeaders(),
        cache: 'no-store',
        redirect: 'error',
      })
      if (!response.ok) {
        const failure: any = new Error(`Preview request failed (${response.status}).`)
        failure.response = { status: response.status }
        throw failure
      }
      // Private authenticated downloads are commonly marked as attachments;
      // their bytes are safe to inspect here before making a blob URL. Guest
      // preview responses also carry a sandbox CSP and use attachment for
      // PDFs/unsupported files. Do not remove that explicit protection.
      const disposition = response.headers?.get?.('content-disposition') || ''
      const contentSecurity = response.headers?.get?.('content-security-policy') || ''
      if (/\battachment\b/i.test(disposition) && /(?:^|;)\s*sandbox(?:\s|;|$)/i.test(contentSecurity)) {
        const failure: any = new Error('This file is available as a download. Open the original instead of previewing it here.')
        failure.response = { status: response.status }
        throw failure
      }
      blob = await response.blob()
    }
    if (current !== sequence || !blob) return
    // Check the bytes, not just the filename or a client-supplied MIME type.
    const detected = await validatePreviewBlob(blob, kind.value)
    if (current !== sequence) return
    const mime = kind.value === 'pdf' ? 'application/pdf'
      : detected || previewMimeType(kind.value, displayName.value, props.url || props.downloadUrl, props.mime)
    objectUrl.value = URL.createObjectURL(new Blob([blob], { type: mime || undefined }))
  } catch (cause: any) {
    if (current === sequence) error.value = readableError(cause)
  } finally {
    if (current === sequence) loading.value = false
  }
}

function close() {
  sequence += 1
  releaseObjectUrl()
  loading.value = false
  emit('close')
}

function retry() { void load() }
function downloadLocal() {
  if (props.file) downloadLocalFile(props.file, displayName.value)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) close()
}

watch(() => props.open, async (open) => {
  if (open) {
    await nextTick()
    closeEl.value?.focus()
    void load()
  } else {
    sequence += 1
    releaseObjectUrl()
    loading.value = false
  }
}, { immediate: true })
watch(() => [props.url, props.downloadUrl, props.file, props.name, props.mime, props.forceImage], () => {
  if (props.open) void load()
})

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => {
  sequence += 1
  releaseObjectUrl()
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-3 sm:p-6" role="dialog" aria-modal="true" :aria-label="`Preview ${displayName}`" @click.self="close">
      <div class="app-surface flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden shadow-2xl">
        <header class="flex items-start justify-between gap-4 border-b border-line p-4 sm:p-5">
          <div class="min-w-0">
            <p class="mini-label">File preview</p>
            <h2 class="mt-1 break-words text-lg font-bold text-ink">{{ displayName }}</h2>
          </div>
          <button ref="closeEl" type="button" class="btn btn-secondary btn-icon shrink-0" aria-label="Close file preview" @click="close">×</button>
        </header>

        <div class="min-h-64 flex-1 overflow-auto bg-canvas p-3 sm:p-5">
          <p v-if="loading" class="flex min-h-56 items-center justify-center text-sm text-muted" role="status">Loading preview…</p>
          <div v-else-if="kind === 'other'" class="flex min-h-56 flex-col items-center justify-center gap-3 text-center" role="status">
            <p class="max-w-md text-sm text-ink">This file type cannot be shown safely in the browser.</p>
            <p class="text-sm text-muted">Download the original to open it with your preferred application.</p>
          </div>
          <div v-else-if="error" class="flex min-h-56 flex-col items-center justify-center gap-3 text-center" role="alert">
            <p class="max-w-md text-sm text-danger">{{ error }}</p>
            <button v-if="canPreview" type="button" class="btn btn-secondary" @click="retry">Try again</button>
          </div>
          <img v-else-if="kind === 'image' && objectUrl" :src="objectUrl" :alt="displayName" class="mx-auto max-h-[65vh] max-w-full object-contain">
          <iframe v-else-if="kind === 'pdf' && objectUrl" :src="objectUrl" :title="displayName" referrerpolicy="no-referrer" class="h-[65vh] min-h-96 w-full border-0 bg-white"></iframe>
          <p v-else class="flex min-h-56 items-center justify-center text-sm text-muted">No preview is available.</p>
        </div>

        <footer class="flex flex-wrap items-center justify-end gap-2 border-t border-line p-4 sm:px-5">
          <button v-if="file" type="button" class="btn btn-secondary" @click="downloadLocal">Download original</button>
          <a v-else-if="originalUrl" :href="originalUrl" :download="displayName" target="_blank" rel="noopener" class="btn btn-secondary">Download original</a>
          <a v-if="objectUrl && kind === 'image'" :href="objectUrl" target="_blank" rel="noopener" class="btn btn-quiet">Open image in a new tab</a>
          <a v-else-if="objectUrl && kind === 'pdf'" :href="objectUrl" target="_blank" rel="noopener" class="btn btn-quiet">Open PDF in a new tab</a>
          <button type="button" class="btn btn-primary" @click="close">Close</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>
