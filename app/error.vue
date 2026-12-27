<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const is404 = computed(() => props.error?.statusCode === 404)
</script>
<template>
  <div class="grid min-h-screen place-items-center bg-canvas px-4 py-10">
    <main class="app-surface w-full max-w-md p-6 text-center sm:p-8" role="main">
      <p class="text-lg font-bold tracking-tight text-ink">Printy</p>
      <p class="mini-label mt-6">{{ is404 ? 'Page not found' : 'Something went wrong' }}</p>
      <h1 class="mt-2 text-2xl font-bold text-ink">
        {{ is404 ? "This page doesn't exist" : "We couldn't load that page" }}
      </h1>
      <p class="mt-3 text-sm leading-6 text-muted">
        <template v-if="is404">
          The link may be old or mistyped. Your jobs, quotes and payments are safe — head back and pick up where you left off.
        </template>
        <template v-else>
          Please try again. If it keeps happening, your work is still saved; come back in a moment.
        </template>
      </p>
      <div class="mt-6 flex flex-wrap justify-center gap-2">
        <NuxtLink to="/" class="btn btn-primary">Go to Printy home</NuxtLink>
        <NuxtLink to="/track" class="btn btn-secondary">Track your order</NuxtLink>
        <NuxtLink to="/auth/sign-in" class="btn btn-secondary">Sign in</NuxtLink>
      </div>
    </main>
  </div>
</template>
