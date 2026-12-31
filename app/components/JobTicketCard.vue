<script setup lang="ts">
import { ArrowRight, Clock3, MessageCircle } from 'lucide-vue-next'
import {
  customerTicketStages,
  ticketBadges,
  ticketCurrentAction,
  ticketReference,
  type JobTicketRole,
} from '~/utils/jobTicket'

const props = withDefaults(defineProps<{
  payload: any
  role?: JobTicketRole
  to?: string
  unread?: number
  at?: string | null
}>(), {
  role: 'buyer',
  to: '',
  unread: 0,
  at: null,
})

const ticket = computed(() => props.payload?.ticket || props.payload)
const reference = computed(() => ticketReference(props.payload) || String(props.payload?.code || props.payload?.job_code || ''))
const title = computed(() => String(
  props.payload?.title
  || props.payload?.product_label
  || props.payload?.short_title
  || props.payload?.canonical?.spec_summary?.product_type
  || 'Print job',
))
const stages = computed(() => customerTicketStages(ticket.value))
const action = computed(() => ticketCurrentAction(ticket.value, props.role))
const badges = computed(() => ticketBadges(props.payload))
const progress = computed(() => Math.round((stages.value.stages.filter(s => s.state === 'done').length / stages.value.stageCount) * 100))
const currentLabel = computed(() => stages.value.stages.find(s => s.state === 'current')?.label || (stages.value.completed ? 'Completed' : 'Quote'))
const activity = computed(() => props.at || props.payload?.updated_at || ticket.value?.server_now || props.payload?.created_at || null)
</script>

<template>
  <article
    :class="['jt-card app-surface p-4', { 'is-action': action.needsYou, 'is-overdue': badges.overdue }]"
    :data-testid="`ticket-card-${reference}`"
  >
    <span v-if="badges.isNew && !unread" class="new-ribbon">NEW</span>
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <p class="jt-ref">{{ reference }}</p>
        <h3 class="mt-0.5 truncate text-sm font-bold text-ink">{{ title }}</h3>
      </div>
      <span :class="['jt-pill', `tone-${action.tone}`]">{{ currentLabel }}</span>
    </div>

    <div class="jt-progress" role="img" :aria-label="`${progress}% complete`">
      <span :style="{ width: `${progress}%` }" />
    </div>

    <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
      <span :class="action.needsYou ? 'font-semibold text-action' : 'text-muted'">
        {{ action.needsYou ? action.label : action.waitingOn ? `Waiting for ${action.waitingOn}` : action.label }}
      </span>
      <span v-if="activity" class="inline-flex items-center gap-1 text-muted"><Clock3 :size="12" aria-hidden="true" />{{ timeAgo(activity) }}</span>
    </div>

    <div class="mt-3 flex items-center justify-between gap-2">
      <span v-if="unread" class="inline-flex items-center gap-1 text-xs font-bold text-action" :aria-label="`${unread} unread messages`">
        <MessageCircle :size="13" aria-hidden="true" />{{ unread }}
      </span>
      <span v-else />
      <NuxtLink v-if="to" :to="to" :class="['btn', action.needsYou ? 'btn-primary' : 'btn-secondary', 'jt-open']">
        {{ action.needsYou ? 'Take action' : 'Open ticket' }} <ArrowRight :size="14" aria-hidden="true" />
      </NuxtLink>
    </div>
  </article>
</template>

<style scoped>
.jt-card.is-action { border-color: #F2C49F; box-shadow: var(--shadow-paper), inset 3px 0 0 #F07822; }
.jt-card.is-overdue { border-color: #EEC5B8; }
.jt-ref { color: #D64225; font-size: 11px; font-weight: 800; letter-spacing: .08em; }
.jt-pill { display: inline-flex; align-items: center; min-height: 24px; padding: 3px 9px; border: 1px solid #E8E0D5; border-radius: 999px; background: #F6F4EE; color: #77736C; font-size: 10px; font-weight: 700; white-space: nowrap; }
.jt-pill.tone-needs { border-color: #F2C49F; background: #FFF0E5; color: #B85212; }
.jt-pill.tone-overdue { border-color: #EEC5B8; background: #FCE9E7; color: #C94040; }
.jt-pill.tone-done { border-color: rgb(39 148 93 / .25); background: #E7F4EC; color: #27945D; }
.jt-progress { height: 6px; margin-top: 12px; overflow: hidden; border-radius: 999px; background: #E8E0D5; }
.jt-progress > span { display: block; height: 100%; border-radius: inherit; background: #F07822; transition: width 240ms ease; }
.jt-open { min-height: 32px; padding: 5px 12px; font-size: 11px; gap: 5px; }
@media (prefers-reduced-motion: reduce) { .jt-progress > span { transition: none; } }
</style>
