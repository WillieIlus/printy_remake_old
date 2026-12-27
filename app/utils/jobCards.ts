export type JobCardRole = 'buyer' | 'manager' | 'printer'

export type JobCardAction = {
  code: string
  actor: string
  isMine?: boolean
}

const BUYER_ACTORS = new Set(['buyer', 'client', 'customer'])
const PRINTER_ACTORS = new Set(['printer', 'shop', 'production'])
const MANAGER_ACTORS = new Set(['manager', 'partner', 'broker'])
const PAYMENT_ACTIONS = new Set([
  'accept_quote', 'pay', 'make_payment', 'pay_job', 'pay_with_mpesa', 'complete_payment',
])
const OPEN_PAYMENT_STATUSES = new Set(['', 'awaiting_payment', 'payment_pending', 'pending'])
const CLOSED_JOB_STATUSES = new Set(['completed', 'closed', 'cancelled', 'disputed', 'delivered'])

/**
 * Read the existing viewer-specific action projection without inventing a new
 * workflow decision. Different API versions nest the same action differently.
 */
export function jobCardAction(...sources: any[]): JobCardAction {
  let waiting: JobCardAction | null = null
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue
    const candidates = [
      source.next_action,
      source.next_step?.next_action,
      source.next_step,
      source.ticket?.next_action,
      source.workflow?.next_action,
      source.printer_action,
    ]
    for (const action of candidates) {
      if (!action || typeof action !== 'object' || !(action.code || action.key || action.action)) continue
      const code = String(action.code || action.key || action.action || 'none')
      const actor = String(action.actor || action.owner_role || source.next_step?.owner_role || source.ticket?.owner?.role || '')
      const projection: JobCardAction = {
        code,
        actor: actor === 'none' ? '' : actor,
        isMine: typeof action.is_mine === 'boolean' ? action.is_mine
          : typeof source.next_step?.is_mine === 'boolean' ? source.next_step.is_mine
            : typeof source.workflow?.is_action_needed === 'boolean' ? source.workflow.is_action_needed : undefined,
      }
      // A concrete action from any supported projection wins. If every
      // projection is waiting, retain its owner so a resource control cannot
      // cross roles.
      if (code !== 'none') return projection
      if (!waiting) waiting = projection
    }
  }
  return waiting || { code: 'none', actor: '', isMine: undefined }
}

export function roleOwnsJobCardAction(role: JobCardRole, action: JobCardAction): boolean {
  if (!action.code || action.code === 'none' || action.isMine === false) return false
  const actor = action.actor.toLowerCase()
  if (!actor) return action.isMine === true
  const actors = role === 'buyer' ? BUYER_ACTORS : role === 'printer' ? PRINTER_ACTORS : MANAGER_ACTORS
  return actors.has(actor)
}

/** Role check for resource controls which do not have a one-tap action code. */
export function roleOwnsJobCardProjection(role: JobCardRole, action: JobCardAction): boolean {
  if (action.isMine === false) return false
  const actor = action.actor.toLowerCase()
  if (!actor) return true
  const actors = role === 'buyer' ? BUYER_ACTORS : role === 'printer' ? PRINTER_ACTORS : MANAGER_ACTORS
  return actors.has(actor)
}

function closedJob(...sources: any[]): boolean {
  return sources.some((source) => {
    const status = String(source?.status || source?.managed_job_status || '').toLowerCase()
    return CLOSED_JOB_STATUSES.has(status) || source?.workflow?.completed === true
      || source?.workflow?.cancelled === true || source?.dispute_open === true
  })
}

/**
 * Payment is shown only when the job is open, unpaid, and either the server
 * names a buyer payment action or its payment status is explicitly open.
 * A contradictory manager/printer owner always wins over a legacy status.
 */
export function buyerPaymentRequired(job: any, row?: any): boolean {
  if (closedJob(job, row)) return false
  const payment = job || row || {}
  if (payment.payment_confirmed === true || row?.payment_confirmed === true) return false
  const status = String(payment.payment_status || row?.payment_status || '').toLowerCase()
  if (!OPEN_PAYMENT_STATUSES.has(status)) return false
  const action = jobCardAction(job, row)
  if (action.code === 'none') {
    // "None" still carries the current owner on some API versions. A buyer
    // waiting state is not a reason to hide an explicitly open payment.
    return action.isMine !== false && (!action.actor || BUYER_ACTORS.has(action.actor.toLowerCase()))
  }
  if (!PAYMENT_ACTIONS.has(action.code)) return false
  return roleOwnsJobCardAction('buyer', action)
}

/** Delivered is open for the buyer's receipt confirmation, not a closed job. */
export function buyerReceiptRequired(job: any, row?: any): boolean {
  const statuses = [job?.status, row?.status].map(value => String(value || '').toLowerCase())
  if (statuses.some(status => ['completed', 'closed', 'cancelled', 'disputed'].includes(status))
    || job?.dispute_open === true || row?.dispute_open === true
    || job?.workflow?.completed === true || row?.workflow?.completed === true
    || job?.workflow?.cancelled === true || row?.workflow?.cancelled === true) return false
  const action = jobCardAction(job, row)
  if (!roleOwnsJobCardProjection('buyer', action)) return false
  if (action.code === 'confirm_delivery') return true
  if (action.code !== 'none') return false
  return statuses.includes('delivered') || Boolean(job?.delivered_at || row?.delivered_at) || job?.can_confirm_completion === true
}

/** A buyer response is meaningful only while the server says confirmation was requested. */
export function buyerArtworkConfirmationRequired(job: any, row?: any): boolean {
  if (closedJob(job, row)) return false
  const confirmation = job?.artwork_confirmation || row?.artwork_confirmation
  return confirmation?.state === 'requested'
}

function artworkState(job: any, row: any) {
  const pick = (key: string) => job?.[key] !== undefined ? job[key] : row?.[key]
  return {
    required: pick('artwork_required'),
    missing: pick('artwork_missing'),
    uploaded: pick('artwork_uploaded'),
    approved: pick('artwork_approved'),
  }
}

export function buyerArtworkUploadRequired(job: any, row?: any): boolean {
  if (closedJob(job, row)) return false
  const state = artworkState(job, row)
  if (state.approved || (!state.required && !state.missing)) return false
  return roleOwnsJobCardProjection('buyer', jobCardAction(job, row))
}

export function managerArtworkUploadRequired(job: any, row?: any): boolean {
  if (closedJob(job, row)) return false
  const state = artworkState(job, row)
  const action = jobCardAction(job, row)
  if (state.approved || action.code === 'approve_artwork' || action.code === 'manager_approve') return false
  const assigned = ['upload_artwork', 'review_artwork'].includes(action.code)
  if (!assigned && !state.required && !state.missing) return false
  return roleOwnsJobCardProjection('manager', action)
}

export function managerArtworkReviewRequired(job: any, row?: any): boolean {
  if (closedJob(job, row)) return false
  const state = artworkState(job, row)
  const action = jobCardAction(job, row)
  const assigned = ['review_artwork', 'approve_artwork', 'manager_approve', 'manager_request_changes'].includes(action.code)
  if (!assigned && (!state.uploaded || state.approved)) return false
  if (state.approved && !assigned) return false
  return roleOwnsJobCardProjection('manager', action)
}

/** Printer proof upload is an explicit assignment permission, never a local stage guess. */
export function printerProofRequired(assignment: any, card?: any): boolean {
  if (!assignment || closedJob(assignment, card)) return false
  if (Array.isArray(assignment.next_allowed_actions)) return assignment.next_allowed_actions.includes('upload_proof')
  return assignment.printer_action?.action === 'upload_proof'
}
