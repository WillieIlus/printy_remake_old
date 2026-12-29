export const MANAGER_SIX_STAGES = ['quote', 'artwork', 'payment', 'production', 'qc', 'delivery'] as const

export function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** Read the notification total shared by every dashboard/counts/ role. */
export function unreadNotificationCount(payload: any): number | null {
  return finiteNumber(payload?.counts?.unread_notifications)
}

export function stageState(value: unknown): string {
  const state = String(value || '').toLowerCase()
  if (state === 'completed' || state === 'done') return 'done'
  if (state === 'in_progress' || state === 'current') return 'current'
  if (state === 'overdue') return 'overdue'
  return 'upcoming'
}

export function stateLabel(value: unknown): string {
  const state = stageState(value)
  return { done: 'Completed', current: 'In progress', overdue: 'Overdue', upcoming: 'Waiting' }[state] || '—'
}

export function stagesFor(job: any): any[] {
  const stages = job?.ticket?.stages || job?.workflow?.stages
  return Array.isArray(stages) ? stages : []
}

/**
 * The reference rail has six stages and omits Finishing. Finishing is retained
 * in productionSteps(), so this presentation mapping does not drop that state.
 */
export function managerStages(job: any): any[] {
  return stagesFor(job)
    .filter((stage) => MANAGER_SIX_STAGES.includes(stage?.key))
    .map((stage) => ({ ...stage, state: stageState(stage?.state || stage?.status) }))
}

export function progressPercent(...jobs: any[]): number | null {
  for (const job of jobs) {
    const value = finiteNumber(
      job?.ticket?.progress?.percent ?? job?.workflow?.progress?.percent ?? job?.progress?.percent,
    )
    if (value !== null) return Math.max(0, Math.min(100, Math.round(value)))
  }
  return null
}

function attentionState(job: any): boolean | null {
  const explicit = [job?.attention, job?.ticket?.attention].find((value) => typeof value?.needs_you === 'boolean')
  if (explicit) return explicit.needs_you
  if (typeof job?.workflow?.is_action_needed === 'boolean') return job.workflow.is_action_needed

  // Fallback for older API rows: ownership alone is not an action. Require the
  // resolver's concrete next action as well.
  const step = job?.next_step || job?.workflow
  const action = step?.next_action || job?.next_action || job?.ticket?.next_action
  const code = String(action?.key || action?.code || '')
  const mine = step?.is_mine ?? job?.workflow?.is_mine ?? job?.ticket?.owner?.is_mine
  return Boolean(mine && code && code !== 'none')
}

/** The first available server projection is authoritative for this card. */
export function needsYou(...jobs: any[]): boolean {
  for (const job of jobs) {
    const value = attentionState(job)
    if (value !== null) return value
  }
  return false
}

function terminalJob(job: any): boolean {
  return Boolean(
    job?.workflow?.completed
    || job?.workflow?.cancelled
    || job?.ticket?.overdue_level === 'done'
    || job?.ticket?.overdue_level === 'cancelled'
    || ['completed', 'cancelled'].includes(String(job?.status || '').toLowerCase()),
  )
}

export function isOverdue(...jobs: any[]): boolean {
  for (const job of jobs) {
    if (terminalJob(job)) return false
    const ticketLevel = String(job?.ticket?.overdue_level || '').toLowerCase()
    // The ticket applies the API's waiting-on-buyer pause rule. Do not override
    // it with a legacy late flag from another projection.
    if (ticketLevel) return ticketLevel === 'overdue'
    const stepLevel = String(job?.next_step?.overdue_level || job?.workflow?.overdue_level || '').toLowerCase()
    // Older rows may only carry the action-resolver vocabulary, where a passed
    // deadline is "late" rather than the ticket's "overdue".
    if (stepLevel === 'overdue' || stepLevel === 'late') return true
    if (['warn', 'waiting_on_buyer', 'on_track', 'done', 'cancelled'].includes(stepLevel)) return false
    const hasLateMinutes = [
      finiteNumber(job?.lateness_minutes),
      finiteNumber(job?.timing?.lateness_minutes),
      finiteNumber(job?.workflow?.lateness_minutes),
      finiteNumber(job?.workflow?.progress?.late_minutes),
    ].some((value) => (value || 0) > 0)
    return Boolean(
      job?.is_late === true
      || job?.timing?.is_late === true
      || job?.workflow?.is_late === true
      || job?.workflow?.progress?.is_overdue === true
      || (finiteNumber(job?.ticket?.progress?.overdue_seconds) || 0) > 0
      || hasLateMinutes,
    )
  }
  return false
}

