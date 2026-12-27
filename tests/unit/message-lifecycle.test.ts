import { describe, expect, it } from 'vitest'
import { laterTimestamp, messageLifecycleLabel, messageLifecycleState } from '../../app/utils/messageLifecycle'

describe('message lifecycle presentation', () => {
  it('uses Sending only for an explicitly optimistic row', () => {
    expect(messageLifecycleState({ id: -1, pending: true, at: new Date().toISOString() })).toBe('sending')
    expect(messageLifecycleLabel({ id: -1, pending: true })).toBe('Sending')
  })

  it('uses persisted timestamps in sender, recipient delivery, and read order', () => {
    const base = { id: 10, at: '2026-12-25T00:00:00Z' }
    expect(messageLifecycleState(base)).toBe('sent')
    expect(messageLifecycleState({ ...base, deliveredAt: '2026-12-25T00:01:00Z' })).toBe('delivered')
    expect(messageLifecycleState({ ...base, deliveredAt: '2026-12-25T00:01:00Z', seenAt: '2026-12-25T00:02:00Z' })).toBe('seen')
    expect(messageLifecycleState({ ...base, readAt: '2026-12-25T00:02:00Z' })).toBe('seen')
  })

  it('never treats a socket connection, presence, or email status as a receipt', () => {
    expect(messageLifecycleState({ id: 10, sentAt: null, deliveredAt: null, readAt: null, seenAt: null })).toBe('sent')
    expect(messageLifecycleState({ id: -1, pending: true, sentAt: '2026-12-25T00:00:00Z', deliveredAt: '2026-12-25T00:01:00Z', seenAt: '2026-12-25T00:02:00Z' })).toBe('sending')
  })

  it('keeps the earliest delivery and latest read timestamps monotonic', () => {
    expect(laterTimestamp('2026-12-25T00:02:00Z', '2026-12-25T00:01:00Z')).toBe('2026-12-25T00:02:00Z')
    expect(laterTimestamp(null, '2026-12-25T00:01:00Z')).toBe('2026-12-25T00:01:00Z')
    expect(laterTimestamp('bad', '2026-12-25T00:01:00Z')).toBe('2026-12-25T00:01:00Z')
  })
})
