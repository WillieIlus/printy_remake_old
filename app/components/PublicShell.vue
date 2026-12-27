<script setup lang="ts">
import { ArrowRight } from 'lucide-vue-next'
const auth = useAuth()
const route = useRoute()
const { t } = useLocale()
const returnQuery = computed(() => ({ next: route.fullPath }))
</script>
<template>
  <div class="min-h-screen bg-canvas">
    <header class="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-5 py-5 sm:px-8">
      <NuxtLink to="/" class="flex items-center gap-2.5"><img src="/brand/printy-logo.svg" alt="Printy" class="h-8 w-auto"></NuxtLink>
      <nav class="hidden items-center gap-6 text-xs font-semibold text-muted md:flex">
        <NuxtLink to="/products" class="hover:text-ink">{{ t('nav_services') }}</NuxtLink>
        <NuxtLink to="/quote" class="hover:text-ink">{{ t('nav_calc') }}</NuxtLink>
        <NuxtLink to="/track" class="hover:text-ink">{{ t('nav_track') }}</NuxtLink>
        <NuxtLink to="/about" class="hover:text-ink">{{ t('nav_about') }}</NuxtLink>
        <NuxtLink to="/contact" class="hover:text-ink">{{ t('nav_contact') }}</NuxtLink>
      </nav>
      <div class="flex items-center gap-2">
        <LangToggle />
        <ClientOnly>
          <NuxtLink v-if="auth.user.value" :to="auth.home.value" class="btn btn-primary">{{ t('nav_workspace') }} <ArrowRight :size="14" /></NuxtLink>
          <div v-else class="flex gap-2"><NuxtLink :to="{ path: '/auth/sign-in', query: returnQuery }" class="btn btn-secondary">{{ t('nav_signin') }}</NuxtLink><NuxtLink :to="{ path: '/auth/sign-up', query: returnQuery }" class="btn btn-primary hidden sm:inline-flex">{{ t('nav_signup') }}</NuxtLink></div>
        </ClientOnly>
      </div>
    </header>
    <main class="mx-auto max-w-[1240px] px-5 pb-16 pt-7 sm:px-8"><slot /></main>
    <footer class="border-t border-line bg-[#fffdfa]">
      <div class="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted sm:px-8">
        <p><NuxtLink to="/" class="font-extrabold tracking-[.1em] text-ink">PRINTY</NuxtLink> · Your printing, managed.</p>
        <nav class="flex flex-wrap gap-4" aria-label="Footer"><NuxtLink to="/products">Printing services</NuxtLink><NuxtLink to="/quote">Calculator</NuxtLink><NuxtLink to="/about">About</NuxtLink><NuxtLink to="/contact">Contact</NuxtLink><NuxtLink to="/terms">Terms</NuxtLink><NuxtLink to="/privacy">Privacy</NuxtLink><NuxtLink to="/help">Help</NuxtLink><NuxtLink to="/join/manager">Become a print manager</NuxtLink></nav>
      </div>
    </footer>
  </div>
</template>