function nairobiCalendarDate(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find((item) => item.type === type)?.value || ''
  const calendar = new Date(Date.UTC(Number(part('year')), Number(part('month')) - 1, Number(part('day'))))
  if (Number.isNaN(calendar.getTime())) return new Date(NaN)
  // This UTC date represents the Nairobi calendar day, not an instant.
  calendar.setUTCDate(calendar.getUTCDate() - ((calendar.getUTCDay() + 6) % 7))
  return calendar
}

/** Monday 00:00 in Kenya (UTC+03:00), where the dashboard's week starts. */
export function weekStartNairobi(now = new Date()): Date {
  const calendar = nairobiCalendarDate(now)
  if (Number.isNaN(calendar.getTime())) return new Date(NaN)
  return new Date(`${calendar.toISOString().slice(0, 10)}T00:00:00+03:00`)
}

/**
 * Count the jobs in a role-specific list using the backend's active definition.
 * The counts endpoint chooses a role by account priority, so a multi-role
 * manager must not use its active_jobs value for the selected workspace.
 */
export function activeJobCount(rows: any[] | null | undefined): number | null {
  if (!Array.isArray(rows)) return null
  return rows.filter((row) => !['completed', 'cancelled'].includes(String(row?.status || '').toLowerCase())).length
}

/** Count only jobs with the API's exact completion timestamp. */
export function completedThisWeek(rows: any[] | null | undefined, now = new Date()): number | null {
  if (!Array.isArray(rows)) return null
  if (!rows.length) return 0
  const hasCompletionProjection = rows.some((row) => (
    (row?.workflow && 'completed_at' in row.workflow) || row?.completed_at !== undefined
  ))
  if (!hasCompletionProjection) return null
  const start = weekStartNairobi(now).getTime()
  const end = now.getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  return rows.filter((row) => {
    const value = row?.workflow?.completed_at || row?.completed_at
    const timestamp = value ? Date.parse(value) : NaN
    return Number.isFinite(timestamp) && timestamp >= start && timestamp <= end
  }).length
}

function normKey(value: unknown): string {
  return String(value || '').trim().toLowerCase()
}

function rowIdentity(row: any, index: number): string {
  const key = row?.id ?? row?.public_id ?? row?.reference ?? row?.code ?? row?.job_reference
  return key === undefined || key === null || key === '' ? `row-${index}` : String(key)
}

