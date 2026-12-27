type DashboardRecord = Record<string, any>

function record(value: unknown): DashboardRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as DashboardRecord : {}
}

function number(value: unknown, fallback: number | null = null): number | null {
  if (value === null || value === undefined || value === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    const parsed = number(value)
    if (parsed !== null) return parsed
  }
  return null
}

/** Extract the one job row from the admin detail/card envelope. */
export function adminJobCard(payload: unknown): DashboardRecord {
  const detail = record(payload)
  const card = record(detail.card)
  if (Array.isArray(card.jobs) && card.jobs.length) return record(card.jobs[0])
  // Some older responses returned a card row directly rather than an envelope.
  if (Object.keys(card).length && !Array.isArray(card.jobs)) return card
  if (Array.isArray(detail.jobs) && detail.jobs.length) return record(detail.jobs[0])
  // Keep the top-level admin job fields as a safe fallback for older payloads.
  return detail
}

/** Sum only when every manager row supplies the requested value. */
function sum(rows: DashboardRecord[], key: string): number | null {
  // An empty sample has no aggregate to report. In particular, do not turn a
  // missing overdue/unmatched total into a reassuring but fabricated zero.
  if (!Array.isArray(rows) || !rows.length) return null
  let total = 0
  for (const row of rows) {
    const value = number(row[key])
    if (value === null) return null
    total += value
  }
  return total
}

function ratio(numerator: number | null, denominator: number | null): number | null {
  return numerator !== null && denominator !== null && denominator > 0
    ? numerator / denominator
    : null
}

function currentManagerRow(row: DashboardRecord): boolean {
  return ['assigned_requests', 'responded_requests', 'declined_requests', 'overdue_unanswered', 'pending_in_window']
    .some((key) => row[key] !== undefined)
}

function normalizeManager(rowValue: unknown): DashboardRecord {
  const row = record(rowValue)
  const current = currentManagerRow(row)
  const assigned = firstNumber(row.assigned_count, row.assigned_requests)
  const responded = firstNumber(row.responded_count, row.responded_requests)
  const declined = firstNumber(row.declined_count, row.declined_requests)
  const overdue = firstNumber(row.overdue_count, row.overdue_unanswered)
  const pending = firstNumber(row.pending_count, row.pending_in_window)
  const accepted = number(row.accepted_count)
  // The standalone endpoint defines acceptance as responded / (responded +
  // declined). It does not supply a separate accepted count. Keep that
  // distinction instead of relabelling responses as buyer acceptances.
  const decided = current
    ? (responded !== null && declined !== null ? responded + declined : null)
    : firstNumber(
      row.resolved_count,
      accepted !== null && declined !== null && overdue !== null ? accepted + declined + overdue : null,
    )
  return {
    ...row,
    manager_id: row.manager_id ?? null,
    manager_name: typeof row.manager_name === 'string' ? row.manager_name : '',
    assigned_count: assigned,
    responded_count: responded,
    accepted_count: accepted,
    declined_count: declined,
    overdue_count: overdue,
    pending_count: pending,
    decided_count: decided,
    resolved_count: current ? number(row.resolved_count) : decided,
    median_time_to_first_response_seconds: firstNumber(
      row.median_time_to_first_response_seconds,
      row.median_first_response_seconds,
    ),
    acceptance_basis: current ? 'responded' : 'accepted',
    acceptance_rate: firstNumber(
      row.acceptance_rate,
      current ? ratio(responded, decided) : ratio(accepted, decided),
    ),
    response_rate: firstNumber(row.response_rate, ratio(responded, assigned)),
  }
}

/**
 * Normalize the reporting-payload trial metrics and the standalone
 * `/admin/manager-trial-metrics/` response to one view model.
 *
 * The standalone response has a different acceptance definition and fewer
 * global aggregates. Missing values stay null; the UI can then show an honest
 * empty state instead of a fabricated zero or a buyer-acceptance rate.
 */
