<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue'
import { Check, CircleAlert, Clock3, UserRound, Wifi, WifiOff } from 'lucide-vue-next'
import { dateLabel, jobStatus, timeLabel } from '~/utils/managerDashboard'
import {
  formatTrackerClock,
  formatTrackerStageDuration,
  stageSummary,
  trackerAction,
  trackerNeedsAction,
  trackerOwner,
  trackerStageDuration,
  trackerTiming,
  type TrackerRole,
  type TrackerStage,
} from '~/utils/jobTracker'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  stages?: TrackerStage[]
  /** Existing API projections. They are optional to preserve compact StageList callers. */
  job?: any
  row?: any
  ticket?: any
  role?: TrackerRole
  connection?: string
  /** Reconcile the existing authorized resource after a reconnection. */
  refresh?: (() => unknown) | undefined
  status?: string | { label?: string | null; status?: string | null; tone?: string | null } | null
  currentKey?: string
  compact?: boolean
  showSummary?: boolean
  showAction?: boolean
  title?: string
  subtitle?: string
}>(), {
  stages: () => [],
  job: null,
  row: null,
  ticket: null,
  role: 'buyer',
  connection: undefined,
  refresh: undefined,
  status: null,
  currentKey: '',
  compact: false,
  showSummary: true,
  showAction: true,
  title: '',
  subtitle: '',
})

const attrs = useAttrs()
const rail = ref<HTMLOListElement | null>(null)
const tick = ref(0)
let timer: ReturnType<typeof setInterval> | undefined

const hasProjection = computed(() => Boolean(props.job || props.row || props.ticket))
const ticket = computed(() => props.ticket || props.job?.ticket || props.row?.ticket || props.job?.workflow || props.row?.workflow || null)
const primary = computed(() => props.job && (props.job.ticket || props.job.workflow || props.job.progress)
  ? props.job
  : props.row || props.job)
const rawStages = computed(() => {
  const value = props.stages?.length
    ? props.stages
    : ticket.value?.stages || primary.value?.ticket?.stages || primary.value?.workflow?.stages || []
  return Array.isArray(value) ? value : []
})
const summary = computed(() => stageSummary(rawStages.value, ticket.value, props.currentKey))
const displayStages = computed(() => summary.value.stages.map((stage) => {
  const current = summary.value.current?.key === stage.key && !summary.value.completed && stage.state !== 'done'
  return { ...stage, displayState: current ? (stage.state === 'overdue' ? 'overdue' : 'current') : stage.state }
}))

// Anchor the clock to the server's real time. Local elapsed time only advances
// that projection; it never replaces timestamps with a fresh page-load value.
const clock = ref<{ serverMs: number | null; localMs: number }>({ serverMs: null, localMs: Date.now() })
function resetClock() {
  const value = ticket.value?.server_now || primary.value?.server_now || props.row?.server_now
  const parsed = value ? Date.parse(String(value)) : NaN
  clock.value = { serverMs: Number.isFinite(parsed) ? parsed : null, localMs: Date.now() }
}
watch(() => [props.job, props.row, props.ticket, props.stages], resetClock, { immediate: true })
const nowMs = computed(() => {
  tick.value
  const anchor = clock.value
  return anchor.serverMs !== null
    ? anchor.serverMs + Math.max(0, Date.now() - anchor.localMs)
    : Date.now()
})
const timing = computed(() => trackerTiming(props.job, props.row, ticket.value, {
  nowMs: nowMs.value,
  syncedServerMs: clock.value.serverMs,
  syncedLocalMs: clock.value.localMs,
}))
const action = computed(() => trackerAction(props.job, props.row, props.role))
const needsAction = computed(() => trackerNeedsAction(props.job, props.row, ticket.value, props.role))
const owner = computed(() => {
  const value = trackerOwner(props.job, props.row)
  return value && value !== '—' ? value : ''
})

function statusText(value: unknown): string {
  const text = String(value || '').replace(/[_-]+/g, ' ')
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''
}
const suppliedStatus = computed(() => typeof props.status === 'string'
  ? { label: props.status, status: props.status, tone: '' }
  : props.status || {})
