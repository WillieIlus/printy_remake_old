<script setup lang="ts">
const auth = useAuth()
const { locale, setLocale } = useLocale()
function pick(next: 'en' | 'sw') {
  setLocale(next, { persistAccount: !!auth.user.value })
}
</script>
<template>
  <div class="flex items-center gap-1 rounded-full border border-line bg-surface p-1 text-xs font-semibold" role="group" aria-label="Language / Lugha">
    <button type="button" class="rounded-full px-2.5 py-1" :class="locale === 'en' ? 'bg-ink text-white' : 'text-muted'" :aria-pressed="locale === 'en'" @click="pick('en')">EN</button>
    <button type="button" class="rounded-full px-2.5 py-1" :class="locale === 'sw' ? 'bg-ink text-white' : 'text-muted'" :aria-pressed="locale === 'sw'" @click="pick('sw')">SW</button>
  </div>
</template>
