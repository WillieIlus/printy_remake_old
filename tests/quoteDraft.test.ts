import { beforeEach, describe, expect, it } from 'vitest'
import {
  QUOTE_DRAFT_KEY,
  clearPostAuthNext,
  clearQuoteDraft,
  loadQuoteDraft,
  peekPostAuthNext,
  rememberPostAuthNext,
  sanitizeNext,
  saveQuoteDraft,
  type QuoteDraft,
} from '../app/utils/quoteDraft'

function fakeStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
    map,
  }
}

const draft: QuoteDraft = {
  productKey: 'business_card',
  inputs: { quantity: 250, finished_size: '90x55mm' },
  location: 'Westlands',
  notes: 'Call first',
  artwork: { artwork_token: 'tok123', filename: 'cards.pdf' },
  managerId: 'mgr-1',
  speed: 'faster',
  sessionKey: 'session-abc',
}

describe('quote draft storage', () => {
  let local: ReturnType<typeof fakeStorage>
  let session: ReturnType<typeof fakeStorage>
  beforeEach(() => { local = fakeStorage(); session = fakeStorage() })

  it('round-trips a full draft incl. artwork token and session key', () => {
    saveQuoteDraft(draft, local)
    expect(loadQuoteDraft(local, session)).toEqual(draft)
  })

  it('migrates a legacy per-tab session draft into local storage', () => {
    session.setItem(QUOTE_DRAFT_KEY, JSON.stringify(draft))
    expect(loadQuoteDraft(local, session)).toEqual(draft)
    expect(local.getItem(QUOTE_DRAFT_KEY)).toContain('session-abc')
    expect(session.getItem(QUOTE_DRAFT_KEY)).toBeNull()
  })

  it('prefers the local draft over a stale session copy', () => {
    saveQuoteDraft({ ...draft, location: 'New tab value' }, local)
    session.setItem(QUOTE_DRAFT_KEY, JSON.stringify(draft))
    expect(loadQuoteDraft(local, session)?.location).toBe('New tab value')
  })

  it('ignores corrupt or key-less payloads', () => {
    local.setItem(QUOTE_DRAFT_KEY, '{nope')
    expect(loadQuoteDraft(local, session)).toBeNull()
    local.setItem(QUOTE_DRAFT_KEY, JSON.stringify({ location: 'x' }))
    expect(loadQuoteDraft(local, session)).toBeNull()
  })

  it('clear removes the draft everywhere', () => {
    saveQuoteDraft(draft, local)
    session.setItem(QUOTE_DRAFT_KEY, JSON.stringify(draft))
    clearQuoteDraft(local, session)
    expect(loadQuoteDraft(local, session)).toBeNull()
  })
})

describe('post-auth next', () => {
  let local: ReturnType<typeof fakeStorage>
  beforeEach(() => { local = fakeStorage() })

  it('accepts only same-origin absolute paths', () => {
    expect(sanitizeNext('/quote')).toBe('/quote')
    expect(sanitizeNext('/buyer/quotes/3?x=1')).toBe('/buyer/quotes/3?x=1')
    expect(sanitizeNext('//evil.example')).toBeNull()
    expect(sanitizeNext('https://evil.example')).toBeNull()
    expect(sanitizeNext('')).toBeNull()
    expect(sanitizeNext(undefined)).toBeNull()
  })

  it('remembers, peeks and clears the return path', () => {
    rememberPostAuthNext('/quote', local)
    expect(peekPostAuthNext(local)).toBe('/quote')
    clearPostAuthNext(local)
    expect(peekPostAuthNext(local)).toBeNull()
  })

  it('refuses to remember unsafe paths', () => {
    rememberPostAuthNext('//evil.example', local)
    expect(peekPostAuthNext(local)).toBeNull()
  })
})