const derivedStatus = computed(() => jobStatus(primary.value))
const statusLabel = computed(() => {
  if (timing.value.completed) return 'Completed'
  if (timing.value.cancelled) return 'Cancelled'
  if (needsAction.value) return 'Needs You'
  if (timing.value.overdue) return 'Overdue'
  if (timing.value.paused) return 'Waiting'
  const derivedLabel = derivedStatus.value.label
  const candidate = String(suppliedStatus.value.label || statusText(suppliedStatus.value.status)
    || (derivedLabel && derivedLabel !== '—' ? derivedLabel : '') || '')
  if (!needsAction.value && /^needs\s*you$/i.test(candidate)) {
    return summary.value.current?.label || 'Waiting'
  }
  return candidate || summary.value.current?.label || 'Waiting'
})
const statusTone = computed(() => {
  if (timing.value.completed) return 'completed'
  if (timing.value.cancelled) return 'cancelled'
  if (needsAction.value) return 'needs'
  if (timing.value.overdue) return 'overdue'
  if (timing.value.paused) return 'waiting'
  const requestedTone = String(suppliedStatus.value.tone || derivedStatus.value.tone || '')
  const usableTone = requestedTone === 'needs' && !needsAction.value ? '' : requestedTone
  if (['needs', 'overdue', 'completed', 'waiting', 'current', 'cancelled'].includes(usableTone)) return usableTone
  const raw = String(suppliedStatus.value.status || suppliedStatus.value.label || requestedTone || '').toLowerCase()
  if (/wait|pending|paused/.test(raw)) return 'waiting'
  if (/complete|closed/.test(raw)) return 'completed'
  if (summary.value.current) return 'current'
  return 'waiting'
})

const actionMessage = computed(() => {
  if (timing.value.completed) return 'No action needed'
  const label = action.value.label
  if (needsAction.value) return label && label !== '—' ? label : 'Your action is needed to continue this job.'
  if (label && label !== '—') return label
  if (timing.value.paused) return props.role === 'buyer' ? 'Waiting on you to continue.' : 'Waiting on the client to continue.'
  if (summary.value.current) return 'In progress'
  return 'Waiting for the next update'
})
const actionTitle = computed(() => {
  if (timing.value.completed) return 'No action needed'
  if (needsAction.value) return 'Action required'
  if (timing.value.overdue) return 'Needs attention'
  if (timing.value.paused) return 'Waiting'
  return 'Next step'
})
const actionTone = computed(() => {
  if (timing.value.completed) return 'completed'
  if (needsAction.value) return 'needs'
  if (timing.value.overdue) return 'overdue'
  if (timing.value.paused) return 'waiting'
  return 'current'
})

const elapsedLabel = computed(() => timing.value.elapsedSource === 'stage'
  ? 'Stage elapsed'
  : timing.value.completed ? 'Total elapsed' : 'Elapsed time')
const elapsedValue = computed(() => timing.value.elapsedSeconds === null
  ? 'Not available'
  : formatTrackerClock(timing.value.elapsedSeconds))
const timingLabel = computed(() => {
  if (timing.value.completed || timing.value.cancelled) return 'Status'
  if (timing.value.overdue) return 'Overdue'
  if (timing.value.paused) return 'Waiting'
  return 'Remaining'
})
const timingValue = computed(() => {
  if (timing.value.completed) return 'Completed'
  if (timing.value.cancelled) return 'Cancelled'
  if (timing.value.overdue) return timing.value.overdueSeconds === null ? 'Overdue' : formatTrackerClock(timing.value.overdueSeconds)
  if (timing.value.paused) return props.role === 'buyer' ? 'Waiting on you' : 'Waiting on client'
  return timing.value.remainingSeconds === null ? 'Not available' : formatTrackerClock(timing.value.remainingSeconds)
})
const dueText = computed(() => timing.value.dueAt ? `Due ${dateLabel(timing.value.dueAt)}` : '')

