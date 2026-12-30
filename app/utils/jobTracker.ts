import {
  dueAt,
  foldCustomerStages,
  finiteNumber,
  formatClock,
  formatCompactDuration,
  isOverdue,
  nextAction,
  needsYou,
  ownerLabel,
  overdueSeconds as serverOverdueSeconds,
  remainingSeconds as serverRemainingSeconds,
  serverNow,
} from './managerDashboard'

export type TrackerRole = 'buyer' | 'manager' | 'printer' | 'admin' | 'public'
export type TrackerStageState = 'done' | 'current' | 'overdue' | 'upcoming'

export interface TrackerStage {
  key: string
  label: string
  state?: string | null
  status?: string | null
  is_current?: boolean | null
  is_done?: boolean | null
  entered_at?: string | null
  exited_at?: string | null
  started_at?: string | null
  completed_at?: string | null
  duration_seconds?: number | null
  [key: string]: any
}

export interface TrackerClock {
  /** The effective server time, advanced locally between server projections. */
  nowMs: number
  /** The server timestamp at which the current projection was received. */
  syncedServerMs?: number | null
  /** The browser timestamp at which the current projection was received. */
  syncedLocalMs?: number
}

export interface StageSummary {
  stages: TrackerStage[]
  current: TrackerStage | null
  currentIndex: number
  doneCount: number
  stageCount: number
  stageIndex: number
  completed: boolean
  positionLabel: string
  completedLabel: string
}

function timeMs(value: unknown): number | null {
  if (!value) return null
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? parsed : null
}

function primaryProjection(job: any, row: any): any {
  // A card and its list row can arrive separately. Prefer the projection that
  // actually carries a ticket/workflow instead of letting an older row mask it.
  if (job && (job.ticket || job.workflow || job.progress)) return job
  return row || job || null
}

function ticketProjection(job: any, row: any, ticket: any): any {
  return ticket || job?.ticket || row?.ticket || job?.workflow || row?.workflow || null
}

/** Read both the ticket vocabulary and the older workflow/status vocabulary. */
export function trackerStageState(stage: Partial<TrackerStage> | null | undefined): TrackerStageState {
  if (!stage) return 'upcoming'
  const raw = String(stage.state || stage.status || '').toLowerCase()
  if (raw === 'done' || raw === 'complete' || raw === 'completed' || stage.is_done === true) return 'done'
  if (raw === 'overdue') return 'overdue'
  if (raw === 'current' || raw === 'active' || raw === 'in_progress' || stage.is_current === true) return 'current'
  return 'upcoming'
}

export function normalizeTrackerStages(stages: TrackerStage[] | null | undefined): TrackerStage[] {
  // Customer rail: exactly five stages. Internal finishing/QC workflow steps
  // fold into Production (kept as overlays); server ticket stages already
  // arrive as the five and pass through in canonical order.
  return foldCustomerStages(Array.isArray(stages) ? stages : [])
    .map((stage: TrackerStage) => ({
      ...stage,
      state: trackerStageState(stage),
    }))
}

/**
 * Describe position without turning an active stage into a guessed percentage.
 * The rail keeps the server's order and never adds or removes canonical stages.
 */
export function stageSummary(
  input: TrackerStage[] | null | undefined,
  ticket?: any,
  currentKey = '',
): StageSummary {
  const stages = normalizeTrackerStages(input)
  const rawKey = currentKey || ticket?.current_stage_key || ''
  const key = rawKey === 'finishing' || rawKey === 'qc' ? 'production' : rawKey
  let currentIndex = stages.findIndex((stage) => stage.state === 'current' || stage.state === 'overdue')
  if (currentIndex < 0 && key) {
    currentIndex = stages.findIndex((stage) => stage.key === key && stage.state !== 'done')
  }
  const current = currentIndex >= 0 ? stages[currentIndex] : null
  const doneCount = stages.filter((stage) => stage.state === 'done').length
  const stageCount = stages.length
  const completed = stageCount > 0 && doneCount === stageCount
  const stageIndex = completed ? stageCount : currentIndex >= 0 ? currentIndex + 1 : 0
  const positionLabel = !stageCount
    ? 'No stages reported'
    : completed
      ? `All ${stageCount} stages complete`
      : current
        ? `Stage ${stageIndex} of ${stageCount}`
        : `${doneCount} of ${stageCount} stages complete`
  return {
    stages,
    current: current || null,
    currentIndex,
    doneCount,
    stageCount,
    stageIndex,
    completed,
    positionLabel,
    completedLabel: `${doneCount} of ${stageCount} stages complete`,
  }
}

function localSeconds(clock: TrackerClock): number {
  const anchor = clock.syncedServerMs ?? clock.syncedLocalMs ?? clock.nowMs
  return Math.max(0, Math.floor((clock.nowMs - anchor) / 1000))
}

