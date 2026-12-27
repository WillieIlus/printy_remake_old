import { describe, expect, it } from 'vitest'
import {
  RealtimeDedupe,
  changedFromRealtime,
  isBuyerQuoteUpdate,
  jobIdForChange,
  liveChangeKey,
  messageReceiptFromRealtime,
  messageReceiptKey,
  parseRealtimeEnvelope,
  quoteIdForChange,
  readReceiptFromRealtime,
  realtimeSocketUrl,
  realtimeUrl,
  typingFromRealtime,
  typingSocketFrame,
} from '../../app/utils/realtime'

const envelope = (type: string, data: Record<string, unknown>, id = 'event-1') => ({ id, type, data, created_at: '2026-12-25T00:00:00Z' })

describe('realtime event parsing', () => {
  it('normalizes message events into the existing changes shape', () => {
    const parsed = parseRealtimeEnvelope(JSON.stringify(envelope('message', {
      message_id: 4,
      managed_job_id: 9,
      quote_request_id: 3,
      event: 'job_message_received',
      body: 'not copied into the change projection',
    })))
    expect(parsed).not.toBeNull()
    expect(changedFromRealtime(parsed!)).toEqual({
      object_type: 'managed_job',
      object_id: 9,
      managed_job_id: 9,
      quote_request_id: 3,
      event: 'job_message_received',
      notification_id: undefined,
      message_id: 4,
      event_id: 'event-1',
    })
  })

  it('keeps notification identity separate while retaining its target ids', () => {
    const change = changedFromRealtime(envelope('notification', {
      notification_id: 12,
      object_type: 'managed_job',
      object_id: 9,
      managed_job_id: 9,
      quote_request_id: 3,
      event: 'job_status_updated',
    }))
    expect(change).toMatchObject({ object_type: 'notification', object_id: 12, managed_job_id: 9, quote_request_id: 3 })
    expect(liveChangeKey(change!)).toBe('notification:12')
  })

  it('recovers card ids from older quote and job notification rows', () => {
    const quoteChange = changedFromRealtime(envelope('notification', {
      notification_id: 21,
      object_type: 'quote_request',
      object_id: 44,
      quote_request_id: null,
      event: 'quote_revised',
    }))
    expect(quoteIdForChange(quoteChange!)).toBe(44)
    expect(isBuyerQuoteUpdate(quoteChange!)).toBe(true)
    const jobChange = changedFromRealtime(envelope('notification', {
      notification_id: 22,
      object_type: 'managed_job',
      object_id: 45,
      managed_job_id: null,
      event: 'ready',
    }))
    expect(jobIdForChange(jobChange!)).toBe(45)
    const responseChange = changedFromRealtime(envelope('notification', {
      notification_id: 23,
      object_type: 'quote',
      object_id: 99,
      quote_request_id: null,
      event: 'shop_question_asked',
    }))
    expect(quoteIdForChange(responseChange!)).toBeNull()
  })

  it('parses only conversation-scoped read and delivery receipts', () => {
    const read = envelope('message_read', {
      chat_key: 'quote:3', message_ids: [4, '8', 4],
      read_at: '2026-12-25T00:01:00Z', delivered_at: '2026-12-25T00:00:30Z',
    })
    expect(readReceiptFromRealtime(read)).toEqual({ ids: [4, 8], at: '2026-12-25T00:01:00Z' })
    expect(messageReceiptFromRealtime(read)).toMatchObject({
      chatKey: 'quote:3', ids: [4, 8], seenAt: '2026-12-25T00:01:00Z', deliveredAt: '2026-12-25T00:00:30Z',
    })
    expect(messageReceiptFromRealtime(envelope('message_delivered', {
      chat_key: 'job:9:client', message_ids: [4], delivered_at: '2026-12-25T00:02:00Z',
    }))).toMatchObject({ chatKey: 'job:9:client', deliveredAt: '2026-12-25T00:02:00Z', seenAt: null })
    expect(messageReceiptKey('quote:3', 4)).toBe('quote:3::4')
  })

  it('rejects receipt injection, missing conversation keys, and invalid timestamps', () => {
    expect(messageReceiptFromRealtime(envelope('message_read', { message_ids: [4], read_at: '2026-12-25T00:01:00Z' }))).toBeNull()
    expect(messageReceiptFromRealtime(envelope('message_read', { chat_key: 'quote:3', message_ids: [4], read_at: 'not-a-date' }))).toBeNull()
    expect(messageReceiptFromRealtime(envelope('message_delivered', { chat_key: 'quote:3', message_ids: [4] }))).toBeNull()
    expect(messageReceiptFromRealtime(envelope('message_read', { chat_key: '../quote:3', message_ids: [4], read_at: '2026-12-25T00:01:00Z' }))).toBeNull()
  })

  it('parses typing and emits only the small authenticated socket frame', () => {
    expect(typingFromRealtime(envelope('typing', { chat_key: 'quote:3', sender_id: 7, typing: true, expires_at: '2026-12-25T00:01:00Z' })))
      .toEqual({ chatKey: 'quote:3', senderId: 7, typing: true, expiresAt: '2026-12-25T00:01:00Z' })
    expect(typingFromRealtime(envelope('typing', { chat_key: 'quote:3', sender_id: 7, typing: 'true', expires_at: '2026-12-25T00:01:00Z' }))).toBeNull()
    expect(JSON.parse(typingSocketFrame('quote:3', true))).toEqual({ type: 'typing', chat_key: 'quote:3', typing: true })
    expect(parseRealtimeEnvelope('{bad json')).toBeNull()
  })

  it('suppresses replayed event ids and bounds the dedupe history', () => {
    const dedupe = new RealtimeDedupe()
    const event = envelope('notification', { notification_id: 1 })
    expect(dedupe.push(event)).toEqual(event)
    expect(dedupe.push(event)).toBeNull()
    for (let index = 0; index < 1001; index += 1) dedupe.push(envelope('notification', { notification_id: index }, `event-${index}`))
    expect(dedupe.push(event)).toEqual(event)
  })

  it('uses the same-origin proxy or the configured public API origin', () => {
    expect(realtimeUrl('')).toBe('/api/me/events/')
    expect(realtimeUrl('https://api.printy.ke/api')).toBe('https://api.printy.ke/api/me/events/')
    expect(realtimeSocketUrl('')).toBe('/ws/realtime/')
    expect(realtimeSocketUrl('https://api.printy.ke/api')).toBe('wss://api.printy.ke/ws/realtime/')
    expect(realtimeSocketUrl('http://localhost:8000/api')).toBe('ws://localhost:8000/ws/realtime/')
  })
})
