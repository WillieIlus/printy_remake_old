import { describe, expect, it } from 'vitest'
import { authTransitionQuery, safeNextPath } from '../app/utils/auth'
import {
  QUOTE_DRAFT_KEY, newestQuoteDraft, normaliseQuoteDraft, quoteDraftFromServer,
  quoteDraftServerBody, quoteRegistrationFields, quoteSubmissionBody, readQuoteDraft, writeQuoteDraft,
} from '../app/utils/quoteDraft'
import type { DraftStorage, QuoteDraftState } from '../app/utils/quoteDraft'

function storage(initial: Record<string, string> = {}): DraftStorage {
  const values = new Map(Object.entries(initial))
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: key => { values.delete(key) },
  }
}

const draft: QuoteDraftState = {
  productKey: 'business_card',
  inputs: { quantity: 250, finished_size: '90x55mm', print_sides: 'DUPLEX', color_mode: 'COLOR' },
  location: 'Westlands, weekday morning',
  notes: 'Leave at reception',
  artwork: { artwork_token: 'artwork-secret', filename: 'cards.pdf' },
  managerId: '89af2638-6518-4d42-b9a4-da5523ec0667',
  speed: 'faster',
  sessionKey: 'stable-guest-key',
  draftId: 42,
  draftReference: 'QD-00000042',
  ownerId: 7,
  updatedAt: '2026-12-25T10:00:00.000Z',
}

describe('quote draft continuity', () => {
  it('reads the original browser shape and mirrors it without losing fields', () => {
    const browser = storage({ [QUOTE_DRAFT_KEY]: JSON.stringify({
      productKey: draft.productKey, inputs: draft.inputs, location: draft.location, notes: draft.notes,
      artwork: draft.artwork, managerId: draft.managerId, speed: draft.speed, sessionKey: draft.sessionKey,
    }) })
    const restored = readQuoteDraft(browser)
    expect(restored).toMatchObject({ productKey: draft.productKey, inputs: draft.inputs, location: draft.location, notes: draft.notes, artwork: draft.artwork, managerId: draft.managerId, speed: draft.speed, sessionKey: draft.sessionKey })
    writeQuoteDraft(browser, { ...restored!, draftId: 42 })
    expect(readQuoteDraft(browser)?.draftId).toBe(42)
  })

  it('uses the newest tab copy and retains a draft id missing from the older copy', () => {
    const older = { ...draft, draftId: null, updatedAt: '2026-12-25T09:00:00.000Z' }
    const newer = { ...draft, updatedAt: '2026-12-25T10:00:00.000Z' }
    expect(newestQuoteDraft(older, newer)).toEqual(newer)
    expect(newestQuoteDraft(newer, older)?.draftId).toBe(42)
  })

  it('restores product, specifications, location, notes, artwork, manager and speed from the server', () => {
    const restored = quoteDraftFromServer({
      id: 42,
      draft_reference: 'QD-00000042',
      calculator_inputs_snapshot: { product_type: 'business_card', ...draft.inputs },
      request_details_snapshot: {
        delivery_location: draft.location, notes: draft.notes, speed: draft.speed,
        selected_manager_public_id: draft.managerId, manager_selection_mode: 'client_selected',
      },
      artwork_token: 'artwork-secret', artwork_filename: 'cards.pdf', updated_at: draft.updatedAt,
    }, draft.sessionKey, draft.ownerId)
    expect(restored).toMatchObject(draft)
    expect(restored?.inputs.product_type).toBeUndefined()
  })

  it('uses one draft id for saving and idempotent intake submission', () => {
    const server = quoteDraftServerBody(draft, 'Business Cards')
    expect(server.calculator_inputs_snapshot).toMatchObject({ product_type: 'business_card', quantity: 250 })
    expect(server.request_details_snapshot).toMatchObject({ delivery_location: draft.location, notes: draft.notes, speed: 'faster', selected_manager_public_id: draft.managerId })
    const submission = quoteSubmissionBody(draft, 'Business Cards')
    expect(submission.draft_id).toBe(42)
    expect(submission.selected_manager_public_id).toBe(draft.managerId)
    expect(submission.manager_selection_mode).toBe('client_selected')
    expect(quoteRegistrationFields(draft)).toEqual({ session_key: draft.sessionKey, guest_draft_id: 42 })
  })

  it('ignores malformed browser drafts instead of restoring a partial quote', () => {
    expect(normaliseQuoteDraft(null)).toBeNull()
    expect(normaliseQuoteDraft({ inputs: { quantity: 100 } })).toBeNull()
    expect(normaliseQuoteDraft({ productKey: 'flyer', artwork: { filename: 'missing-token.pdf' } })?.artwork).toBeNull()
  })
})

describe('authentication return paths', () => {
  it('keeps a local quote destination and its query', () => {
    expect(safeNextPath('/quote?draft=42#details')).toBe('/quote?draft=42#details')
    expect(authTransitionQuery({ next: '/quote?draft=42', key: 'secret', role: 'client' }, 'buyer@example.test')).toEqual({
      email: 'buyer@example.test', next: '/quote?draft=42', role: 'client',
    })
  })

  it('rejects external, protocol-relative, backslash and auth-loop destinations', () => {
    for (const value of ['https://evil.test/quote', '//evil.test/quote', '/\\evil.test/quote', '/auth/sign-in', '/%2F%2Fevil.test']) {
      expect(safeNextPath(value, '/fallback')).toBe('/fallback')
    }
  })
})
