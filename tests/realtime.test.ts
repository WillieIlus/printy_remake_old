import { describe, expect, it } from 'vitest'
import {
  applyTypingEvent,
  changedFromRealtimeEvent,
  type RealtimeEvent,
} from '../app/utils/realtime'

const typingEvent = (payload: Record<string, any>): RealtimeEvent => ({ type: 'typing', payload })

describe('applyTypingEvent', () => {
  it('adds a typist, then removes them on stop', () => {
    const started = applyTypingEvent({}, typingEvent({ conversation: 'quote:5', user_id: 7, typing: true }))
    expect(started).toEqual({ 'quote:5': [7] })

    const more = applyTypingEvent(started, typingEvent({ conversation: 'quote:5', user_id: 9, typing: true }))
    expect(more['quote:5']).toEqual(expect.arrayContaining([7, 9]))

    const stopped = applyTypingEvent(more, typingEvent({ conversation: 'quote:5', user_id: 7, typing: false }))
    expect(stopped).toEqual({ 'quote:5': [9] })

    const cleared = applyTypingEvent(stopped, typingEvent({ conversation: 'quote:5', user_id: 9, typing: false }))
    expect(cleared).toEqual({})
  })

  it('ignores malformed events', () => {
    const state = { 'job:1:client': [3] }
    expect(applyTypingEvent(state, typingEvent({ conversation: 'quote:5' }))).toBe(state)
    expect(applyTypingEvent(state, typingEvent({ user_id: 4, typing: true }))).toBe(state)
    expect(applyTypingEvent(state, { type: 'typing', payload: undefined as any })).toBe(state)
  })
})

describe('changedFromRealtimeEvent', () => {
  it('maps conversation keys to the job/quote they name', () => {
    expect(changedFromRealtimeEvent({ type: 'message', payload: { conversation: 'job:12:printer' } }))
      .toEqual({ managed_job_id: 12, quote_request_id: null, event: 'message' })
    expect(changedFromRealtimeEvent({ type: 'read', payload: { conversation: 'quote:8' } }))
      .toEqual({ managed_job_id: null, quote_request_id: 8, event: 'read' })
  })

  it('maps notification object references', () => {
    expect(changedFromRealtimeEvent({ type: 'notification', payload: { object_type: 'managed_job', object_id: 4 } }))
      .toEqual({ managed_job_id: 4, quote_request_id: null, event: 'notification' })
    expect(changedFromRealtimeEvent({ type: 'notification', payload: { object_type: 'quote_request', object_id: '6' } }))
      .toEqual({ managed_job_id: null, quote_request_id: 6, event: 'notification' })
  })

  it('returns null when the event names nothing reloadable', () => {
    expect(changedFromRealtimeEvent({ type: 'changed', payload: {} })).toBeNull()
    expect(changedFromRealtimeEvent({ type: 'notification', payload: { object_type: 'user', object_id: 1 } })).toBeNull()
  })
})