const showConnection = computed(() => Boolean(props.connection))
const connectionLabel = computed(() => ({
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  connecting: 'Connecting',
}[props.connection || 'connecting'] || 'Connecting'))
const connectionNote = computed(() => {
  if (props.connection === 'live') return ''
  if (props.connection === 'offline') return 'Live updates are offline. Showing the last synced progress.'
  if (props.connection === 'reconnecting') return 'Reconnecting. Showing the last synced progress; polling is active.'
  return 'Connecting to live updates…'
})

function durationFor(stage: TrackerStage) {
  return trackerStageDuration(stage, {
    nowMs: nowMs.value,
    syncedServerMs: clock.value.serverMs,
    syncedLocalMs: clock.value.localMs,
  })
}
function durationTitle(stage: TrackerStage) {
  const at = durationFor(stage)?.at
  return at ? `${timeLabel(at)} · Africa/Nairobi` : undefined
}
function stateClass(stage: TrackerStage & { displayState?: string | null }) {
  return `is-${stage.displayState || stage.state || 'upcoming'}`
}

const progressAria = computed(() => ({
  now: summary.value.doneCount,
  max: Math.max(summary.value.stageCount, 1),
  text: `${summary.value.completedLabel}${summary.value.current ? ` · ${summary.value.current.label} active` : ''}`,
}))

async function scrollActiveIntoView() {
  await nextTick()
  const element = rail.value?.querySelector<HTMLElement>('[aria-current="step"]')
  if (!rail.value || !element || typeof rail.value.scrollTo !== 'function') return
  const left = element.offsetLeft - (rail.value.clientWidth - element.clientWidth) / 2
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  rail.value.scrollTo({ left: Math.max(0, left), behavior: reduced ? 'auto' : 'smooth' })
}
watch(() => summary.value.current?.key, scrollActiveIntoView)
let hasBeenLive = props.connection === 'live'
watch(() => props.connection, (next, previous) => {
  if (next === 'live') {
    // The first live connection is not a reconnection; only reconcile after a
    // connection that was already live has dropped and recovered.
    if ((hasBeenLive || previous === 'offline' || previous === 'reconnecting') && previous && previous !== 'live') {
      try {
        void Promise.resolve(props.refresh?.()).catch(() => { /* retain the last good projection */ })
      } catch { /* a failed refresh must not clear the last good projection */ }
    }
    hasBeenLive = true
  }
}, { immediate: true })

