import { describe, expect, it } from 'vitest'
import { isNewQuoteRequest, quoteRequestTime } from '../../app/utils/quoteRequest'

describe('quote request cards', () => {
  it('marks an unread request NEW until its first quote is sent', () => {
    expect(isNewQuoteRequest({ unread: true, has_response: false })).toBe(true)
    expect(isNewQuoteRequest({ unread: true, has_response: true, latest_response: { id: 8, status: 'pending' } })).toBe(true)
    expect(isNewQuoteRequest({ unread: true, latest_response: { id: 8, status: 'sent' } })).toBe(false)
    expect(isNewQuoteRequest({ unread: true, has_response: true })).toBe(false)
    expect(isNewQuoteRequest({ unread: false, has_response: false })).toBe(false)
    // A revision can mark an old request unread without making it new.
    expect(isNewQuoteRequest({ unread: true, has_response: true, latest_response: { id: 8, status: 'revised' } })).toBe(false)
  })

  it('uses the latest activity for the relative age', () => {
    expect(quoteRequestTime({ created_at: '2026-12-25T00:00:00Z', updated_at: '2026-12-25T00:00:30Z' })).toBe('2026-12-25T00:00:30Z')
    expect(quoteRequestTime({ created_at: '2026-12-25T00:00:00Z' })).toBe('2026-12-25T00:00:00Z')
    expect(quoteRequestTime({})).toBeNull()
  })
})
