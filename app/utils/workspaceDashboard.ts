export type WorkspaceRole = 'buyer' | 'printer' | 'admin'

/**
 * Dashboard rows are a presentation boundary, not a second copy of the API.
 * Keep operational fields only; never pass through pricing, payment, message,
 * file, or raw snapshot objects to the buyer/printer screens.
 */
const ROW_KEYS = new Set([
  'id', 'managed_job', 'reference', 'job_reference', 'code', 'managed_reference',
  'quote_request_id', 'quote_request_reference', 'quote_id', 'quote_reference',
  'product_label', 'product', 'status', 'assignment_status', 'section_label',
  'created_at', 'updated_at', 'completed_at', 'due_at', 'requested_deadline',
  'dispatched_at', 'server_now', 'canonical', 'ticket', 'workflow', 'next_step',
  'attention', 'timing', 'is_late', 'lateness_minutes',
])
const BUYER_KEYS = new Set([...ROW_KEYS, 'manager_name'])
// The printer card has a server-filtered thread. It is projected separately
// below; buyer cards must not inherit it.
const PRINTER_KEYS = new Set(ROW_KEYS)

// These are deliberately broader than the fields rendered by this component.
// They also cover sentinel values nested in a card/ticket/workflow response.
const SHOP_IDENTITY_KEYS = new Set([
  'shop', 'shops', 'shop_id', 'shop_ids', 'shop_name', 'shop_slug', 'shop_phone',
  'shop_email', 'shop_address', 'shop_location', 'assigned_shop', 'assigned_shop_id',
  'assigned_shop_name', 'production_shop', 'production_shop_id', 'production_shop_name',
  'printer', 'printer_id', 'printer_name', 'printer_shop', 'printer_shop_name',
  'other_shop', 'other_shop_id', 'other_shop_name', 'other_shop_slug', 'other_shops',
  'selected_shop', 'selected_shop_id', 'selected_shop_ids', 'selected_shops',
  'matched_shops',
])
const CLIENT_IDENTITY_KEYS = new Set([
  'client', 'clients', 'client_id', 'client_name', 'client_email', 'client_phone',
  'customer', 'customer_id', 'customer_name', 'customer_email', 'customer_phone',
  'buyer', 'buyer_id', 'buyer_name', 'payer', 'payer_id', 'payer_name',
  'pending_client', 'contact_name', 'contact_email', 'contact_phone',
])
const INTERNAL_ECONOMIC_KEYS = new Set([
  'production_cost', 'production_base_price', 'shop_payout', 'printer_payout',
  'printer_side_fee', 'broker_payout', 'broker_margin', 'broker_margin_amount',
  'broker_margin_fee', 'broker_margin_percent', 'gross_margin', 'printy_fee',
  'platform_service_amount', 'platform_service_percent', 'rate_card',
  'printing_rates', 'paper_prices', 'buying_price', 'cost_breakdown',
  'cost_lines', 'pricing_breakdown', 'pricing', 'payments', 'payment',
  'payout', 'payout_amount', 'internal_pricing_snapshot', 'internal_sourcing_snapshot',
  'internal_pricing', 'internal_formula', 'pricing_snapshot', 'pricing_formula',
  'request_snapshot', 'response_snapshot', 'revised_pricing_snapshot',
])
const PRINTER_PRIVATE_KEYS = new Set([
  ...CLIENT_IDENTITY_KEYS,
  'client_total', 'client_price', 'customer_total', 'total', 'total_paid',
  'total_job_price', 'grand_total', 'final_total', 'final_client_price',
  'broker_client_price', 'estimated_total', 'payment_total', 'amount_paid',
  'paid_total', 'amount', 'paid', 'payment_amount', 'payment_status',
  'payment_state', 'payment_confirmed', 'payment_review_required',
  ...INTERNAL_ECONOMIC_KEYS,
])
const BUYER_PRIVATE_KEYS = new Set([...SHOP_IDENTITY_KEYS, ...INTERNAL_ECONOMIC_KEYS])

// Unknown nested keys are dropped.  This is intentionally an allowlist, rather
// than a denylist: a new raw snapshot field cannot become visible by accident.
const NESTED_KEYS = new Set([
  'key', 'label', 'state', 'status', 'code', 'actor', 'owner_role', 'target',
  'waiting_label', 'is_mine', 'needs_you', 'role', 'quantity', 'product_type',
  'spec_summary', 'stages', 'progress', 'percent', 'remaining_seconds',
  'remaining_minutes', 'overdue_seconds', 'is_overdue', 'completed', 'cancelled',
  'completed_at', 'entered_at', 'started_at', 'exited_at', 'due_at', 'due_date',
  'time_remaining_minutes', 'lateness_minutes', 'is_late', 'overdue_level',
  'current_stage_key', 'server_now', 'next_action', 'workflow', 'ticket',
  'attention', 'timing', 'canonical', 'stage_owner', 'owner', 'managed_job', 'due',
])

function entries(value: unknown): [string, unknown][] {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value as Record<string, unknown>)
    : []
}

function addValue(values: Set<string>, value: unknown) {
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'object') return
  const text = String(value).trim()
  if (text && !['none', 'null', 'unknown'].includes(text.toLowerCase())) values.add(text)
}