/** De-duplicate role-scoped job rows so one job can never be counted twice. */
export function uniqueJobRows(rows: any[] | null | undefined): any[] {
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>()
  return rows.filter((row, index) => {
    const key = rowIdentity(row, index)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * A completed job is a job whose backend status is completed. Workflow
 * timestamps are only a fallback for legacy rows with no status at all, so a
 * delivered (but not yet completed) job is never promoted by a stage event.
 */
export function isCompletedJob(row: any): boolean {
  const status = normKey(row?.status)
  if (status) return status === 'completed'
  return Boolean(
    normKey(row?.section) === 'completed'
    || normKey(row?.ticket?.overdue_level) === 'done'
    || row?.workflow?.completed === true
    || row?.workflow?.completed_at
    || row?.completed_at,
  )
}

export function completedJobCount(rows: any[] | null | undefined): number | null {
  if (!Array.isArray(rows)) return null
  return uniqueJobRows(rows).filter((row) => isCompletedJob(row)).length
}

const PRE_PRODUCTION_JOB_STATUSES = new Set(['draft', 'quoted', 'awaiting_payment'])
const PRODUCTION_JOB_STATUSES = new Set(['assigned', 'in_production', 'finishing'])
const PRODUCTION_ASSIGNMENT_STATUSES = new Set(['accepted', 'in_production', 'finishing', 'ready'])

/**
 * In Progress is the backend's own `in_progress` job section: assigned or in
 * production/finishing. Paid-but-not-started, finished ready/delivered,
 * disputed, cancelled, completed and merely-quoted jobs are not in progress.
 */
export function isInProgressJob(row: any): boolean {
  if (!row || isCompletedJob(row)) return false
  const status = normKey(row?.status)
  if (PRE_PRODUCTION_JOB_STATUSES.has(status) || status === 'cancelled' || status === 'disputed') return false
  const section = normKey(row?.section)
  if (section) return section === 'in_progress'
  if (PRODUCTION_JOB_STATUSES.has(status)) return true
  return PRODUCTION_ASSIGNMENT_STATUSES.has(normKey(row?.assignment_status))
}

export function inProgressJobCount(rows: any[] | null | undefined): number | null {
  if (!Array.isArray(rows)) return null
  return uniqueJobRows(rows).filter((row) => isInProgressJob(row)).length
}

export function overdueJobCount(rows: any[] | null | undefined): number | null {
  if (!Array.isArray(rows)) return null
  return uniqueJobRows(rows).filter((row) => isOverdue(row)).length
}

/** Needs You comes from the backend attention aggregate, never a frontend max(). */
export function attentionJobCount(payload: any): number | null {
  return finiteNumber(payload?.jobs)
}

/**
 * Quotes Received counts unique backend quote requests in the manager's
 * scoped partner quote list. Responses/quotations sent by the manager are
 * not additional received requests, and a repeated row is one request.
 */
export function quoteRequestCount(rows: any[] | null | undefined): number | null {
  if (!Array.isArray(rows)) return null
  const keys = new Set<string>()
  rows.forEach((row, index) => {
    const key = row?.id ?? row?.quote_request_id ?? row?.reference ?? row?.code ?? row?.quote_request_reference
    keys.add(key === undefined || key === null || key === '' ? `row-${index}` : String(key))
  })
  return keys.size
}

export interface ManagerSummaryCounts {
  needsYou: number | null
  inProgress: number | null
  quotesReceived: number | null
  completed: number | null
  overdue: number | null
  unreadNotifications: number | null
}

/**
 * Reconcile the six manager summary cards to their authoritative sources:
 * `me/attention/` for job attention, the partner job rows' backend section /
 * status / ticket projections for progress, completion and overdue, the
 * partner quote rows for received requests, and `dashboard/counts/` for the
 * signed-in manager's unread notifications. Unloaded sources stay null.
 */
export function managerSummaryCounts(input: {
  attention?: any
  counts?: any
  jobs?: any[] | null
  quotes?: any[] | null
  jobsLoaded?: boolean
  quotesLoaded?: boolean
}): ManagerSummaryCounts {
  const jobsLoaded = input.jobsLoaded ?? Array.isArray(input.jobs)
  const quotesLoaded = input.quotesLoaded ?? Array.isArray(input.quotes)
  const jobRows = jobsLoaded ? (input.jobs || []) : null
  return {
    needsYou: attentionJobCount(input.attention),
    inProgress: inProgressJobCount(jobRows),
    quotesReceived: quotesLoaded ? quoteRequestCount(input.quotes || []) : null,
    completed: completedJobCount(jobRows),
    overdue: overdueJobCount(jobRows),
    unreadNotifications: unreadNotificationCount(input.counts),
  }
}

export function quantityFor(row: any, quote: any, detail: any): number | null {
  // List rows do not carry the canonical spec. Use the source request's real
  // single-item quantity there; selected details use the canonical job value.
  const candidates = [
    detail?.canonical?.quantity,
    detail?.canonical?.spec_summary?.quantity,
    row?.canonical?.quantity,
    row?.canonical?.spec_summary?.quantity,
    quote?.client_request?.quantity,
  ]
  for (const candidate of candidates) {
    const value = finiteNumber(candidate)
    if (value !== null) return value
  }
  return null
}

export function formatQuantity(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('en-KE')
}

export function productFor(row: any, quote: any, detail: any): string {
  const value = row?.product_label
    || quote?.product
    || detail?.canonical?.spec_summary?.product_type
  if (!value) return '—'
  const label = String(value).replace(/[_-]+/g, ' ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function jobCode(row: any, detail: any, card: any): string {
  const value = row?.code || row?.reference || row?.job_reference
    || detail?.job?.code || detail?.job?.reference || card?.code
  return value ? String(value) : '—'
}

export function dueAt(...jobs: any[]): string | null {
  for (const job of jobs) {
    const value = job?.ticket?.due_at || job?.next_step?.due_at || job?.due?.due_date
      || job?.timing?.due_date || job?.workflow?.due_at || job?.due_at
    if (value) return String(value)
  }
  return null
}

export function serverNow(...jobs: any[]): string | null {
  for (const job of jobs) {
    const value = job?.ticket?.server_now || job?.server_now
    if (value) return String(value)
  }
  return null
}

export function remainingSeconds(...jobs: any[]): number | null {
  for (const job of jobs) {
    const direct = finiteNumber(job?.ticket?.progress?.remaining_seconds)
    if (direct !== null && direct > 0) return direct
    const workflowMinutes = finiteNumber(job?.workflow?.progress?.remaining_minutes)
    if (workflowMinutes !== null) return workflowMinutes * 60
    const timingMinutes = finiteNumber(job?.timing?.time_remaining_minutes)
    if (timingMinutes !== null) return timingMinutes * 60
    if (direct !== null) return direct
    const due = dueAt(job)
    const now = serverNow(job)
    if (due && now) {
      const difference = (Date.parse(due) - Date.parse(now)) / 1000
      if (Number.isFinite(difference)) return Math.round(difference)
    }
  }
  return null
}

export function overdueSeconds(...jobs: any[]): number | null {
  for (const job of jobs) {
    if (terminalJob(job) || !isOverdue(job)) continue
    const candidates = [
      finiteNumber(job?.ticket?.progress?.overdue_seconds),
      finiteNumber(job?.lateness_minutes),
      finiteNumber(job?.timing?.lateness_minutes),
      finiteNumber(job?.workflow?.lateness_minutes),
      finiteNumber(job?.workflow?.progress?.late_minutes),
    ].map((value, index) => index === 0 || value === null ? value : value * 60)
      .filter((value): value is number => value !== null && value > 0)
    if (candidates.length) return Math.max(...candidates)
    const due = dueAt(job)
    const now = serverNow(job)
    if (due && now) {
      const difference = (Date.parse(now) - Date.parse(due)) / 1000
      if (Number.isFinite(difference) && difference > 0) return Math.round(difference)
    }
  }
  return null
}

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(Math.abs(seconds)))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainder = total % 60
  return [hours, minutes, remainder].map((part) => String(part).padStart(2, '0')).join(':')
}

export function formatCompactDuration(seconds: number): string {
  const total = Math.round(Math.abs(seconds))
  if (total >= 86400) return `${Math.floor(total / 86400)}d ${Math.floor((total % 86400) / 3600)}h`
  if (total >= 3600) return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`
  return `${Math.floor(total / 60)}m`
}

export function remainingLabel(...jobs: any[]): string {
  for (const job of jobs) {
    if (job?.workflow?.completed || job?.ticket?.overdue_level === 'done' || String(job?.status || '').toLowerCase() === 'completed') return 'Completed'
    if (terminalJob(job)) return '—'
    if (isOverdue(job)) {
      const late = overdueSeconds(job)
      return late !== null && late > 0 ? `Overdue ${formatCompactDuration(late)}` : 'Overdue'
    }
    const seconds = remainingSeconds(job)
    if (seconds !== null) return seconds < 0 ? `Overdue ${formatCompactDuration(seconds)}` : formatCompactDuration(seconds)
    const due = dueAt(job)
    if (due) return `Due ${dateLabel(due)}`
  }
  return '—'
}

export function remainingClock(...jobs: any[]): string {
  for (const job of jobs) {
    if (isOverdue(job)) {
      const late = overdueSeconds(job)
      return late !== null && late > 0 ? `Overdue ${formatClock(late)}` : 'Overdue'
    }
    const seconds = remainingSeconds(job)
    if (seconds !== null) return seconds < 0 ? `Overdue ${formatClock(seconds)}` : formatClock(seconds)
  }
  return '—'
}

export function timeLabel(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' })
}

export function dateLabel(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' })
}

export function nextAction(card: any, row: any): { code: string; label: string; actor: string; target?: string | null } {
  const action = card?.ticket?.next_action || card?.next_action || row?.next_step?.next_action || row?.next_step || {}
  return {
    code: String(action?.code || action?.key || 'none'),
    label: String(action?.label || action?.waiting_label || '—'),
    actor: String(action?.actor || action?.owner_role || row?.next_step?.owner_role || card?.ticket?.owner?.role || 'none'),
    target: action?.target || null,
  }
}

export function ownerLabel(card: any, row: any): string {
  const value = card?.ticket?.owner?.label || card?.owner?.label || row?.next_step?.waiting_label
    || row?.workflow?.owner?.label || row?.next_step?.owner_role || card?.ticket?.owner?.role
  if (!value) return '—'
  const label = String(value).replace(/[_-]+/g, ' ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function activityItems(
  card: any,
  role: 'manager' | 'buyer' | 'printer' | 'admin' = 'manager',
): any[] {
  if (!Array.isArray(card?.thread)) return []
  // Manager/admin threads retain their server-provided presentation fields.
  // Printer activity is a separate, smaller projection: never spread a raw
  // event here, or body/actor/metadata fields could bypass the row redaction.
  const thread = role === 'printer'
    ? card.thread
      .filter((item: any) => item && typeof item === 'object' && !Array.isArray(item))
      .map((item: any, index: number) => ({
        id: typeof item.id === 'string' || typeof item.id === 'number' ? item.id : `activity-${index}`,
        type: typeof item.type === 'string' ? item.type : 'note',
        at: typeof item.at === 'string' ? item.at : null,
        title: typeof item.title === 'string' ? item.title : '',
        stage: typeof item.stage === 'string' ? item.stage : null,
      }))
    : card.thread
  // The card API already returns one chronological thread; do not re-sort ISO
  // strings with different offsets. Show the latest four, newest first.
  return thread
    .map((item: any, index: number) => ({ ...item, _dashboardIndex: index }))
    .filter((item: any) => item && item.title)
    .slice(-4)
    .reverse()
}

function displayStage(job: any, stage: any, rail = false): any {
  const state = stageState(stage?.state || stage?.status)
  const overdue = state === 'current' && (
    job?.ticket?.overdue_level === 'overdue' || job?.workflow?.overdue_level === 'overdue'
  )
  const displayState = overdue ? 'overdue' : state
  return {
    ...stage,
    // StageList understands done/current/upcoming; the custom production and
    // timeline lists additionally understand overdue.
    state: rail && displayState === 'overdue' ? 'current' : displayState,
    dashboardState: displayState,
    stateLabel: stateLabel(displayState),
  }
}

export function timelineItems(job: any): any[] {
  // This is the reference's four-event timeline. Finishing remains in the
  // separate Production Progress panel rather than being discarded globally.
  return stagesFor(job)
    .filter((stage) => ['payment', 'production', 'qc', 'delivery'].includes(stage?.key))
    .map((stage) => ({
      ...displayStage(job, stage),
      at: stage?.completed_at || stage?.exited_at || stage?.entered_at || stage?.started_at || null,
    }))
}

export function productionSteps(job: any): any[] {
  return stagesFor(job)
    .filter((stage) => ['production', 'finishing', 'qc'].includes(stage?.key))
    .map((stage) => displayStage(job, stage))
}

export function jobStatus(row: any): { label: string; tone: string } {
  if (needsYou(row)) return { label: 'Needs You', tone: 'needs' }
  if (isOverdue(row)) return { label: 'Overdue', tone: 'overdue' }
  const stages = stagesFor(row)
  if (stages.length && stages.every((stage) => stageState(stage?.state || stage?.status) === 'done')) {
    return { label: 'Completed', tone: 'completed' }
  }
  const current = stages.find((stage) => ['current', 'overdue'].includes(stageState(stage?.state || stage?.status)))
  if (current) return { label: String(current.label || current.key || 'In progress'), tone: String(current.key || 'current') }
  const label = row?.section_label || row?.status_label || row?.status || row?.ticket?.current_stage_key
  if (!label) return { label: '—', tone: 'waiting' }
  const text = String(label).replace(/[_-]+/g, ' ')
  const normalized = text.charAt(0).toUpperCase() + text.slice(1)
  return { label: normalized, tone: /completed|closed/.test(text.toLowerCase()) ? 'completed' : 'waiting' }
}

/** View model for one My Jobs list row/detail summary, from backend projections only. */
export function managerJobListItem(row: any): any {
  const status = jobStatus(row)
  const action = nextAction(null, row)
  const currentStage = stagesFor(row).find((stage) => ['current', 'overdue'].includes(stageState(stage?.state || stage?.status)))
  const stageLabel = row?.next_step?.canonical_stage_label
    || currentStage?.label
    || row?.section_label
    || row?.status_label
    || status.label
  return {
    row,
    id: row?.id,
    code: jobCode(row, null, null),
    description: productFor(row, null, null),
    client: String(row?.client_name || ''),
    stageLabel: String(stageLabel || '—').replace(/[_-]+/g, ' '),
    status,
    progress: progressPercent(row),
    needs: needsYou(row),
    overdue: isOverdue(row),
    remaining: remainingLabel(row),
    at: row?.updated_at || row?.created_at || null,
    nextAction: action,
    owner: ownerLabel(null, row),
    due: dueAt(row),
    section: normKey(row?.section),
  }
}
