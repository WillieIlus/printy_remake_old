<script setup lang="ts">
// Imported by name: resolveComponent() inside a template expression returns plain text here,
// and the browser gets a <nuxtlink> tag that does nothing when clicked.
import { NuxtLink } from '#components'
export type Row = {
  id: string | number
  to?: string
  title: string
  meta?: string
  status?: string
  label?: string
  amount?: string
  flag?: boolean
  /** True only for an unread request whose first quote has not been sent. */
  isNew?: boolean
  /** Creation/update time used for the relative age, never a fabricated date. */
  at?: string | null
}
defineProps<{ rows: Row[] }>()
const { formatRelative } = useRelativeTime()
</script>
<template>
  <ul class="divide-y divide-[#eee9e2]">
    <li v-for="row in rows" :key="row.id" class="relative">
      <span v-if="row.isNew" class="absolute left-0 top-0 z-10 rounded-br-lg bg-action px-2.5 py-1 text-[10px] font-extrabold tracking-[.12em] text-white" aria-label="New request">NEW</span>
      <component :is="row.to ? NuxtLink : 'div'" :to="row.to" :class="['block px-5 py-4', row.to ? 'hover:bg-[#faf8f3]' : '', row.isNew ? 'pt-7' : '']">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-[180px] flex-1">
            <p class="flex items-center gap-2 text-sm font-semibold text-ink"><span v-if="row.flag" class="h-2 w-2 shrink-0 rounded-full bg-action" title="Needs your attention" />{{ row.title }}</p>
            <p v-if="row.meta" class="mt-1 text-xs text-muted">{{ row.meta }}</p>
          </div>
          <span v-if="row.amount" class="text-sm font-semibold tabular-nums text-ink">{{ row.amount }}</span>
          <slot name="actions" :row="row" />
        </div>
        <footer class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#eee9e2] pt-2.5">
          <time v-if="row.at" :datetime="row.at" class="text-[11px] text-muted">{{ dateTime(row.at) }} ({{ formatRelative(row.at) }})</time>
          <span v-else class="text-[11px] text-muted">—</span>
          <StatusBadge :status="row.status" :label="row.label" />
        </footer>
      </component>
    </li>
  </ul>
</template>
