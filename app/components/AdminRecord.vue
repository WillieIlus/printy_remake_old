<script setup lang="ts">
import FilePreviewLink from '~/components/FilePreviewLink.vue'
import PreviewableImage from '~/components/PreviewableImage.vue'

// Read-only view of an admin record: shows the plain fields the server returns.
const props = defineProps<{ path: string; back: string }>()
const { data, error, loading, reload } = useResource<any>(() => api(props.path))
const HIDDEN = /snapshot|metadata|message|description|^id$|_id$|^title$/
const fields = computed(() => Object.entries(data.value || {})
  .filter(([k, v]) => !HIDDEN.test(k) && v !== null && v !== '' && typeof v !== 'object')
  .map(([k, v]) => [words(k), typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? dateTime(v) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v]))

const fileGroups = computed(() => {
  const record = data.value || {}
  const groups = [
    { key: 'files', title: 'Files', rows: record.files, quoteAttachment: false },
    { key: 'attachments', title: 'Attachments', rows: record.attachments, quoteAttachment: true },
    { key: 'artwork', title: 'Artwork files', rows: record.artwork?.files, quoteAttachment: true },
    { key: 'quote-files', title: 'Quote files', rows: record.quote?.attachments, quoteAttachment: true },
  ]
  return groups.filter(group => Array.isArray(group.rows) && group.rows.length)
})
const avatar = computed(() => {
  const record = data.value || {}
  const value = record.profile?.avatar || record.profile?.manager_photo || record.avatar
    || record.manager_photo || record.photo_url || ''
  return typeof value === 'string' ? value : value?.url || value?.file_url || ''
})
const avatarName = computed(() => data.value?.name || data.value?.display_name
  || data.value?.public_display_name || 'Profile photo')
</script>
<template>
  <DataState :loading="loading" :error="error" @retry="reload">
    <PageHeader :back="back" :title="data?.reference || data?.name || 'Record'"><StatusBadge :status="data?.status" :label="data?.status_label" /></PageHeader>
    <dl class="app-surface grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
      <div v-for="[label, value] in fields" :key="String(label)"><dt class="mini-label">{{ label }}</dt><dd class="mt-1 break-words text-sm text-ink">{{ value }}</dd></div>
    </dl>
    <section v-if="avatar" class="app-surface mt-5 p-5">
      <h3 class="font-bold text-ink">Profile photo</h3>
      <div class="mt-3 flex items-center gap-4">
        <PreviewableImage class="h-24 w-24 shrink-0" :src="avatar" :name="avatarName" force-image image-class="h-full w-full rounded-full object-cover">
          <template #fallback><span class="flex h-full w-full items-center justify-center rounded-full bg-canvas text-sm text-muted">Photo</span></template>
        </PreviewableImage>
        <p class="text-sm text-muted">Select the photo to view it in Printy or download the original.</p>
      </div>
    </section>
    <section v-for="group in fileGroups" :key="group.key" class="app-surface mt-5 p-5">
      <h3 class="font-bold text-ink">{{ group.title }}</h3>
      <ul class="mt-3 space-y-2 text-sm">
        <li v-for="(file, index) in group.rows" :key="file?.id || index"><FilePreviewLink :file="file" :quote-attachment="group.quoteAttachment" /></li>
      </ul>
    </section>
  </DataState>
</template>
