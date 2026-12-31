import { describe, expect, it } from 'vitest'
import { jobTicketRoute } from '../../app/composables/useJobTicket'
import {
  customerTicketStages,
  isLegacyTicketReference,
  isTicketReference,
  legacyTicketReferences,
  ticketBadges,
  ticketCurrentAction,
  ticketReference,
  ticketTimeline,
} from '../../app/utils/jobTicket'

const JT = 'JT-20261230-0007'
const QR = 'QR-20261230-0007'

function ticket(stages: any[], overrides: any = {}) {
  return {
    stage_count: stages.length,
    stages,
    current_stage_key: stages.find(s => s.state === 'current')?.key || 'quote',
    progress: { mode: 'stage', percent: 20 },
    attention: { needs_you: false },
    next_action: { code: 'none', label: 'Waiting', actor: 'manager' },
    owner: { role: 'manager', label: 'Manager', is_mine: false },
    ...overrides,
  }
}

function five(states: Record<string, string> = {}) {
  return ['quote', 'payment', 'artwork', 'production', 'delivery'].map(key => ({
    key,
    label: key[0].toUpperCase() + key.slice(1),
    state: states[key] || 'upcoming',
    entered_at: null,
    exited_at: null,
    duration_seconds: null,
  }))
}

function seven(states: Record<string, string> = {}) {
  return ['quote', 'artwork', 'payment', 'production', 'finishing', 'qc', 'delivery'].map(key => ({
    key,
    label: key,
    state: states[key] || 'upcoming',
    entered_at: null,
    exited_at: null,
    duration_seconds: null,
  }))
}

describe('Job Ticket references', () => {
  it('accepts JT and legacy QR references', () => {
    expect(isTicketReference(JT)).toBe(true)
    expect(isTicketReference(QR)).toBe(true)
    expect(isTicketReference('JT-7')).toBe(true)
    expect(isTicketReference('MJ-20261230-0007')).toBe(false)
    expect(isLegacyTicketReference(QR)).toBe(true)
    expect(isLegacyTicketReference(JT)).toBe(false)
  })

  it('prefers the server canonical reference and never invents JT from a bare QR', () => {
    expect(ticketReference({ ticket_reference: JT, reference: QR })).toBe(JT)
    expect(ticketReference({ quote: { code: QR } })).toBe(QR)
    expect(legacyTicketReferences({ legacy_references: [QR], quote: { code: QR } })).toEqual([QR])
  })

  it('builds canonical role routes with encoded references and preserved query', () => {
    expect(jobTicketRoute('buyer', JT)).toBe(`/buyer/tickets/${JT}`)
    expect(jobTicketRoute('printer', QR, { tab: 'chat' })).toEqual({ path: `/printer/tickets/${QR}`, query: { tab: 'chat' } })
    expect(jobTicketRoute('unknown', JT)).toBe(`/buyer/tickets/${JT}`)
  })
})

describe('Five customer-facing stages', () => {
  it('keeps canonical five-stage server state and order', () => {
    const result = customerTicketStages(ticket(five({ quote: 'done', payment: 'current' })))
    expect(result.stages.map(s => s.key)).toEqual(['quote', 'payment', 'artwork', 'production', 'delivery'])
    expect(result.stages.map(s => s.state)).toEqual(['done', 'current', 'upcoming', 'upcoming', 'upcoming'])
    expect(result.currentKey).toBe('payment')
    expect(result.currentIndex).toBe(1)
    expect(result.stageCount).toBe(5)
  })

  it('folds finishing and QC into Production without adding customer stages', () => {
    const result = customerTicketStages(ticket(seven({
      quote: 'done', payment: 'done', artwork: 'done',
      production: 'done', finishing: 'current', qc: 'upcoming',
    })))
    expect(result.stages.map(s => s.key)).toEqual(['quote', 'payment', 'artwork', 'production', 'delivery'])
    expect(result.stages[3].state).toBe('current')
    expect(result.currentKey).toBe('production')
    expect(result.overlays.finishing?.state).toBe('current')
    expect(result.overlays.qc?.state).toBe('upcoming')
  })

  it('marks Production done only when production, finishing and QC are all done', () => {
    const result = customerTicketStages(ticket(seven({
      quote: 'done', payment: 'done', artwork: 'done',
      production: 'done', finishing: 'done', qc: 'current',
    })))
    expect(result.stages[3].state).toBe('current')
    expect(result.completed).toBe(false)
  })

  it('preserves out-of-order truth when payment is done before artwork approval', () => {
    const result = customerTicketStages(ticket(seven({
      quote: 'done', artwork: 'current', payment: 'done',
    })))
    expect(result.stages[1].state).toBe('done')
    expect(result.stages[2].state).toBe('current')
    expect(result.currentKey).toBe('artwork')
  })

  it('maps legacy five-milestone keys onto the canonical five', () => {
    const legacy = [
      { key: 'quote_accepted', state: 'done' },
      { key: 'artwork_approval', state: 'current' },
      { key: 'production', state: 'upcoming' },
      { key: 'qc', state: 'upcoming' },
      { key: 'delivery', state: 'upcoming' },
    ]
    const result = customerTicketStages(ticket(legacy, { current_stage_key: 'artwork_approval' }))
    expect(result.stages.map(s => s.state)).toEqual(['done', 'upcoming', 'current', 'upcoming', 'upcoming'])
    expect(result.currentKey).toBe('artwork')
  })
})

