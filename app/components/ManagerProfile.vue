<script setup lang="ts">
import PreviewableImage from '~/components/PreviewableImage.vue'

const bundle = useResource(() => api('profiles/me/manager-profile/'))
const form = reactive<Record<string, any>>({ displayName: '', bio: '', speciality: '', phone: '', availability: 'available', publicOptIn: false, acceptsNewJobs: true })
watch(bundle.data, (value: any) => { if (value) for (const key of Object.keys(form)) form[key] = value.profile[key] ?? form[key] })
const { busy, run } = useAction()
const photos = computed<any[]>(() => bundle.data.value?.photos || [])
const photoUrl = (photo: any) => photo?.full || photo?.card || photo?.thumb || ''

async function save() {
  const result = await run(() => api('profiles/me/manager-profile/', { method: 'PATCH', body: { ...form } }), 'Profile saved.')
  if (result) bundle.data.value = result
}
</script>
<template>
  <form class="app-surface space-y-3 p-5 lg:col-span-2" @submit.prevent="save">
    <h2 class="font-bold text-ink">Manager profile <StatusBadge :status="bundle.data.value?.profile?.verificationStatus" /></h2>
    <DataState :loading="bundle.loading.value" :error="bundle.error.value" @retry="bundle.reload">
      <section v-if="photos.length" class="mb-4">
        <h3 class="mini-label">Profile and work photos</h3>
        <ul class="mt-2 grid gap-3 sm:grid-cols-2">
          <li v-for="photo in photos" :key="photo.id">
            <PreviewableImage v-if="photoUrl(photo)" class="h-32 w-full" :src="photoUrl(photo)" :name="photo.caption || `${photo.kind || 'Work'} photo`" force-image image-class="h-32 w-full rounded-lg object-cover">
              <template #fallback><span class="flex h-32 w-full items-center justify-center rounded-lg bg-canvas text-sm text-muted">Photo</span></template>
            </PreviewableImage>
            <p class="mt-1 text-xs text-muted">{{ photo.caption || words(photo.kind || 'Work photo') }}</p>
          </li>
        </ul>
      </section>
      <div class="grid gap-3 sm:grid-cols-2">
        <div><label class="label" for="mp-name">Display name</label><input id="mp-name" v-model="form.displayName" class="field"></div>
        <div><label class="label" for="mp-phone">Phone</label><input id="mp-phone" v-model="form.phone" class="field"></div>
        <div class="sm:col-span-2"><label class="label" for="mp-spec">One-line speciality</label><input id="mp-spec" v-model="form.speciality" class="field"></div>
        <div class="sm:col-span-2"><label class="label" for="mp-bio">Bio</label><textarea id="mp-bio" v-model="form.bio" rows="3" class="field" /></div>
        <label class="flex items-center gap-2 text-sm"><input v-model="form.acceptsNewJobs" type="checkbox"> Accepting new jobs</label>
        <label class="flex items-center gap-2 text-sm"><input v-model="form.publicOptIn" type="checkbox"> Show me on the public manager list</label>
      </div>
      <button class="btn btn-primary mt-3" :disabled="busy">Save profile</button>
    </DataState>
  </form>
</template>
