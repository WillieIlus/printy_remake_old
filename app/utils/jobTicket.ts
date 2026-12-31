/**
 * Canonical Job Ticket presentation boundary.
 *
 * Reads the server's five-stage ticket projection (`GET /api/tickets/<ref>/`)
 * and existing role-projected payloads. It never invents backend fields,
 * transitions, permissions, or read state. Legacy QR references and the older
 * seven-stage `ticket.stages` / `workflow.stages` shapes are adapted defensively
 * so bookmarked links and unmigrated deployments keep working honestly.
 */

export const JOB_TICKET_STAGES = [
  { key: 'quote', label: 'Quote' },
  { key: 'payment', label: 'Payment' },
  { key: 'artwork', label: 'Artwork' },
  { key: 'production', label: 'Production' },
  { key: 'delivery', label: 'Delivery' },
] as const

export type JobTicketStageKey = (typeof JOB_TICKET_STAGES)[number]['key']
export type JobTicketRole = 'buyer' | 'manager' | 'printer' | 'admin' | 'public'
export type JobTicketStageState = 'done' | 'current' | 'upcoming'

export interface JobTicketStage {
  key: string
  label: string
  state: JobTicketStageState
  entered_at?: string | null
  exited_at?: string | null
  duration_seconds?: number | null
  [key: string]: any
}

const CUSTOMER_KEYS: readonly JobTicketStageKey[] = JOB_TICKET_STAGES.map(stage => stage.key)
const STAGE_LABELS: Record<JobTicketStageKey, string> = {
  quote: 'Quote',
  payment: 'Payment',
  artwork: 'Artwork',
  production: 'Production',
  delivery: 'Delivery',
}

/** Internal 7-stage members rolled up into each customer-facing stage. */
const CUSTOMER_MEMBERS: Record<JobTicketStageKey, readonly string[]> = {
  quote: ['quote'],
  payment: ['payment'],
  artwork: ['artwork'],
  production: ['production', 'finishing', 'qc'],
  delivery: ['delivery'],
}

/** Old five-milestone and seven-stage keys mapped to the canonical five. */
const LEGACY_STAGE_TO_CUSTOMER: Record<string, JobTicketStageKey> = {
  quote: 'quote',
  quote_accepted: 'quote',
  payment: 'payment',
  artwork: 'artwork',
  artwork_approval: 'artwork',
  production: 'production',
  finishing: 'production',
  qc: 'production',
  delivery: 'delivery',
}

const REFERENCE_PATTERN = /^(?:JT|QR)-(?:\d+-)?\d+$/i

function stateOf(value: unknown): JobTicketStageState {
  const raw = String(value || '').toLowerCase()
  if (raw === 'done' || raw === 'complete' || raw === 'completed') return 'done'
  if (raw === 'current' || raw === 'active' || raw === 'in_progress' || raw === 'overdue') return 'current'
  return 'upcoming'
}

function normalizeState(value: unknown): string {
  const raw = String(value || '').toLowerCase()
  if (raw === 'done' || raw === 'complete' || raw === 'completed') return 'done'
  if (raw === 'overdue') return 'overdue'
  if (raw === 'current' || raw === 'active' || raw === 'in_progress') return 'current'
  return 'upcoming'
}

/** True for canonical JT and legacy QR ticket references (not MJ job codes). */
export function isTicketReference(value?: unknown): boolean {
  return REFERENCE_PATTERN.test(String(value || '').trim())
}

export function isLegacyTicketReference(value?: unknown): boolean {
  return /^QR-/i.test(String(value || '').trim())
}

/**
 * The canonical JT reference from a ticket payload. Never derives a JT value
 * from a QR string in the browser: the backend owns the canonical identity.
 */
export function ticketReference(payload: any): string {
  const candidates = [
    payload?.ticket_reference,
    payload?.reference,
    payload?.ticket_id,
    payload?.quote?.code,
    payload?.quote?.ticket_reference,
    payload?.quote?.request_reference,
    payload?.card?.code,
    payload?.card?.ticket_reference,
  ]
  for (const candidate of candidates) {
    const value = String(candidate || '').trim()
    if (value && !/^\d+$/.test(value)) return value
  }
  return ''
}

/** Every known legacy QR alias for this ticket, from the server projection. */
export function legacyTicketReferences(payload: any): string[] {
  const values = [
    ...(Array.isArray(payload?.legacy_references) ? payload.legacy_references : []),
    payload?.quote?.code,
    payload?.quote?.legacy_reference,
    payload?.card?.code,
    payload?.card?.from_quote_ref,
  ]
  return [...new Set(values.map(value => String(value || '').trim()).filter(isLegacyTicketReference))]
}