/** Real duration for one stage, or null when the API did not record one. */
export function trackerStageDuration(stage: TrackerStage, clock: TrackerClock): { seconds: number; at: string | null } | null {
  const state = trackerStageState(stage)
  if (state === 'upcoming') return null
  const entered = timeMs(stage.entered_at || stage.started_at)
  const exited = timeMs(stage.exited_at || stage.completed_at)
  if (state === 'done') {
    const recorded = finiteNumber(stage.duration_seconds)
    if (recorded !== null && recorded >= 0) return { seconds: Math.round(recorded), at: stage.exited_at || stage.completed_at || null }
    if (entered !== null && exited !== null && exited >= entered) {
      return { seconds: Math.floor((exited - entered) / 1000), at: stage.exited_at || stage.completed_at || null }
    }
    return null
  }
  if (entered !== null) {
    return { seconds: Math.max(0, Math.floor((clock.nowMs - entered) / 1000)), at: stage.entered_at || stage.started_at || null }
  }
  const recorded = finiteNumber(stage.duration_seconds)
  if (recorded !== null && recorded >= 0) return { seconds: Math.round(recorded + localSeconds(clock)), at: null }
  return null
}

/**
 * Advance only real server durations/deadlines. In particular, a missing
 * estimate stays missing; a due date never becomes a fabricated estimate when
 * there is no clock from which to calculate it.
 */
export function trackerTiming(job: any, row: any, ticketInput: any, clock: TrackerClock) {
  const primary = primaryProjection(job, row)
  const ticket = ticketProjection(job, row, ticketInput)
  const progress = ticket?.progress || primary?.progress || {}
  const rawSourceStages = ticket?.stages || primary?.ticket?.stages || primary?.workflow?.stages || row?.ticket?.stages || row?.workflow?.stages || []
  const sourceStages = Array.isArray(rawSourceStages) ? rawSourceStages : []
  const summary = stageSummary(sourceStages, ticket)
  const level = String(ticket?.overdue_level || primary?.ticket?.overdue_level || primary?.overdue_level || primary?.next_step?.overdue_level || '')
  const status = String(primary?.status || row?.status || ticket?.status || '').toLowerCase()
  const completed = summary.completed || level === 'done' || ['completed', 'closed'].includes(status)
  const cancelled = level === 'cancelled' || status === 'cancelled'
  const paused = level === 'waiting_on_buyer' || progress.paused === true
  const serverNowMs = timeMs(ticket?.server_now || primary?.server_now || row?.server_now || serverNow(job, row))
  const dueMs = timeMs(ticket?.due_at || job?.due_at || row?.due_at || dueAt(job, row) || ticket?.due?.due_date || row?.due?.due_date)
  const startedMs = timeMs(ticket?.started_at || primary?.started_at || row?.started_at || primary?.workflow?.started_at || row?.workflow?.started_at)
  const directRemaining = finiteNumber(progress.remaining_seconds)
  const directElapsed = finiteNumber(progress.elapsed_seconds) ?? finiteNumber(ticket?.elapsed_seconds)
  // A due date alone is not an estimate. Stage-only tickets (notably before
  // payment) must not acquire a countdown merely because server_now exists.
  const hasDueClock = dueMs !== null && (
    progress.mode === 'time'
    || directRemaining !== null
    || (progress.mode !== 'stage' && startedMs !== null && dueMs > startedMs)
    || (!progress.mode && serverNowMs !== null)
  )
  const serverOverdue = !completed && !cancelled && isOverdue(primary)
  const dueCrossed = dueMs !== null && clock.nowMs > dueMs && hasDueClock
  const overdue = !completed && !cancelled && !paused && (serverOverdue || dueCrossed)
  const elapsedSinceSync = localSeconds(clock)

  const directOverdue = finiteNumber(progress.overdue_seconds) ?? finiteNumber(ticket?.overdue_seconds)
  const legacyOverdue = serverOverdue ? serverOverdueSeconds(primary) : null
  let overdueDuration: number | null = null
  if (overdue) {
    if (dueCrossed) overdueDuration = Math.max(0, Math.floor((clock.nowMs - (dueMs as number)) / 1000))
    else if (directOverdue !== null && directOverdue > 0) overdueDuration = Math.round(directOverdue + elapsedSinceSync)
    else if (legacyOverdue !== null && legacyOverdue > 0) overdueDuration = Math.round(legacyOverdue + elapsedSinceSync)
  }

  let remaining: number | null = null
  if (!completed && !cancelled && !paused && !overdue) {
    let value: number | null = null
    if (dueMs !== null && hasDueClock) value = Math.floor((dueMs - clock.nowMs) / 1000)
    if (value === null && directRemaining !== null) value = directRemaining - elapsedSinceSync
    if (value === null && progress.mode !== 'stage') {
      const legacy = serverRemainingSeconds(primary)
      if (legacy !== null) value = legacy - elapsedSinceSync
    }
    if (value !== null && value >= 0) remaining = Math.max(0, Math.round(value))
  }

  const currentEntered = timeMs(summary.current?.entered_at || summary.current?.started_at)
  const lastFinished = [...sourceStages].reverse().find((stage) => trackerStageState(stage) === 'done')
  const completedAt = timeMs(primary?.completed_at || ticket?.completed_at || lastFinished?.exited_at || lastFinished?.completed_at)
  const endMs = completed ? completedAt : clock.nowMs
  let elapsed: number | null = null
  let elapsedSource: 'job' | 'server' | 'stage' | 'unavailable' = 'unavailable'
  if (startedMs !== null && endMs !== null && endMs >= startedMs) {
    elapsed = Math.floor((endMs - startedMs) / 1000)
    elapsedSource = 'job'
  } else if (directElapsed !== null && directElapsed >= 0) {
    elapsed = Math.round(directElapsed + (completed ? 0 : elapsedSinceSync))
    elapsedSource = 'server'
  } else if (!completed && currentEntered !== null && clock.nowMs >= currentEntered) {
    elapsed = Math.floor((clock.nowMs - currentEntered) / 1000)
    elapsedSource = 'stage'
  } else if (!completed && startedMs !== null && clock.nowMs >= startedMs) {
    elapsed = Math.floor((clock.nowMs - startedMs) / 1000)
    elapsedSource = 'job'
  }

  let timeWindowPercent: number | null = null
  if (!completed && !cancelled && progress.mode === 'time' && startedMs !== null && dueMs !== null && dueMs > startedMs) {
    timeWindowPercent = Math.max(0, Math.min(100, Math.round(((clock.nowMs - startedMs) / (dueMs - startedMs)) * 100)))
  }

  return {
    completed,
    cancelled,
    paused,
    overdue,
    elapsedSeconds: elapsed,
    elapsedSource,
    timeWindowPercent,
    remainingSeconds: remaining,
    overdueSeconds: overdueDuration,
    dueAt: dueMs !== null ? String(ticket?.due_at || job?.due_at || row?.due_at || dueAt(job, row) || ticket?.due?.due_date || row?.due?.due_date) : null,
    waitingSince: ticket?.waiting_since || primary?.waiting_since || row?.waiting_since || null,
  }
}

