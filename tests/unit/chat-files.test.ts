import { describe, expect, it } from 'vitest'
import { jobChats, quoteChat } from '../../app/composables/useChats'

describe('authorized chat file payloads', () => {
  it('keeps job bundle files and message attachments for preview links', () => {
    const [chat] = jobChats('buyer', 5, {
      files: [{ id: 1, name: 'brief.pdf', url: '/api/quote-request-attachments/1/download/' }],
      audiences: [{ key: 'client', label: 'Client', can_reply: true }],
      stages: [{ messages: [{
        id: 4, audience: 'client', body: 'See the proof', created_at: '2026-12-25T00:00:00Z',
        attachments: [{ id: 2, name: 'proof.jpg', url: '/api/job-files/2/download/' }],
      }] }],
    })
    expect(chat?.files?.[0]).toMatchObject({ name: 'brief.pdf' })
    expect(chat?.messages[0]?.attachments?.[0]).toMatchObject({ name: 'proof.jpg' })
  })

  it('falls back to quote attachments when the artwork file list is empty', () => {
    const chat = quoteChat('buyer', {
      id: 4,
      artwork: { files: [] },
      attachments: [{ id: 11, name: 'brief.pdf', download_url: '/api/quote-request-attachments/11/download/' }],
    })
    expect(chat.files?.[0]?.name).toBe('brief.pdf')
  })

  it('reads quote metadata attachments and shared artwork without changing receipts', () => {
    const chat = quoteChat('buyer', {
      id: 3,
      artwork: { files: [{ id: 8, name: 'final.pdf', download_url: '/api/quote-request-attachments/8/download/' }] },
      latest_response: { conversation: [{
        id: 9, message_type: 'quote_conversation', sender_role: 'manager', body: 'Updated artwork',
        created_at: '2026-12-25T00:00:00Z', read_at: '2026-12-25T00:01:00Z',
        metadata: { attachments: [{ id: 10, name: 'notes.png', url: '/api/job-files/10/download/' }] },
      }] },
    })
    expect(chat.files?.[0]?.name).toBe('final.pdf')
    expect(chat.messages[0]).toMatchObject({
      readAt: '2026-12-25T00:01:00Z',
      attachments: [{ id: 10, name: 'notes.png' }],
    })
  })
})