export interface CustomerStagesProjection {
  stages: JobTicketStage[]
  currentKey: JobTicketStageKey
  currentIndex: number
  stageCount: number
  completed: boolean
  overlays: { finishing?: any; qc?: any }
}

/**
 * Return exactly the five customer-facing stages in canonical order.
 * When the backend already sends five stages, its state/timestamps win.
 * Older seven-stage or five-milestone payloads fold finishing/QC into
 * Production without turning internal substeps into customer stages.
 */
export function customerTicketStages(ticket: any): CustomerStagesProjection {
  const raw: any[] = Array.isArray(ticket?.stages) ? ticket.stages : []
  const byKey = new Map<string, any>()
  const membersByCustomer = new Map<JobTicketStageKey, any[]>()
  for (const stage of raw) {
    if (!stage || typeof stage !== 'object' || !stage.key) continue
    const rawKey = String(stage.key)
    byKey.set(rawKey, stage)
    const customerKey = LEGACY_STAGE_TO_CUSTOMER[rawKey]
      || (CUSTOMER_MEMBERS[rawKey as JobTicketStageKey] ? rawKey as JobTicketStageKey : null)
    if (!customerKey) continue
    const bucket = membersByCustomer.get(customerKey) || []
    bucket.push(stage)
    membersByCustomer.set(customerKey, bucket)
  }

  const overlays = ticket?.overlays && typeof ticket.overlays === 'object'
    ? { finishing: ticket.overlays.finishing, qc: ticket.overlays.qc }
    : { finishing: byKey.get('finishing'), qc: byKey.get('qc') }

  const stages: JobTicketStage[] = CUSTOMER_KEYS.map((key) => {
    const members = membersByCustomer.get(key as JobTicketStageKey) || []
    if (!members.length) {
      return { key, label: STAGE_LABELS[key], state: 'upcoming', entered_at: null, exited_at: null, duration_seconds: null }
    }
    const states = members.map(member => normalizeState(member.state ?? member.status))
    const state: JobTicketStageState = states.every(s => s === 'done')
      ? 'done'
      : states.includes('current')
        ? 'current'
        : states.includes('done')
          ? 'current' // out-of-order truth: payment done while artwork pending
          : 'upcoming'
    const entered = members.map(m => m.entered_at || m.started_at).filter(Boolean).sort()
    const exited = members.map(m => m.exited_at || m.completed_at).filter(Boolean).sort()
    const enteredAt = entered[0] || null
    const exitedAt = state === 'done' ? (exited.at(-1) || null) : null
    const seconds = enteredAt && exitedAt
      ? Math.max(0, Math.floor((Date.parse(exitedAt) - Date.parse(enteredAt)) / 1000))
      : null
    return {
      key,
      label: STAGE_LABELS[key],
      state,
      entered_at: enteredAt,
      exited_at: exitedAt,
      duration_seconds: Number.isFinite(seconds) ? seconds : null,
    }
  })

  const current = stages.find(stage => stage.state === 'current')
  const mapped = LEGACY_STAGE_TO_CUSTOMER[String(ticket?.current_stage_key || '')]
  const currentKey = current?.key as JobTicketStageKey || mapped || 'quote'
  const currentIndex = CUSTOMER_KEYS.indexOf(currentKey)
  return {
    stages,
    currentKey,
    currentIndex: currentIndex >= 0 ? currentIndex : 0,
    stageCount: stages.length,
    completed: stages.every(stage => stage.state === 'done'),
    overlays,
  }
}

export interface TicketActionProjection {
  needsYou: boolean
  code: string
  label: string
  actor: string
  waitingOn: string
  tone: 'needs' | 'waiting' | 'done' | 'overdue'
}

/**
 * Role-aware "who has the ball" summary. Server attention/owner is
 * authoritative; nothing is inferred from a button click or local status.
 */
export function ticketCurrentAction(ticket: any, role: JobTicketRole = 'buyer'): TicketActionProjection {
  const stages = customerTicketStages(ticket)
  const attention = ticket?.attention
  const next = ticket?.next_action || {}
  const owner = ticket?.owner || {}
  const label = String(next.label || '').trim()
  const attentionReason = attention?.needs_you && Array.isArray(attention.reasons)
    ? attention.reasons[0]
    : null
  const needsYou = role !== 'public' && (typeof attention?.needs_you === 'boolean'
    ? attention.needs_you
    : Boolean(owner.is_mine))
  const actor = String(attentionReason?.actor || next.actor || owner.role || 'none')
  const waitingOn = owner.label && owner.label !== 'You' && owner.label !== 'No one'
    ? owner.label
    : ''
  const tone: TicketActionProjection['tone'] = stages.completed || ticket?.overdue_level === 'done'
    ? 'done'
    : ticket?.overdue_level === 'overdue'
      ? 'overdue'
      : needsYou
        ? 'needs'
        : 'waiting'

  return {
    needsYou,
    code: String(next.code || next.key || 'none'),
    label: String(attentionReason?.label || label || (stages.completed ? 'Ticket completed' : 'Waiting for the next update')),
    actor,
    waitingOn,
    tone,
  }
}

