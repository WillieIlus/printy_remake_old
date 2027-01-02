import { describe, expect, it } from 'vitest'
import { buyerQuoteGreeting, jobChats, mergeQuoteMessage, quoteChat, quoteSpecSummaryText, type Chat } from '../../app/composables/useChats'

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

describe('buyer opening greeting on attachment-only messages', () => {
  it('addresses the assigned manager and names the requested work', () => {
    expect(buyerQuoteGreeting('Wanjiku Njeri', '500 × Business cards'))
      .toBe('Hi Wanjiku Njeri, please give me a quote of 500 × Business cards.')
  })

  it('never addresses a generic placeholder and falls back to a plain subject', () => {
    expect(buyerQuoteGreeting('Your print manager', ''))
      .toBe('Hi, please give me a quote of this print job.')
    expect(buyerQuoteGreeting(undefined, 'Business cards.'))
      .toBe('Hi, please give me a quote of Business cards.')
  })

  it('summarises the quote spec rows for the greeting', () => {
    expect(quoteSpecSummaryText({
      spec_summary: [
        { quantity: 500, product_name: 'Business cards' },
        { quantity: 2, title: 'Flyers' },
      ],
    })).toBe('500 × Business cards; 2 × Flyers')
    expect(quoteSpecSummaryText({ title: 'Wedding invitations' })).toBe('Wedding invitations')
  })

  it('fills the buyer job opening message while keeping its attachment', () => {
    const [chat] = jobChats('buyer', 5, {
      audiences: [{ key: 'client', label: 'Client', can_reply: true }],
      stages: [{ messages: [
        {
          id: 1, audience: 'client', body: '', sender_role: 'client', is_mine: true,
          created_at: '2026-12-25T00:00:00Z',
          attachments: [{ id: 7, name: 'IMG-20270102-WA0001.jpg' }],
        },
        {
          id: 2, audience: 'client', body: '', sender_role: 'manager', is_mine: false,
          created_at: '2026-12-25T00:05:00Z',
          attachments: [{ id: 8, name: 'proof.pdf' }],
        },
      ] }],
    }, { client: 'Wanjiku Njeri' }, '', '', '500 × Business cards')
    expect(chat?.messages[0]?.body).toBe('Hi Wanjiku Njeri, please give me a quote of 500 × Business cards.')
    expect(chat?.messages[0]?.attachments?.[0]?.name).toBe('IMG-20270102-WA0001.jpg')
    // A blank manager message with a file is not the buyer's opening message.
    expect(chat?.messages[1]?.body).toBe('')
  })

  it('leaves buyer messages that already have words, and later blank ones, alone', () => {
    const [chat] = jobChats('buyer', 5, {
      audiences: [{ key: 'client', label: 'Client', can_reply: true }],
      stages: [{ messages: [
        {
          id: 1, audience: 'client', body: 'Please price this', sender_role: 'client', is_mine: true,
          created_at: '2026-12-25T00:00:00Z', attachments: [{ id: 7, name: 'brief.pdf' }],
        },
        {
          id: 2, audience: 'client', body: '', sender_role: 'client', is_mine: true,
          created_at: '2026-12-25T00:06:00Z', attachments: [{ id: 8, name: 'extra.pdf' }],
        },
      ] }],
    }, { client: 'Wanjiku Njeri' }, '', '', '500 × Business cards')
    expect(chat?.messages[0]?.body).toBe('Please price this')
    expect(chat?.messages[1]?.body).toBe('Hi Wanjiku Njeri, please give me a quote of 500 × Business cards.')
  })

  it('fills the buyer quote opening message from the spec summary', () => {
    const chat = quoteChat('buyer', {
      id: 9,
      assigned_manager: { display_name: 'Wanjiku Njeri' },
      spec_summary: [{ quantity: 500, product_name: 'Business cards' }],
      latest_response: {
        status: 'sent',
        conversation: [{
          id: 3, message_type: 'quote_conversation', sender_role: 'client', body: '',
          created_at: '2026-12-25T00:00:00Z',
          metadata: { attachments: [{ id: 4, name: 'artwork.jpg' }] },
        }],
      },
    })
    expect(chat.messages[0]?.body).toBe('Hi Wanjiku Njeri, please give me a quote of 500 × Business cards.')
    expect(chat.messages[0]?.attachments?.[0]?.name).toBe('artwork.jpg')
  })
})