describe('Current action and waiting state', () => {
  it('uses server attention for the viewer-specific action', () => {
    const t = ticket(five({ quote: 'current' }), {
      attention: { needs_you: true, reasons: [{ code: 'approve_quote', label: 'Approve your quote' }] },
      next_action: { code: 'approve_quote', label: 'Approve your quote', actor: 'buyer' },
      owner: { role: 'buyer', label: 'You', is_mine: true },
    })
    const action = ticketCurrentAction(t, 'buyer')
    expect(action.needsYou).toBe(true)
    expect(action.label).toBe('Approve your quote')
    expect(action.tone).toBe('needs')
  })

  it('identifies who has the ball when the current user has no action', () => {
    const t = ticket(five({ quote: 'current' }), {
      attention: { needs_you: false },
      next_action: { code: 'none', label: 'Waiting for manager review', actor: 'manager' },
      owner: { role: 'manager', label: 'Your print manager', is_mine: false },
    })
    const action = ticketCurrentAction(t, 'buyer')
    expect(action.needsYou).toBe(false)
    expect(action.waitingOn).toBe('Your print manager')
    expect(action.tone).toBe('waiting')
  })

  it('never marks a public viewer as needing to act', () => {
    const t = ticket(five({ quote: 'current' }), { attention: { needs_you: true } })
    expect(ticketCurrentAction(t, 'public').needsYou).toBe(false)
  })

  it('derives NEW strictly from backend read state', () => {
    expect(ticketBadges({ ticket: ticket(five()), quote: { created_at: new Date().toISOString() } }).isNew).toBe(false)
    expect(ticketBadges({ ticket: ticket(five()), quote: { is_new: true } }).isNew).toBe(true)
  })
})

describe('Unified timeline', () => {
  it('merges timeline and thread chronologically without duplicating shared events', () => {
    const payload = {
      timeline: [
        { id: 10, type: 'order_event', title: 'Payment confirmed', at: '2026-12-30T10:00:00Z', actor_role: 'system' },
        { id: 11, type: 'order_event', title: 'Parcel dispatched', at: '2026-12-30T12:00:00Z', actor_role: 'printer' },
      ],
      thread: [
        { id: 3, type: 'message', title: 'Message', body: 'Hello', at: '2026-12-30T09:00:00Z', actor_role: 'buyer' },
        { id: 10, type: 'order_event', title: 'Payment confirmed', at: '2026-12-30T10:00:00Z', actor_role: 'system' },
        { id: 4, type: 'history', title: 'Action recorded', at: '2026-12-30T11:00:00Z', actor_role: 'manager' },
      ],
    }
    const items = ticketTimeline(payload, 'buyer')
    expect(items.map(i => i.title)).toEqual(['Message', 'Payment confirmed', 'Parcel dispatched'])
    expect(ticketTimeline(payload, 'buyer', 'desc').map(i => i.title)).toEqual(['Parcel dispatched', 'Payment confirmed', 'Message'])
  })

  it('keeps internal operational notes for managers but not buyers', () => {
    const payload = {
      timeline: [{ id: 1, title: 'Stage started', at: '2026-12-30T09:00:00Z' }],
      thread: [{ id: 2, title: 'Internal note', metadata: { internal: true }, at: '2026-12-30T10:00:00Z' }],
    }
    expect(ticketTimeline(payload, 'buyer')).toEqual([])
    expect(ticketTimeline(payload, 'manager').map(i => i.title)).toEqual(['Stage started', 'Internal note'])
  })
})
