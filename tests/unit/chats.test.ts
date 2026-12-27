import { describe, expect, it } from 'vitest'
import { mergeQuoteMessage, type Chat } from '../../app/composables/useChats'

function chat(): Chat {
  return {
    key: 'quote:3', id: 3, audience: '', name: 'Manager', topic: '', to: '/buyer/quotes/3',
    messages: [], unread: 0, canReply: true, at: '',
  }
}

describe('quote send reconciliation', () => {
  it('adds the persisted reply returned by the authorized endpoint', () => {
    const value = chat()
    mergeQuoteMessage(value, 'buyer', {
      id: 42,
      message: 'Hello manager',
      message_type: 'client_question',
      sender_role: 'client',
      created_at: '2026-12-25T00:00:00Z',
      sent_at: '2026-12-25T00:00:00Z',
    })
    expect(value.messages).toHaveLength(1)
    expect(value.messages[0]).toMatchObject({
      id: 42, body: 'Hello manager', mine: true,
      sentAt: '2026-12-25T00:00:00Z', deliveredAt: null, seenAt: null,
    })
  })

  it('does not duplicate a persisted row or erase newer receipt timestamps', () => {
    const value = chat()
    value.messages = [{
      id: 42, body: 'Hello manager', mine: true, name: 'You',
      at: '2026-12-25T00:00:00Z', sentAt: '2026-12-25T00:00:00Z',
      deliveredAt: '2026-12-25T00:02:00Z', readAt: '2026-12-25T00:03:00Z',
      seenAt: '2026-12-25T00:03:00Z',
    }]
    mergeQuoteMessage(value, 'buyer', {
      id: 42, message: 'Hello manager', message_type: 'client_question', sender_role: 'client',
      created_at: '2026-12-25T00:00:00Z', sent_at: '2026-12-25T00:00:00Z',
      delivered_at: '2026-12-25T00:01:00Z', read_at: '2026-12-25T00:02:00Z',
    })
    expect(value.messages).toHaveLength(1)
    expect(value.messages[0]?.deliveredAt).toBe('2026-12-25T00:02:00Z')
    expect(value.messages[0]?.seenAt).toBe('2026-12-25T00:03:00Z')
  })
})