export function normalizeAdminTrial(legacyTrial?: DashboardRecord | null, currentTrial?: DashboardRecord | null): DashboardRecord | null {
  const currentSource = record(currentTrial)
  const legacySource = record(legacyTrial)
  const hasCurrent = Object.keys(currentSource).length > 0
  const source = hasCurrent ? currentSource : legacySource
  if (!Object.keys(source).length) return null

  const current = hasCurrent || Boolean(source.totals)
  const managerRows = Array.isArray(source.managers) ? source.managers.map(normalizeManager) : []
  const hasManagerRows = Array.isArray(source.managers)
  const totals = record(source.totals)
  const managerAssigned = hasManagerRows ? sum(managerRows, 'assigned_count') : null
  const managerResponded = hasManagerRows ? sum(managerRows, 'responded_count') : null
  const managerDeclined = hasManagerRows ? sum(managerRows, 'declined_count') : null
  const managerAccepted = hasManagerRows && !current ? sum(managerRows, 'accepted_count') : null
  const managerOverdue = hasManagerRows ? sum(managerRows, 'overdue_count') : null
  const managerPending = hasManagerRows && !current ? sum(managerRows, 'pending_count') : null

  const requestCount = firstNumber(source.request_count, totals.requests)
  const assignmentCount = firstNumber(source.assignment_count, managerAssigned)
  const responded = firstNumber(source.responded_count, totals.responded, managerResponded)
  const declined = firstNumber(source.declined_count, totals.declined, managerDeclined)
  const accepted = firstNumber(source.accepted_count, managerAccepted)
  const overdue = firstNumber(source.overdue_count, totals.overdue_open, managerOverdue)
  const pending = firstNumber(source.pending_count, managerPending)
  const decided = current
    ? (responded !== null && declined !== null ? responded + declined : null)
    : firstNumber(
      source.resolved_count,
      accepted !== null && declined !== null && overdue !== null ? accepted + declined + overdue : null,
    )
  const resolved = current ? number(source.resolved_count) : decided
  const responseCount = firstNumber(source.response_count, current ? responded : null)
  const unmatched = firstNumber(source.unmatched_count, totals.unmatched_open)

  return {
    ...source,
    request_count: requestCount,
    assignment_count: assignmentCount,
    unmatched_count: unmatched,
    responded_count: responded,
    accepted_count: accepted,
    declined_count: declined,
    overdue_count: overdue,
    pending_count: pending,
    resolved_count: resolved,
    decided_count: decided,
    response_count: responseCount,
    median_time_to_first_response_seconds: firstNumber(
      source.median_time_to_first_response_seconds,
      source.median_first_response_seconds,
    ),
    acceptance_basis: current ? 'responded' : 'accepted',
    acceptance_rate: firstNumber(
      source.acceptance_rate,
      current ? ratio(responded, decided) : ratio(accepted, resolved),
    ),
    response_rate: firstNumber(source.response_rate, ratio(responded, assignmentCount)),
    buyer_quote_acceptance: source.buyer_quote_acceptance || null,
    managers: managerRows,
    totals: {
      ...totals,
      requests: requestCount,
      unmatched_open: unmatched,
      never_assigned_open: number(totals.never_assigned_open),
      overdue_open: overdue,
      responded,
      declined,
    },
  }
}

/**
 * Use the detailed legacy list when available; otherwise use flags on admin
 * request rows. When a normalized current trial is supplied, its contract does
 * not inherit legacy overdue rows.
 */
export function overdueAdminRequests(ownership: unknown, requests: unknown, trial?: unknown): DashboardRecord[] {
  const legacy = isCurrentAdminTrial(trial) ? undefined : record(ownership).overdue_requests
  if (Array.isArray(legacy)) {
    return legacy.filter((row) => row && typeof row === 'object' && !Array.isArray(row))
  }
  if (!Array.isArray(requests)) return []
  return requests.filter((row) => (
    row?.manager_response_state === 'overdue'
    || row?.manager_response_overdue === true
    || row?.manager_ownership?.state === 'overdue'
    || row?.manager_ownership?.is_overdue === true
    || row?.is_overdue === true
  ))
}

/** Whether a normalized trial uses the standalone manager-response contract. */
export function isCurrentAdminTrial(trial: unknown): boolean {
  const value = record(trial)
  if (value.acceptance_basis) return value.acceptance_basis === 'responded'
  return Boolean(value.totals)
}

/** Overdue count from one trial contract, without mixing legacy fallbacks. */
export function adminOverdueCount(report: unknown, trial: unknown): number | null {
  const reportRecord = record(report)
  const trialRecord = record(trial)
  return firstNumber(
    trialRecord.totals?.overdue_open,
    trialRecord.overdue_count,
    isCurrentAdminTrial(trial) ? null : record(reportRecord.manager_ownership).overdue_count,
  )
}

/** Unmatched count from the selected trial contract, or its legacy report. */
export function adminUnmatchedCount(report: unknown, trial: unknown): number | null {
  return firstNumber(
    record(trial).unmatched_count,
    isCurrentAdminTrial(trial) ? null : record(record(report).manager_ownership).unmatched_count,
  )
}