function collectAll(value: unknown, values: Set<string>) {
  if (Array.isArray(value)) {
    value.forEach((child) => collectAll(child, values))
  } else if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((child) => collectAll(child, values))
  } else addValue(values, value)
}

function collectPrivateValues(value: unknown, keys: Set<string>, values: Set<string>) {
  if (Array.isArray(value)) {
    value.forEach((child) => collectPrivateValues(child, keys, values))
    return
  }
  for (const [key, child] of entries(value)) {
    if (keys.has(key.toLowerCase())) collectAll(child, values)
    else collectPrivateValues(child, keys, values)
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function numericVariants(value: string): string[] {
  const normalized = value.replace(/,/g, '')
  if (!/^[+]?\d+(?:\.\d+)?$/.test(normalized)) return []
  const number = Number(normalized)
  if (!Number.isFinite(number)) return []
  return [...new Set([value, normalized, String(number), number.toFixed(2)])]
    .filter((item) => item.length >= 3)
}

function redactText(text: string, secrets: Set<string>): string {
  let result = text
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    const variants = numericVariants(secret)
    if (variants.length) {
      for (const variant of variants) {
        result = result.replace(new RegExp(`(?<![\\d])${escapeRegExp(variant)}(?![\\d])`, 'gi'), '[hidden]')
      }
    } else result = result.replace(new RegExp(escapeRegExp(secret), 'gi'), '[hidden]')
  }
  return result
}

function privateValues(row: unknown, role: WorkspaceRole): Set<string> {
  const values = new Set<string>()
  collectPrivateValues(row, role === 'buyer' ? BUYER_PRIVATE_KEYS : PRINTER_PRIVATE_KEYS, values)
  return values
}

function projectOwner(value: unknown, secrets: Set<string>): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return projectValue(value, secrets)
  const result: Record<string, unknown> = {}
  for (const key of ['role', 'is_mine']) {
    const child = (value as Record<string, unknown>)[key]
    if (child !== undefined) result[key] = projectValue(child, secrets)
  }
  return result
}

function projectValue(value: unknown, secrets: Set<string>, key = ''): unknown {
  if (Array.isArray(value)) return value.map((child) => projectValue(child, secrets))
  if (value && typeof value === 'object') {
    if (key === 'owner') return projectOwner(value, secrets)
    const result: Record<string, unknown> = {}
    for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) {
      const normalized = childKey.toLowerCase()
      if (!NESTED_KEYS.has(normalized) || BUYER_PRIVATE_KEYS.has(normalized) || PRINTER_PRIVATE_KEYS.has(normalized)) continue
      result[childKey] = projectValue(child, secrets, normalized)
    }
    return result
  }
  if (typeof value === 'string') return redactText(value, secrets)
  if (typeof value === 'number') {
    const text = String(value)
    if ([...secrets].some((secret) => numericVariants(secret).includes(text))) return '[hidden]'
  }
  return value
}

/**
 * Printer activity is intentionally smaller than the manager/buyer thread.
 * The API has already filtered the event types; this allowlist also keeps
 * message bodies, actor identities and metadata out of the dashboard boundary.
 */
function projectPrinterThread(value: unknown, secrets: Set<string>): Record<string, any>[] {
  if (!Array.isArray(value)) return []
  const text = (input: unknown) => input === null || input === undefined ? '' : redactText(String(input), secrets)
  return value
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .map((item: any, index: number) => ({
      id: typeof item.id === 'string' || typeof item.id === 'number' ? item.id : `activity-${index}`,
      type: typeof item.type === 'string' ? item.type : 'note',
      at: typeof item.at === 'string' ? item.at : null,
      title: text(item.title),
      stage: text(item.stage) || null,
    }))
    .filter((item) => Boolean(item.title))
}

/** Project one row for a role, including nested card/ticket sentinel redaction. */
export function projectDashboardRow(role: WorkspaceRole, row: any): Record<string, any> {
  const source = row && typeof row === 'object' && !Array.isArray(row) ? row : {}
  // Admin is the server-authorized operations view. It is not a public
  // projection and must retain the fields needed by the admin detail card.
  if (role === 'admin') return { ...source }
  const allowed = role === 'buyer' ? BUYER_KEYS : PRINTER_KEYS
  const secrets = privateValues(source, role)
  const projected: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    const normalized = key.toLowerCase()
    if (!allowed.has(normalized) || BUYER_PRIVATE_KEYS.has(normalized) || PRINTER_PRIVATE_KEYS.has(normalized)) continue
    projected[key] = projectValue(value, secrets, normalized)
  }
  if (role === 'printer' && Object.prototype.hasOwnProperty.call(source, 'thread')) {
    // A printer may know its own shop, but a thread must never disclose another
    // shop or a client name embedded in an event label. Handle every thread
    // shape here so malformed values cannot fall through the generic projector.
    const threadSecrets = new Set(secrets)
    collectPrivateValues(source, SHOP_IDENTITY_KEYS, threadSecrets)
    projected.thread = projectPrinterThread(source.thread, threadSecrets)
  }
  return projected as Record<string, any>
}

export function projectDashboardRows(role: WorkspaceRole, rows: any[] | null | undefined): Record<string, any>[] {
  return Array.isArray(rows) ? rows.map((row) => projectDashboardRow(role, row)) : []
}
