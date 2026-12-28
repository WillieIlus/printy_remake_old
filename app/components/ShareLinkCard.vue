<script setup lang="ts">
// WhatsApp and copy-link share for a link the user already has. The message is written by the caller and never includes private data the user did not choose to share.
const props = defineProps<{ title: string; hint: string; text: string; url: string }>()
const copied = ref(false)
const toast = useToast()
const whatsappUrl = computed(() => `https://wa.me/?text=${encodeURIComponent(`${props.text} ${props.url}`)}`)
async function copy() {
  try {
    await navigator.clipboard.writeText(props.url)
    copied.value = true
    toast.show('Link copied.')
  } catch {
    toast.show('Copy did not work. Long-press the link to copy it.', 'error')
  }
}
</script>
<template>
  <section class="app-surface p-4" aria-label="Share">
    <h3 class="font-bold text-ink">{{ title }}</h3>
    <p class="mt-1 text-sm leading-6 text-muted">{{ hint }}</p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <a class="btn btn-primary" :href="whatsappUrl" target="_blank" rel="noopener">Share on WhatsApp</a>
      <button type="button" class="btn btn-secondary" @click="copy">{{ copied ? 'Copied' : 'Copy link' }}</button>
    </div>
    <p class="mt-2 break-all text-xs text-muted">{{ url }}</p>
  </section>
</template>