/** Display flags derived strictly from backend read-state / attention fields. */
export function ticketBadges(payload: any): { isNew: boolean; needsAction: boolean; overdue: boolean; completed: boolean } {
  const ticket = payload?.ticket || payload
  const stages = customerTicketStages(ticket)
  return {
    isNew: payload?.quote?.is_new === true || ticket?.attention?.is_new === true,
    needsAction: ticketCurrentAction(ticket).needsYou,
    overdue: ticket?.overdue_level === 'overdue',
    completed: stages.completed || ticket?.overdue_level === 'done',
  }
}

/** Internal event titles that must never appear in the buyer's unified history. */
const BUYER_INTERNAL_TITLES = new Set([
  'Action recorded',
  'Production update',
  'Stage started',
  'Stage correction recorded',
  'Handed off',
])

function isInternalItem(item: any, role: JobTicketRole): boolean {
  // Role privacy is enforced by the backend projection; the client only
  // removes internal bookkeeping that has no place in a buyer's history.
  if (role !== 'buyer') return false
  return item?.metadata?.internal === true
    || item?.type === 'internal_note'
    || BUYER_INTERNAL_TITLES.has(String(item?.title || ''))
    || (String(item?.title || '') === 'Issue raised' && String(item?.actor_role || '') !== 'buyer')
}

function itemSignature(item: any): string {
  const id = item?.id !== undefined ? `${item.type || 'event'}:${item.id}` : ''
  return id || `${item?.type || ''}|${item?.title || ''}|${item?.at || ''}|${item?.actor_role || ''}`
}

/**
 * Merge the federated `thread` and `timeline` stores into one chronological
 * history without duplicating shared events, respecting role privacy.
 */
export function ticketTimeline(payload: any, role: JobTicketRole = 'buyer', order: 'asc' | 'desc' = 'asc'): any[] {
  const timeline = Array.isArray(payload?.timeline) ? payload.timeline : []
  const thread = Array.isArray(payload?.thread) ? payload.thread : []
  const seen = new Set<string>()
  const merged: any[] = []

  // Canonical OrderEvents win over a matching federated thread row.
  for (const item of [...timeline, ...thread]) {
    if (!item || typeof item !== 'object' || isInternalItem(item, role)) continue
    const signature = itemSignature(item)
    if (seen.has(signature)) continue
    seen.add(signature)
    merged.push(item)
  }
  merged.sort((a, b) => String(a?.at || a?.created_at || '').localeCompare(String(b?.at || b?.created_at || '')))
  return order === 'desc' ? merged.reverse() : merged
}

/**
 * Action codes each role's ticket page may request from `managed-jobs/<id>/actions/next/`.
 * This is a UI guard only: the backend re-checks authority and every transition.
 */
const ROLE_ACTION_CODES: Partial<Record<JobTicketRole, readonly string[]>> = {
  buyer: ['confirm_delivery', 'approve_artwork'],
  manager: ['pass_qc'],
  printer: ['accept_job', 'start_printing', 'advance_production'],
}

/**
 * Codes that record physical dispatch or delivery. Never offered from a ticket:
 * dispatch is not delivery, and the existing `mark_dispatched` path marks the job
 * DELIVERED and issues the buyer's receipt code (see docs/job-ticket-phase0-audit.md §9).
 */
export const TICKET_BLOCKED_ACTION_CODES: readonly string[] = ['mark_dispatched', 'coordinate_delivery', 'dispatch_job', 'reassign_job']

/** True only when the server says this viewer owns the current action and the role may request it. */
export function ticketActionAllowed(role: JobTicketRole, code: string, isMine: boolean): boolean {
  if (!isMine || !code || code === 'none') return false
  if (TICKET_BLOCKED_ACTION_CODES.includes(code)) return false
  return ROLE_ACTION_CODES[role]?.includes(code) ?? false
}

export type TicketListFilter = 'all' | 'attention' | 'progress' | 'completed'

export const TICKET_LIST_FILTERS: readonly { key: TicketListFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'attention', label: 'Needs my attention' },
  { key: 'progress', label: 'In progress' },
  { key: 'completed', label: 'Completed' },
]

