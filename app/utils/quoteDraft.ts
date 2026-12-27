export const QUOTE_DRAFT_KEY = 'printy-quote-draft'
export const QUOTE_SESSION_KEY = 'printy-quote-session'

export type QuoteArtwork = {
  artwork_token: string
  filename: string
  preview_url?: string | null
  expires_at?: string | null
  size?: number
}

export type QuoteDraftState = {
  productKey: string
  inputs: Record<string, any>
  location: string
  notes: string
  artwork: QuoteArtwork | null
  managerId: string | null
  speed: string
  sessionKey: string
  draftId: number | null
  draftReference: string
  ownerId: number | null
  updatedAt: string
}

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function object(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {}
}

function positiveId(value: unknown): number | null {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

function artwork(value: unknown): QuoteArtwork | null {
  const raw = object(value)
  const token = String(raw.artwork_token || '').trim()
  if (!token) return null
  return {
    artwork_token: token,
    filename: String(raw.filename || raw.original_filename || 'Artwork'),
    ...(raw.preview_url ? { preview_url: String(raw.preview_url) } : {}),
    ...(raw.expires_at ? { expires_at: String(raw.expires_at) } : {}),
    ...(Number(raw.size) > 0 ? { size: Number(raw.size) } : {}),
  }
}

/** Accepts the original browser draft as well as the richer server-backed shape. */
export function normaliseQuoteDraft(value: unknown): QuoteDraftState | null {
  const raw = object(value)
  const productKey = String(raw.productKey || raw.product_type || '')
  if (!productKey) return null
  const sessionKey = String(raw.sessionKey || raw.session_key || '')
  const manager = raw.managerId ?? raw.manager_id ?? raw.selected_manager_public_id
  return {
    productKey,
    inputs: { ...object(raw.inputs || raw.calculator_inputs_snapshot) },
    location: String(raw.location || raw.delivery_location || ''),
    notes: String(raw.notes || ''),
    artwork: artwork(raw.artwork),
    managerId: manager ? String(manager) : null,
    speed: String(raw.speed || 'standard'),
    sessionKey,
    draftId: positiveId(raw.draftId || raw.draft_id || raw.id),
    draftReference: String(raw.draftReference || raw.draft_reference || ''),
    ownerId: positiveId(raw.ownerId || raw.owner_id || raw.user_id),
    updatedAt: String(raw.updatedAt || raw.updated_at || ''),
  }
}

export function readQuoteDraft(storage: DraftStorage): QuoteDraftState | null {
  try {
    return normaliseQuoteDraft(JSON.parse(storage.getItem(QUOTE_DRAFT_KEY) || 'null'))
  } catch {
    return null
  }
}

export function writeQuoteDraft(storage: DraftStorage, draft: QuoteDraftState) {
  try { storage.setItem(QUOTE_DRAFT_KEY, JSON.stringify(draft)) } catch { /* storage can be disabled */ }
}

export function removeQuoteDraft(storage: DraftStorage) {
  try {
    storage.removeItem(QUOTE_DRAFT_KEY)
    storage.removeItem(QUOTE_SESSION_KEY)
  } catch { /* storage can be disabled */ }
}

/** sessionStorage is tab-scoped; localStorage is the same-browser new-tab mirror. */
export function newestQuoteDraft(session: QuoteDraftState | null, local: QuoteDraftState | null): QuoteDraftState | null {
  if (!session) return local
  if (!local) return session
  const sessionTime = Date.parse(session.updatedAt) || 0
  const localTime = Date.parse(local.updatedAt) || 0
  const newer = localTime > sessionTime ? local : session
  const older = newer === local ? session : local
  // An older tab may not know about a draft id claimed by a newer tab.
  return { ...older, ...newer, draftId: newer.draftId || older.draftId, draftReference: newer.draftReference || older.draftReference }
}

export function quoteDraftFromServer(draft: any, sessionKey = '', ownerId: number | null = null): QuoteDraftState | null {
  const inputs = object(draft?.calculator_inputs_snapshot)
  const productKey = String(inputs.product_type || draft?.custom_product_snapshot?.product_type || '')
  if (!productKey) return null
  const details = object(draft?.request_details_snapshot)
  const { product_type: _productType, ...calculatorInputs } = inputs
  return normaliseQuoteDraft({
    productKey,
    inputs: calculatorInputs,
    location: details.delivery_location || '',
    notes: details.notes || '',
    artwork: draft?.artwork_token ? { artwork_token: draft.artwork_token, filename: draft.artwork_filename || 'Artwork' } : null,
    managerId: details.selected_manager_public_id || details.manager_public_id || null,
    speed: details.speed || 'standard',
    sessionKey,
    draftId: draft?.id,
    draftReference: draft?.draft_reference || '',
    ownerId,
    updatedAt: draft?.updated_at || '',
  })
}

export function quoteDraftServerBody(draft: QuoteDraftState, title = '') {
  return {
    session_key: draft.sessionKey,
    title,
    calculator_inputs_snapshot: { product_type: draft.productKey, ...draft.inputs },
    request_details_snapshot: {
      delivery_location: draft.location,
      notes: draft.notes,
      speed: draft.speed,
      manager_selection_mode: draft.managerId ? 'client_selected' : 'printy_auto',
      ...(draft.managerId ? { selected_manager_public_id: draft.managerId } : {}),
    },
    artwork_token: draft.artwork?.artwork_token || '',
    artwork_filename: draft.artwork?.filename || '',
  }
}

export function quoteSubmissionBody(draft: QuoteDraftState, title = '') {
  return {
    ...(draft.draftId ? { draft_id: draft.draftId } : {}),
    title,
    calculator_inputs_snapshot: { product_type: draft.productKey, ...draft.inputs },
    request_details_snapshot: {
      delivery_location: draft.location,
      notes: draft.notes,
      speed: draft.speed,
      artwork_token: draft.artwork?.artwork_token || '',
      artwork_filename: draft.artwork?.filename || '',
    },
    artwork_token: draft.artwork?.artwork_token || '',
    artwork_filename: draft.artwork?.filename || '',
    manager_selection_mode: draft.managerId ? 'client_selected' : 'printy_auto',
    ...(draft.managerId ? { selected_manager_public_id: draft.managerId } : {}),
  }
}

export function quoteRegistrationFields(draft: QuoteDraftState | null) {
  if (!draft?.sessionKey) return {}
  return {
    session_key: draft.sessionKey,
    ...(draft.draftId ? { guest_draft_id: draft.draftId } : {}),
  }
}
