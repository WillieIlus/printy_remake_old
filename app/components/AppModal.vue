<script setup lang="ts">
// The single dialog host: confirmDialog()/showInfoModal() (useModal.ts) fill
// the shared state, this renders it. Escape and backdrop clicks cancel.
const state = useModalState()
const confirmEl = ref<HTMLButtonElement | null>(null)

function close(value: boolean) {
  if (!state.value.open) return
  const resolve = state.value.resolve
  state.value = { ...state.value, open: false, resolve: undefined }
  resolve?.(value)
}

async function confirm() {
  const to = state.value.ctaTo
  close(true)
  if (to) await navigateTo(to)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && state.value.open) close(false)
}

watch(() => state.value.open, async (open) => {
  if (open) await nextTick(() => confirmEl.value?.focus())
})

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>
<template>
  <div v-if="state.open" class="fixed inset-0 z-[70] flex items-center justify-center bg-ink/45 p-4" role="dialog" aria-modal="true" :aria-label="state.title" @click.self="close(false)">
    <div class="app-surface w-full max-w-md p-6 shadow-xl">
      <h2 class="text-lg font-bold text-ink">{{ state.title }}</h2>
      <p v-if="state.message" class="mt-2 whitespace-pre-line text-sm text-copy">{{ state.message }}</p>
      <div class="mt-5 flex flex-wrap justify-end gap-2">
        <button v-if="state.cancelLabel" type="button" class="btn btn-secondary" @click="close(false)">{{ state.cancelLabel }}</button>
        <button ref="confirmEl" type="button" :class="['btn', state.danger ? 'btn-danger' : 'btn-primary']" @click="confirm">{{ state.confirmLabel || 'OK' }}</button>
      </div>
    </div>
  </div>
</template>