/** View filter only: never persisted and never a stage. */
export function ticketMatchesFilter(filter: TicketListFilter, flags: { needsAction: boolean; completed: boolean }): boolean {
  if (filter === 'attention') return flags.needsAction && !flags.completed
  if (filter === 'progress') return !flags.completed
  if (filter === 'completed') return flags.completed
  return true
}

/** Canonical ticket path for a list row, or '' when the row carries no ticket reference (falls back to the legacy route). */
export function ticketRouteFor(role: string, row: any): string {
  const candidates = [row?.ticket_reference, row?.quote_request_reference, row?.request_reference, row?.code, row?.reference]
  const reference = candidates.map(value => String(value || '').trim()).find(value => isTicketReference(value))
  if (!reference) return ''
  const safeRole = ['buyer', 'manager', 'printer'].includes(role) ? role : 'buyer'
  return `/${safeRole}/tickets/${encodeURIComponent(reference)}`
}

/**
 * Buyer ticket list: one entry per ticket. A job row and its quote row share a
 * reference, so the job (richer, with ticket stages) wins and the quote is kept
 * only when no job exists yet. Rows without any ticket reference are dropped.
 */
export function mergeTicketRows(...lists: any[][]): any[] {
  // A ticket can appear under its JT reference and its legacy QR alias, so a
  // row is a duplicate when any of its references was already seen.
  const seen = new Set<string>()
  const merged: any[] = []
  for (const row of lists.flat()) {
    const refs = [row?.ticket_reference, row?.quote_request_reference, row?.request_reference, row?.code, row?.reference]
      .map(value => String(value || '').trim())
      .filter(value => isTicketReference(value))
    if (!refs.length || refs.some(ref => seen.has(ref))) continue
    refs.forEach(ref => seen.add(ref))
    merged.push(row)
  }
  return merged
}

/** Which legacy page a retired route belongs to, for resolving it to its ticket. */
export type LegacyTicketKind = 'buyer-job' | 'buyer-quote' | 'manager-job' | 'printer-job'

export function legacyTicketKind(path: string): LegacyTicketKind | null {
  if (/^\/buyer\/jobs\/\d+\/?$/.test(path)) return 'buyer-job'
  if (/^\/buyer\/quotes\/\d+\/?$/.test(path)) return 'buyer-quote'
  if (/^\/manager\/jobs\/\d+\/?$/.test(path)) return 'manager-job'
  if (/^\/printer\/jobs\/\d+\/?$/.test(path)) return 'printer-job'
  return null
}

/** Endpoint that carries the ticket reference for a legacy page, and how to read it from the response. */
export function legacyTicketSource(kind: LegacyTicketKind, id: number): { endpoint: string; role: 'buyer' | 'manager' | 'printer'; pick: (data: any) => any } {
  switch (kind) {
    case 'buyer-job':
      return { endpoint: `dashboard/client/tracked-jobs/${id}/`, role: 'buyer', pick: data => data?.job ?? data }
    case 'buyer-quote':
      return { endpoint: `dashboard/client/quotes/${id}/`, role: 'buyer', pick: data => data?.quote ?? data }
    case 'manager-job':
      return { endpoint: `managed-jobs/${id}/card/`, role: 'manager', pick: data => data?.jobs?.[0] }
    case 'printer-job':
      return { endpoint: `managed-jobs/${id}/card/`, role: 'printer', pick: data => data?.jobs?.[0] }
  }
}

/** The ticket reference a legacy payload points at, or '' (the legacy page then stays in use). */
export function legacyTicketReference(payload: any): string {
  return [ticketReference(payload), payload?.quote_request_reference, payload?.request_reference, payload?.code]
    .map(value => String(value || '').trim()).find(value => isTicketReference(value)) || ''
}

/** Endpoints whose rows make up each role's ticket list, in priority order (jobs before quotes). */
export const TICKET_LIST_SOURCES: Record<'buyer' | 'manager' | 'printer', readonly string[]> = {
  buyer: ['dashboard/client/jobs/', 'dashboard/client/quotes/'],
  manager: ['dashboard/partner/jobs/', 'dashboard/partner/quotes/'],
  printer: ['shop/assignments/'],
}

/** Ticket list entries for one role: merged, deduplicated, filtered, each with its canonical path. */
export function ticketListEntries(role: string, lists: any[][], filter: TicketListFilter): { row: any; flags: ReturnType<typeof ticketBadges>; to: string }[] {
  return mergeTicketRows(...lists)
    .map(row => ({ row, flags: ticketBadges(row), to: ticketRouteFor(role, row) }))
    .filter(entry => entry.to && ticketMatchesFilter(filter, entry.flags))
}
