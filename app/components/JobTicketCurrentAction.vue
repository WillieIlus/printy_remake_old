<script setup lang="ts">
import { ArrowRight, CheckCircle2, CircleAlert, Clock3 } from 'lucide-vue-next'
import type { TicketActionProjection } from '~/utils/jobTicket'

const props = withDefaults(defineProps<{
  action: TicketActionProjection
  busy?: boolean
  disabled?: boolean
  ctaLabel?: string
}>(), {
  busy: false,
  disabled: false,
  ctaLabel: '',
})

const emit = defineEmits<{ primary: [] }>()

const kicker = computed(() => ({
  needs: 'Your next action',
  overdue: 'Needs attention',
  waiting: 'Who has the ball',
  done: 'Ticket complete',
}[props.action.tone]))

const waitingText = computed(() => {
  if (props.action.tone === 'done') return 'Everything is complete. No action is needed.'
  if (props.action.waitingOn) return `Waiting for ${props.action.waitingOn}. ${props.action.label}`
  return props.action.label || 'Waiting for the next update.'
})
</script>

<template>
  <section
    :class="['jt-action app-surface p-5', `tone-${action.tone}`]"
    :data-testid="action.needsYou ? 'ticket-action-required' : 'ticket-waiting'"
    aria-live="polite"
  >
    <div class="flex items-start gap-3">
      <span class="jt-action-icon" aria-hidden="true">
        <CheckCircle2 v-if="action.tone === 'done'" :size="19" />
        <CircleAlert v-else-if="action.tone === 'needs' || action.tone === 'overdue'" :size="19" />
        <Clock3 v-else :size="19" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="jt-kicker">{{ kicker }}</p>
        <p class="mt-1 text-sm font-semibold text-ink">{{ action.needsYou ? action.label : waitingText }}</p>
        <button
          v-if="action.needsYou"
          type="button"
          class="btn btn-primary mt-3"
          :disabled="busy || disabled"
          @click="emit('primary')"
        >
          {{ ctaLabel || action.label }} <ArrowRight :size="15" aria-hidden="true" />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.jt-action.tone-needs, .jt-action.tone-overdue { border-color: #F2C49F; }
.jt-action.tone-done { border-color: rgb(39 148 93 / .28); }
.jt-action-icon { display: grid; place-items: center; flex: none; width: 34px; height: 34px; border-radius: 10px; background: #EFEBE4; color: #77736C; }
.tone-needs .jt-action-icon { background: #F07822; color: #fff; }
.tone-overdue .jt-action-icon { background: #C94040; color: #fff; }
.tone-done .jt-action-icon { background: #27945D; color: #fff; }
.jt-kicker { margin: 0; color: #77736C; font-size: 10px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
.tone-needs .jt-kicker, .tone-overdue .jt-kicker { color: #B85212; }
.tone-overdue .jt-kicker { color: #C94040; }
.tone-done .jt-kicker { color: #27945D; }
</style>
