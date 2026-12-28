<script setup lang="ts">
// Your personal Printy link. Friends who use it are attributed to you (see the counts). Attribution only for now: any future referral rewards will be announced before they exist, never promised early.
const auth = useAuth()
const toast = useToast()
const copied = ref(false)
const origin = import.meta.client ? window.location.origin : ''
const link = computed(() => {
  const code = auth.user.value?.referral_code || ''
  return code ? `${origin}/quote?ref=${code}` : ''
})
const waText = computed(() => encodeURIComponent(`I get my printing quoted through Printy: a print manager prices the job, runs production and confirms delivery. Get your own instant price here: ${link.value}`))
async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    toast.show('Referral link copied.')
  } catch {
    toast.show('Copy did not work. Long-press the link to copy it.', 'error')
  }
}
</script>
<template>
  <section class="app-surface p-5" aria-labelledby="referral-title">
    <h2 id="referral-title" class="font-bold text-ink">Share Printy with a friend</h2>
    <p class="mt-1 text-sm leading-6 text-muted">Send your link on WhatsApp. Friends who request a quote or sign up through it are linked to you. We do not promise rewards.</p>
    <div v-if="link" class="mt-3 flex flex-wrap items-center gap-2">
      <code class="max-w-full overflow-x-auto rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink">{{ link }}</code>
      <button type="button" class="btn btn-secondary" @click="copy">{{ copied ? 'Copied' : 'Copy link' }}</button>
      <a class="btn btn-primary" :href="`https://wa.me/?text=${waText}`" target="_blank" rel="noopener">Share on WhatsApp</a>
    </div>
    <dl class="mt-4 flex flex-wrap gap-8 text-sm">
      <div><dt class="mini-label">Quote requests via your link</dt><dd class="mt-1 text-xl font-bold tabular-nums text-ink">{{ auth.user.value?.referral_requests ?? 0 }}</dd></div>
      <div><dt class="mini-label">Friends joined</dt><dd class="mt-1 text-xl font-bold tabular-nums text-ink">{{ auth.user.value?.referral_signups ?? 0 }}</dd></div>
      <div><dt class="mini-label">Joined and requested a quote</dt><dd class="mt-1 text-xl font-bold tabular-nums text-ink">{{ auth.user.value?.referral_active ?? 0 }}</dd></div>
    </dl>
  </section>
</template>
