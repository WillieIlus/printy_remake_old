<script setup lang="ts">
import { CheckCircle2, CircleAlert, MessageCircle, Paperclip } from 'lucide-vue-next'
import { ticketTimeline, type JobTicketRole } from '~/utils/jobTicket'

const props = withDefaults(defineProps<{
  payload: any
  role?: JobTicketRole
  limit?: number
}>(), {
  role: 'buyer',
  limit: 60,
})

const items = computed(() => ticketTimeline(props.payload, props.role, 'desc').slice(0, props.limit))
const truncated = computed(() => Boolean(props.payload?.thread_truncated || props.payload?.timeline_truncated))

function actorOf(item: any): string {
  if (item?.is_sender || item?.actor_name === 'You') return 'You'
  const role = String(item?.actor_role || '').toLowerCase()
  if (props.role === 'buyer') {
    if (role.includes('manager') || role.includes('partner') || role.includes('ops')) return 'Your print manager'
    if (role.includes('printer') || role.includes('shop')) return 'Printer'
    return 'Printy'
  }
  return item?.actor_name || 'Printy'
}

function iconOf(item: any) {
  if (item?.type === 'message') return MessageCircle
  if (item?.type === 'artwork' || item?.type === 'file') return Paperclip
  if (/(fail|reject|issue|dispute)/i.test(String(item?.title || ''))) return CircleAlert
  return CheckCircle2
}
</script>

<template>
  <section class="app-surface role-info-card p-5" data-testid="ticket-timeline">
    <div class="flex items-center justify-between gap-2">
      <h2 class="font-bold text-ink">Ticket activity</h2>
      <span class="mini-label">{{ items.length }} events</span>
    </div>
    <ol v-if="items.length" class="jt-timeline mt-3">
      <li v-for="item in items" :key="`${item.type || 'event'}-${item.id ?? item.at}-${item.title}`" class="jt-event">
        <span class="jt-event-icon" aria-hidden="true"><component :is="iconOf(item)" :size="14" /></span>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-ink">
            {{ item.type === 'message' ? (item.body || item.title) : item.title }}
          </p>
          <p class="text-xs text-muted">{{ actorOf(item) }}<template v-if="item.at"> · {{ dateTime(item.at) }}</template></p>
        </div>
      </li>
    </ol>
    <p v-else class="mt-3 text-sm text-muted">No activity yet.</p>
    <p v-if="truncated" class="mt-2 text-xs text-muted">Showing the most recent activity.</p>
  </section>
</template>

<style scoped>
.jt-timeline { list-style: none; margin: 0; padding: 0; }
.jt-event { display: flex; align-items: flex-start; gap: 10px; padding: 9px 0; border-bottom: 1px solid #E8E0D5; }
.jt-event:last-child { border-bottom: 0; }
.jt-event-icon { display: grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 8px; background: #EFEBE4; color: #77736C; }
</style>
