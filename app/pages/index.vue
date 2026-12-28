<script setup lang="ts">
import { ArrowRight, FileText, History, Layers3, PackageCheck, Scale, ShieldCheck } from 'lucide-vue-next'
const { t } = useLocale()
const steps = [
  ['s1_t', 's1_x', '/quote'],
  ['s2_t', 's2_x', '/buyer/quotes'],
  ['s3_t', 's3_x', '/buyer/quotes'],
  ['s4_t', 's4_x', '/buyer/quotes'],
  ['s5_t', 's5_x', '/buyer/jobs'],
  ['s6_t', 's6_x', '/track'],
] as const
const points = [
  [FileText, 'point1_t', 'point1_x', '/quote'],
  [Layers3, 'point2_t', 'point2_x', '/about'],
  [PackageCheck, 'point3_t', 'point3_x', '/track'],
] as const
const trust = [
  [ShieldCheck, 'trust1_t', 'trust1_x'],
  [Scale, 'trust2_t', 'trust2_x'],
  [History, 'trust3_t', 'trust3_x'],
] as const

// Counts come from the API and are shown only when they are above zero, so the page never shows an empty or invented number.
type PublicStats = { print_managers: number; print_shops: number; jobs_completed: number }
const stats = ref<PublicStats | null>(null)
onMounted(async () => {
  try { stats.value = await api<PublicStats>('public/stats/') } catch { stats.value = null }
})
const counters = computed(() => {
  if (!stats.value) return []
  return ([
    ['stats_jobs', stats.value.jobs_completed],
    ['stats_shops', stats.value.print_shops],
    ['stats_managers', stats.value.print_managers],
  ] as const).filter(([, count]) => Number(count) > 0)
})
</script>
<template>
  <PublicShell>
    <section class="py-10 sm:py-20">
      <p class="kicker">{{ t('hero_kicker') }}</p>
      <h1 class="mt-5 text-[clamp(3rem,7.5vw,6rem)] font-semibold leading-[.98] tracking-[-.03em] text-ink">{{ t('hero_a') }}<br>
        <span class="relative inline-block whitespace-nowrap text-logo">
          {{ t('hero_b') }}
          <svg class="absolute -bottom-3 left-0 h-3 w-full text-logo sm:-bottom-4 sm:h-4" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 8 C 60 3, 140 10, 198 5" stroke="currentColor" stroke-width="4" fill="none" stroke-linecap="round" /></svg>
        </span>
      </h1>
      <p class="mt-8 max-w-[560px] text-base leading-7 text-muted sm:text-lg">{{ t('hero_sub') }}</p>
      <div class="mt-8 flex flex-wrap gap-3">
        <NuxtLink to="/quote" class="btn btn-primary btn-cta">{{ t('cta_price') }} <ArrowRight :size="16" /></NuxtLink>
        <NuxtLink to="/track" class="btn btn-secondary btn-cta">{{ t('cta_track') }}</NuxtLink>
      </div>
      <dl v-if="counters.length" class="mt-8 flex flex-wrap gap-x-8 gap-y-3" aria-label="Printy in numbers">
        <div v-for="[key, count] in counters" :key="key">
          <dt class="text-xs text-muted">{{ t(key) }}</dt>
          <dd class="mt-1 text-xl font-semibold tabular-nums text-ink">{{ Number(count).toLocaleString('en-KE') }}</dd>
        </div>
      </dl>
    </section>
    <section class="grid gap-3 sm:grid-cols-3">
      <NuxtLink v-for="[icon, title, text, to] in points" :key="title" :to="to" class="app-surface p-5"><component :is="icon" :size="18" class="text-action" /><p class="mt-3 font-semibold text-ink">{{ t(title) }}</p><p class="mt-1 text-xs leading-5 text-muted">{{ t(text) }}</p></NuxtLink>
    </section>
    <section class="py-14" aria-labelledby="trust-title">
      <p class="kicker">{{ t('trust_kicker') }}</p>
      <h2 id="trust-title" class="mt-2 text-3xl font-semibold tracking-[-.04em] text-ink">{{ t('trust_title') }}</h2>
      <ul class="mt-7 grid gap-3 sm:grid-cols-3">
        <li v-for="[icon, title, text] in trust" :key="title" class="app-surface p-5"><component :is="icon" :size="18" class="text-action" /><p class="mt-3 font-semibold text-ink">{{ t(title) }}</p><p class="mt-1 text-xs leading-5 text-muted">{{ t(text) }}</p></li>
      </ul>
    </section>
    <section class="py-14">
      <h2 class="text-3xl font-semibold tracking-[-.04em] text-ink">{{ t('steps_title') }}</h2>
      <ol class="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="([title, text, to], index) in steps" :key="title"><NuxtLink :to="to" class="app-surface flex h-full gap-4 p-4"><span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">{{ index + 1 }}</span><div><h3 class="font-semibold text-ink">{{ t(title) }}</h3><p class="mt-1 text-xs leading-5 text-muted">{{ t(text) }}</p></div></NuxtLink></li>
      </ol>
    </section>
    <section class="rounded-2xl bg-ink p-7 text-white sm:flex sm:items-center sm:justify-between sm:gap-5">
      <div><h2 class="text-xl font-semibold">{{ t('join_t') }}</h2><p class="mt-2 text-sm text-white/65">{{ t('join_x') }}</p></div>
      <NuxtLink to="/auth/sign-up" class="btn btn-secondary mt-4 sm:mt-0">{{ t('join_btn') }} <ArrowRight :size="15" /></NuxtLink>
    </section>
  </PublicShell>
</template>