function roleActors(role: TrackerRole): string[] {
  if (role === 'buyer') return ['buyer', 'client', 'customer']
  if (role === 'manager') return ['manager', 'partner']
  if (role === 'printer') return ['printer', 'shop', 'production']
  if (role === 'admin') return ['admin', 'super_admin']
  return []
}

/** Use the existing action resolver, with the printer's older action shape as fallback. */
export function trackerAction(job: any, row: any, role: TrackerRole) {
  const resolved = nextAction(job, row)
  const printer = role === 'printer' ? row?.printer_action || job?.printer_action : null
  let action = { ...resolved }
  if (printer?.action && printer.action !== 'none' && (role === 'printer' || action.code === 'none')) {
    action = { code: String(printer.action), label: String(printer.label || '—'), actor: 'printer', target: null }
  }
  const ticket = ticketProjection(job, row, null)
  const attention = ticket?.attention || job?.attention || row?.attention
  const reason = attention?.needs_you ? attention.reasons?.[0] : null
  if (role !== 'public' && reason && (action.code === 'none' || (attention.primary_code && action.code !== attention.primary_code))) {
    // Attention reasons are already scoped to the viewer by the backend. Use
    // the same action label instead of displaying a contradictory waiting note.
    action = {
      code: String(reason.code || attention.primary_code || action.code),
      label: String(reason.label || action.label),
      actor: String(reason.actor || reason.owner_role || role),
      target: reason.target || action.target,
    }
  }
  if (action.label === '—') {
    const fallback = job?.next_step?.headline || row?.next_step?.headline || job?.stage_note || row?.stage_note
    if (fallback) action.label = String(fallback)
  }
  return action
}

/** Respect the server's viewer-specific attention flag and role ownership. */
export function trackerNeedsAction(job: any, row: any, ticketInput: any, role: TrackerRole): boolean {
  if (role === 'public') return false
  const ticket = ticketProjection(job, row, ticketInput)
  const explicit = [job?.attention, ticket?.attention, row?.attention]
    .find((value) => typeof value?.needs_you === 'boolean')
  const primary = primaryProjection(job, row)
  const needed = explicit ? explicit.needs_you : needsYou(primary)
  if (!needed) return false
  const action = trackerAction(job, row, role)
  const actor = String(action.actor || '').toLowerCase()
  // Do not call another role's action "Needs you" when projections disagree.
  // A missing actor is allowed because the server attention flag is already
  // viewer-specific and some older actions do not include an actor.
  if (action.code !== 'none' && actor && actor !== 'none' && !roleActors(role).includes(actor)) return false
  return true
}

export function trackerOwner(job: any, row: any): string {
  // Keep the existing owner resolver as the single presentation mapping.
  return ownerLabel(job, row)
}

export function formatTrackerClock(seconds: number): string {
  return formatClock(seconds)
}

export function formatTrackerStageDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return ''
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))}s`
  return formatCompactDuration(seconds)
}