onMounted(() => {
  resetClock()
  timer = setInterval(() => { tick.value += 1 }, 1000)
  void scrollActiveIntoView()
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <section class="stage-tracker" :class="{ 'is-compact': compact }" aria-label="Job progress tracker">
    <div v-if="showSummary && hasProjection" class="tracker-summary">
      <div class="tracker-heading">
        <div class="tracker-title">
          <p class="tracker-kicker">{{ title || 'Live job progress' }}</p>
          <h2>{{ summary.current?.label || (timing.completed ? 'Job complete' : 'Job progress') }}</h2>
          <p v-if="subtitle" class="tracker-subtitle">{{ subtitle }}</p>
        </div>
        <div class="tracker-badges">
          <span :class="['tracker-status', `tone-${statusTone}`]" aria-live="polite">{{ statusLabel }}</span>
          <span v-if="timing.overdue" class="tracker-status tone-overdue">Overdue</span>
          <span v-if="showConnection" :class="['tracker-connection', { 'is-live': connection === 'live' }]">
            <span class="tracker-dot" />{{ connectionLabel }}
          </span>
        </div>
      </div>

      <div class="tracker-metrics">
        <div
          class="tracker-metric tracker-progress-metric"
          :role="summary.stageCount ? 'progressbar' : undefined"
          :aria-valuenow="summary.stageCount ? progressAria.now : undefined"
          aria-valuemin="0"
          :aria-valuemax="summary.stageCount ? progressAria.max : undefined"
          :aria-valuetext="summary.stageCount ? progressAria.text : undefined"
          data-testid="job-progress"
        >
          <span class="metric-label">Overall progress</span>
          <strong data-testid="stage-position">{{ summary.positionLabel }}</strong>
          <span class="metric-detail">{{ summary.completedLabel }}</span>
        </div>
        <div class="tracker-metric">
          <span class="metric-label">{{ elapsedLabel }}</span>
          <strong data-testid="elapsed-time">{{ elapsedValue }}</strong>
          <span class="metric-detail">{{ timing.elapsedSeconds === null ? 'No recorded start time' : timing.elapsedSource === 'stage' ? 'Current stage start' : 'Recorded job timing' }}</span>
          <span v-if="timing.timeWindowPercent !== null" class="time-window">
            <span
              class="time-window-track"
              role="progressbar"
              aria-label="Recorded time window"
              :aria-valuenow="timing.timeWindowPercent"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuetext="`${timing.timeWindowPercent}% of the recorded time window`"
            ><span :style="{ width: `${timing.timeWindowPercent}%` }" /></span>
            <span class="time-window-label">{{ timing.timeWindowPercent }}% of time window</span>
          </span>
        </div>
        <div :class="['tracker-metric', { 'is-overdue': timing.overdue, 'is-waiting': timing.paused }]">
          <span class="metric-label">{{ timingLabel }}</span>
          <strong data-testid="remaining-time">{{ timingValue }}</strong>
          <span v-if="dueText" class="metric-detail">{{ dueText }}</span>
          <span v-else-if="timing.completed || timing.cancelled" class="metric-detail">No countdown</span>
          <span v-else-if="timing.paused" class="metric-detail">Waiting pause from server</span>
          <span v-else-if="timing.overdue" class="metric-detail">Overdue duration unavailable</span>
          <span v-else class="metric-detail">No estimate reported</span>
        </div>
      </div>

      <div v-if="showAction" :class="['tracker-action', `tone-${actionTone}`]">
        <span class="tracker-action-icon" aria-hidden="true">
          <CircleAlert v-if="actionTone === 'needs' || actionTone === 'overdue'" :size="19" />
          <Clock3 v-else :size="19" />
        </span>
        <div class="tracker-action-copy">
          <span class="action-kicker">{{ actionTitle }}</span>
          <p aria-live="polite">{{ actionMessage }}</p>
          <small v-if="owner && !timing.completed && !timing.cancelled"><UserRound :size="14" />{{ owner }}</small>
        </div>
      </div>
    </div>

    <div v-else-if="showConnection" class="tracker-rail-connection">
      <span :class="['tracker-connection', { 'is-live': connection === 'live' }]"><span class="tracker-dot" />{{ connectionLabel }}</span>
    </div>
    <p v-if="showConnection && connectionNote" class="tracker-connection-note" role="status">
      <WifiOff v-if="connection !== 'live'" :size="15" aria-hidden="true" />
      <Wifi v-else :size="15" aria-hidden="true" />
      {{ connectionNote }}
    </p>

    <ol
      v-if="summary.stageCount"
      v-bind="attrs"
      ref="rail"
      class="stage-rail"
      :style="{ '--stage-count': summary.stageCount }"
      aria-label="Job stages"
    >
      <li
        v-for="(stage, index) in displayStages"
        :key="stage.key"
        :class="['stage-item', stateClass(stage)]"
        :aria-current="stage.displayState === 'current' || stage.displayState === 'overdue' ? 'step' : undefined"
      >
        <span class="stage-marker" aria-hidden="true">
          <Check v-if="stage.displayState === 'done'" :size="16" :stroke-width="2.5" />
          <CircleAlert v-else-if="stage.displayState === 'overdue'" :size="16" />
          <span v-else-if="stage.displayState === 'current'" class="stage-current-dot" />
          <span v-else>{{ index + 1 }}</span>
        </span>
        <span class="stage-copy">
          <span class="stage-label">{{ stage.label }}<span v-if="stage.displayState === 'current'" class="sr-only"> (current)</span></span>
          <span v-if="durationFor(stage)" class="stage-time" :title="durationTitle(stage)">
            {{ formatTrackerStageDuration(durationFor(stage)?.seconds) }}{{ stage.displayState === 'current' || stage.displayState === 'overdue' ? ' elapsed' : '' }}
          </span>
        </span>
      </li>
    </ol>
    <p v-else class="tracker-empty">No stage updates available.</p>
    <div v-if="summary.stageCount && (!showSummary || !hasProjection)" class="stage-rail-footer">
      <span>{{ summary.completedLabel }}</span>
      <span v-if="summary.current">Active: {{ summary.current.label }}</span>
    </div>
  </section>
</template>

<style scoped>
.stage-tracker {
  --tracker-orange: #F07822;
  --tracker-charcoal: #17191D;
  --tracker-paper: #F6F4EE;
  --tracker-green: #27945D;
  --tracker-card: #FFFDF8;
  --tracker-line: #E8E0D5;
  --tracker-muted: #77736C;
  --tracker-red: #C94040;
  color: var(--tracker-charcoal);
  min-width: 0;
}
.tracker-summary {
  padding: 20px;
  border: 1px solid var(--tracker-line);
  border-radius: 20px;
  background: var(--tracker-card);
  box-shadow: inset 0 1px 0 #fff, 0 2px 0 rgb(23 25 29 / .035), 0 14px 26px -24px rgb(23 25 29 / .5);
}
.tracker-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.tracker-title { min-width: 0; }
.tracker-kicker { margin: 0; color: var(--tracker-orange); font-size: 10px; font-weight: 800; letter-spacing: .13em; text-transform: uppercase; }
.tracker-title h2 { margin: 6px 0 0; color: var(--tracker-charcoal); font-size: 21px; line-height: 1.15; letter-spacing: -.025em; }
.tracker-subtitle { margin: 6px 0 0; color: var(--tracker-muted); font-size: 12px; line-height: 1.4; }
.tracker-badges { display: flex; align-items: center; justify-content: flex-end; gap: 7px; flex-wrap: wrap; flex: none; }
.tracker-status, .tracker-connection { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 5px 9px; border: 1px solid transparent; border-radius: 999px; font-size: 10px; font-weight: 800; line-height: 1; white-space: nowrap; }
.tracker-status.tone-completed { border-color: rgb(39 148 93 / .25); background: #E7F4EC; color: var(--tracker-green); }
.tracker-status.tone-needs { border-color: rgb(240 120 34 / .3); background: #FFF0E5; color: #B85212; }
.tracker-status.tone-overdue { border-color: rgb(201 64 64 / .25); background: #FCE9E7; color: var(--tracker-red); }
.tracker-status.tone-current { border-color: rgb(240 120 34 / .25); background: #FFF7ED; color: #B85212; }
.tracker-status.tone-waiting, .tracker-status.tone-cancelled { border-color: var(--tracker-line); background: #EFEBE4; color: var(--tracker-muted); }
.tracker-connection { border-color: var(--tracker-line); background: #EFEBE4; color: var(--tracker-muted); font-size: 9px; }
.tracker-connection.is-live { border-color: rgb(39 148 93 / .22); background: #E7F4EC; color: var(--tracker-green); }
.tracker-dot { display: inline-block; flex: none; width: 7px; height: 7px; border-radius: 50%; background: #AAA49B; }
.tracker-connection.is-live .tracker-dot { background: var(--tracker-green); box-shadow: 0 0 0 3px rgb(39 148 93 / .13); }
.tracker-metrics { display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 10px; margin-top: 18px; }
.tracker-metric { display: flex; flex-direction: column; min-width: 0; padding: 13px 14px; border: 1px solid rgb(232 224 213 / .7); border-radius: 16px; background: var(--tracker-paper); box-shadow: inset 0 2px 4px rgb(23 25 29 / .07), inset 0 -1px 0 #fff; }
.tracker-metric.is-overdue { border-color: #EEC5B8; background: #FFF3EE; }
.tracker-metric.is-waiting { background: #F1EEE8; }
.metric-label { color: var(--tracker-muted); font-size: 9px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
.tracker-metric strong { display: block; margin-top: 7px; color: var(--tracker-charcoal); font-size: 20px; line-height: 1.1; letter-spacing: -.035em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.tracker-progress-metric strong { color: var(--tracker-orange); font-size: 19px; }
.tracker-metric.is-overdue strong { color: var(--tracker-red); }
.metric-detail { display: block; margin-top: 6px; color: var(--tracker-muted); font-size: 9px; line-height: 1.35; }
.time-window { display: block; margin-top: 9px; }
.time-window-track { display: block; width: 100%; height: 6px; overflow: hidden; border-radius: 999px; background: #E4DED5; box-shadow: inset 0 1px 2px rgb(23 25 29 / .12), inset 0 -1px 0 #fff; }
.time-window-track > span { display: block; height: 100%; border-radius: inherit; background: var(--tracker-orange); box-shadow: inset 0 1px 0 rgb(255 255 255 / .25); transition: width 300ms ease; }
.time-window-label { display: block; margin-top: 5px; color: var(--tracker-muted); font-size: 9px; font-variant-numeric: tabular-nums; }
.tracker-action { display: flex; align-items: flex-start; gap: 10px; margin-top: 12px; padding: 12px 14px; border: 1px solid var(--tracker-line); border-radius: 16px; background: #F8F5EF; box-shadow: inset 0 1px 0 #fff, 0 4px 10px -10px rgb(23 25 29 / .35); }
.tracker-action.tone-needs { border-color: #F2C49F; background: #FFF7ED; }
.tracker-action.tone-overdue { border-color: #EEC5B8; background: #FFF3EE; }
.tracker-action.tone-completed { border-color: rgb(39 148 93 / .2); background: #F0F8F3; }
.tracker-action-icon { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 10px; background: #ECE7DE; color: var(--tracker-muted); box-shadow: inset 0 1px 0 #fff; }
.tone-needs .tracker-action-icon { background: #F07822; color: #fff; }
.tone-overdue .tracker-action-icon { background: var(--tracker-red); color: #fff; }
.tone-completed .tracker-action-icon { background: var(--tracker-green); color: #fff; }
.tracker-action-copy { min-width: 0; }
.action-kicker { display: block; color: var(--tracker-muted); font-size: 9px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
.tracker-action-copy p { margin: 4px 0 0; color: var(--tracker-charcoal); font-size: 12px; font-weight: 650; line-height: 1.4; }
.tracker-action-copy small { display: flex; align-items: center; gap: 5px; margin-top: 5px; color: var(--tracker-muted); font-size: 10px; }
.tracker-connection-note { display: flex; align-items: center; gap: 7px; margin: 12px 0 0; padding: 9px 12px; border: 1px solid #E5DED5; border-radius: 12px; background: #F1EEE8; color: var(--tracker-muted); font-size: 11px; line-height: 1.4; }
.tracker-rail-connection { display: flex; justify-content: flex-end; margin-bottom: 10px; }
.tracker-empty { margin: 0; padding: 20px; color: var(--tracker-muted); font-size: 12px; text-align: center; }

.stage-rail {
  position: relative; display: grid; grid-template-columns: repeat(var(--stage-count), minmax(0, 1fr)); gap: 0;
  margin: 16px 0 0; padding: 15px 8px 12px; overflow: visible; border: 1px solid rgb(232 224 213 / .75); border-radius: 18px;
  background: var(--tracker-paper); box-shadow: inset 0 2px 5px rgb(23 25 29 / .08), inset 0 -1px 0 #fff; list-style: none;
}
.stage-item { position: relative; display: flex; flex-direction: column; align-items: center; min-width: 0; text-align: center; }
.stage-item::before { content: ''; position: absolute; z-index: 0; top: 15px; right: 0; left: 0; height: 8px; background: #E4DED5; box-shadow: inset 0 1px 2px rgb(23 25 29 / .1); }
.stage-item:first-child::before { left: 50%; }
.stage-item:last-child::before { right: 50%; }
.stage-item.is-done::before { background: var(--tracker-green); }
.stage-item.is-current::before { background: var(--tracker-orange); }
.stage-item.is-overdue::before { background: var(--tracker-red); }
.stage-marker { position: relative; z-index: 1; display: grid; place-items: center; flex: none; width: 32px; height: 32px; border: 2px solid #DDD5CA; border-radius: 50%; background: var(--tracker-card); color: #8A857C; box-shadow: inset 0 1px 0 #fff, 0 2px 4px -2px rgb(23 25 29 / .35); font-size: 10px; font-weight: 800; }
.stage-item.is-done .stage-marker { border-color: var(--tracker-green); background: var(--tracker-green); color: #fff; }
.stage-item.is-current .stage-marker { border-color: var(--tracker-orange); background: #FFF7ED; color: var(--tracker-orange); box-shadow: 0 0 0 5px rgb(240 120 34 / .13), inset 0 1px 0 #fff; animation: tracker-active-pulse 2s ease-in-out infinite; }
.stage-item.is-overdue .stage-marker { border-color: var(--tracker-red); background: #FFF1EF; color: var(--tracker-red); box-shadow: 0 0 0 5px rgb(201 64 64 / .1), inset 0 1px 0 #fff; }
.stage-current-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--tracker-orange); }
.stage-copy { display: block; min-width: 0; margin-top: 8px; }
.stage-label { display: block; color: var(--tracker-muted); font-size: 10px; line-height: 1.25; overflow-wrap: anywhere; }
.stage-item.is-done .stage-label { color: var(--tracker-green); }
.stage-item.is-current .stage-label { color: var(--tracker-charcoal); font-weight: 800; }
.stage-item.is-overdue .stage-label { color: var(--tracker-red); font-weight: 800; }
.stage-time { display: block; margin-top: 4px; color: var(--tracker-muted); font-size: 9px; line-height: 1.2; font-variant-numeric: tabular-nums; white-space: nowrap; }
.stage-rail-footer { display: flex; justify-content: space-between; gap: 10px; margin-top: 9px; color: var(--tracker-muted); font-size: 10px; }
.stage-rail-footer span:last-child { color: var(--tracker-orange); font-weight: 700; }
.is-compact .tracker-summary { padding: 15px; }
.is-compact .tracker-title h2 { font-size: 18px; }
.is-compact .tracker-metrics { grid-template-columns: 1fr 1fr; }
.is-compact .tracker-progress-metric { grid-column: span 2; }

@keyframes tracker-active-pulse { 0%, 100% { box-shadow: 0 0 0 5px rgb(240 120 34 / .13), inset 0 1px 0 #fff; } 50% { box-shadow: 0 0 0 8px rgb(240 120 34 / .18), inset 0 1px 0 #fff; } }

@media (max-width: 767px) {
  .tracker-summary { padding: 15px; border-radius: 18px; }
  .tracker-heading { flex-direction: column; gap: 12px; }
  .tracker-badges { justify-content: flex-start; }
  .tracker-metrics { grid-template-columns: 1fr 1fr; gap: 8px; }
  .tracker-progress-metric { grid-column: span 2; }
  .tracker-metric { padding: 11px 12px; }
  .tracker-metric strong { font-size: 18px; }
  .tracker-progress-metric strong { font-size: 18px; }
  .stage-rail { grid-template-columns: 1fr; padding: 12px; overflow: visible; }
  .stage-item { flex-direction: row; align-items: center; gap: 12px; min-height: 48px; text-align: left; }
  .stage-item::before { top: 0; bottom: 0; left: 15px; right: auto; width: 8px; height: auto; }
  .stage-item:first-child::before { top: 50%; bottom: 0; left: 15px; right: auto; }
  .stage-item:last-child::before { top: 0; bottom: 50%; left: 15px; right: auto; }
  .stage-marker { width: 32px; height: 32px; }
  .stage-copy { display: flex; flex: 1; flex-direction: column; margin-top: 0; }
  .stage-label { font-size: 12px; }
  .stage-time { margin-top: 3px; font-size: 10px; }
  .stage-rail-footer { flex-direction: column; gap: 4px; }
}
@media (max-width: 420px) {
  .tracker-metrics { grid-template-columns: 1fr; }
  .tracker-progress-metric { grid-column: span 1; }
  .tracker-status, .tracker-connection { white-space: normal; }
}
@media (prefers-reduced-motion: reduce) {
  .stage-item.is-current .stage-marker { animation: none; }
  .time-window-track > span { transition: none; }
}
</style>
