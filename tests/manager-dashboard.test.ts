import { describe, expect, it } from 'vitest'
import {
  activeJobCount, activityItems, completedThisWeek, formatClock, formatQuantity, isOverdue, jobCode,
  managerStages, needsYou, nextAction, overdueSeconds, productionSteps, progressPercent,
  productFor, quantityFor, remainingClock, remainingLabel, unreadNotificationCount, weekStartNairobi,
} from '../app/utils/managerDashboard'

const stages = [
  { key: 'quote', label: 'Quote', state: 'done', entered_at: '2026-12-20T08:00:00Z', exited_at: '2026-12-20T09:00:00Z' },
  { key: 'artwork', label: 'Artwork', state: 'done', entered_at: '2026-12-20T09:00:00Z', exited_at: '2026-12-20T10:00:00Z' },
  { key: 'payment', label: 'Payment', state: 'done', entered_at: '2026-12-20T10:00:00Z', exited_at: '2026-12-20T11:00:00Z' },
  { key: 'production', label: 'Production', state: 'current', entered_at: '2026-12-21T08:00:00Z', exited_at: null },
  { key: 'finishing', label: 'Finishing', state: 'upcoming', entered_at: null, exited_at: null },
  { key: 'qc', label: 'Quality check', state: 'upcoming', entered_at: null, exited_at: null },
  { key: 'delivery', label: 'Delivery', state: 'upcoming', entered_at: null, exited_at: null },
]

describe('manager dashboard projections', () => {
  it('keeps the reference six-stage rail without dropping Finishing from production', () => {
    const job = { ticket: { stages } }
    expect(managerStages(job).map((stage) => stage.key)).toEqual(['quote', 'artwork', 'payment', 'production', 'qc', 'delivery'])
    expect(productionSteps(job).map((stage) => stage.key)).toEqual(['production', 'finishing', 'qc'])
    expect(productionSteps(job)[1]).toMatchObject({ label: 'Finishing', state: 'upcoming', stateLabel: 'Waiting' })
  })

  it('uses overall ticket progress before the legacy workflow projection', () => {
    expect(progressPercent({ ticket: { progress: { percent: '70.4' } }, workflow: { progress: { percent: 10 } } })).toBe(70)
    expect(progressPercent({ ticket: { progress: { percent: 140 } } })).toBe(100)
    expect(progressPercent({ ticket: { progress: { percent: null } } })).toBeNull()
  })

  it('uses the API attention flag instead of treating ownership as an action', () => {
    expect(needsYou({ ticket: { owner: { is_mine: true } }, next_step: { is_mine: true, next_action: { key: 'approve' } }, attention: { needs_you: false } })).toBe(false)
    expect(needsYou({ attention: { needs_you: true } })).toBe(true)
    expect(needsYou({ next_step: { is_mine: true, next_action: { key: 'approve' } } })).toBe(true)
    expect(needsYou({ next_step: { is_mine: true, next_action: { key: 'none' } } })).toBe(false)
  })

  it('honours terminal and waiting-on-buyer overdue rules', () => {
    expect(isOverdue({ status: 'completed', is_late: true, lateness_minutes: 30 })).toBe(false)
    expect(isOverdue({ is_late: true, ticket: { overdue_level: 'waiting_on_buyer' } })).toBe(false)
    expect(isOverdue({ is_late: true, ticket: { overdue_level: 'overdue' } })).toBe(true)
    expect(isOverdue({ is_late: true, lateness_minutes: 90 })).toBe(true)
    expect(isOverdue({ is_late: true, next_step: { overdue_level: 'none' } })).toBe(true)
    expect(isOverdue({ lateness_minutes: 0, workflow: { progress: { late_minutes: 30 } } })).toBe(true)
  })

  it('starts the completion week at Monday midnight in Nairobi', () => {
    const mondayJustAfterMidnight = new Date('2026-12-27T21:30:00Z') // Monday 00:30 in Nairobi
    expect(weekStartNairobi(mondayJustAfterMidnight).toISOString()).toBe('2026-12-27T21:00:00.000Z')
    const sundayNight = new Date('2026-12-27T20:00:00Z') // Sunday 23:00 in Nairobi
    expect(weekStartNairobi(sundayNight).toISOString()).toBe('2026-12-20T21:00:00.000Z')
  })

  it('uses the backend unread notification field and never invents unread messages', () => {
    expect(unreadNotificationCount({ counts: { unread_notifications: 4, unread_messages: 99 } })).toBe(4)
    expect(unreadNotificationCount({ counts: { unread_messages: 99 } })).toBeNull()
    expect(unreadNotificationCount(null)).toBeNull()
  })

  it('counts active jobs from the selected role’s own list', () => {
    const rows = [
      { id: 1, status: 'in_production' },
      { id: 2, status: 'completed' },
      { id: 3, status: 'cancelled' },
      { id: 4, status: 'disputed' },
    ]
    expect(activeJobCount(rows)).toBe(2)
    expect(activeJobCount([])).toBe(0)
    expect(activeJobCount(null)).toBeNull()
  })

  it('counts only real completions in the current Nairobi week', () => {
    const now = new Date('2026-12-27T21:30:00Z')
    const rows = [
      { workflow: { completed_at: '2026-12-27T21:00:00Z' } },
      { workflow: { completed_at: '2026-12-27T20:59:59Z' } },
      { workflow: { completed_at: '2026-12-27T21:30:01Z' } },
      { workflow: { completed_at: null } },
    ]
    expect(completedThisWeek(rows, now)).toBe(1)
    expect(completedThisWeek([{ completed_at: '2026-12-27T21:15:00Z' }], now)).toBe(1)
    expect(completedThisWeek([{ status: 'completed' }], now)).toBeNull()
    expect(completedThisWeek([], now)).toBe(0)
    expect(completedThisWeek(null, now)).toBeNull()
  })

  it('uses canonical detail quantity and the source request quantity on list rows', () => {
    const quote = { client_request: { quantity: '1000' } }
    expect(quantityFor({}, quote, { canonical: { quantity: '500' } })).toBe(500)
    expect(quantityFor({}, quote, { canonical: { quantity: null, spec_summary: { quantity: 250 } } })).toBe(250)
    expect(quantityFor({}, quote, null)).toBe(1000)
    expect(quantityFor({}, null, null)).toBeNull()
    expect(formatQuantity(1000)).toBe('1,000')
    expect(formatQuantity(null)).toBe('—')
  })

  it('does not invent missing product labels or job references', () => {
    expect(productFor({}, null, null)).toBe('—')
    expect(productFor({ product_label: 'business_cards' }, null, null)).toBe('Business cards')
    expect(jobCode({}, null, null)).toBe('—')
    expect(jobCode({ code: 'JOB-0042' }, null, null)).toBe('JOB-0042')
  })

  it('shows an overdue clock from the server overdue duration', () => {
    const job = {
      is_late: true,
      ticket: {
        overdue_level: 'overdue',
        server_now: '2026-12-28T12:00:00Z',
        due_at: '2026-12-28T10:59:00Z',
        progress: { remaining_seconds: 0, overdue_seconds: 3661 },
      },
    }
    expect(isOverdue(job)).toBe(true)
    expect(overdueSeconds(job)).toBe(3661)
    expect(remainingClock(job)).toBe('Overdue 01:01:01')
    expect(remainingLabel(job)).toBe('Overdue 1h 1m')
    expect(formatClock(3661)).toBe('01:01:01')
  })

  it('uses stored late minutes when no exact overdue duration is present', () => {
    const job = { is_late: true, lateness_minutes: 90 }
    expect(overdueSeconds(job)).toBe(5400)
    expect(remainingClock(job)).toBe('Overdue 01:30:00')
  })

  it('does not turn a due date without a clock into a countdown', () => {
    const job = { timing: { due_date: '2026-12-28T12:00:00Z' } }
    expect(remainingClock(job)).toBe('—')
    expect(remainingLabel(job)).toMatch(/^Due /)
  })

  it('distinguishes completed and cancelled rows in the job list', () => {
    expect(remainingLabel({ status: 'completed', ticket: { progress: { remaining_seconds: 0 } } })).toBe('Completed')
    expect(remainingLabel({ status: 'cancelled' })).toBe('—')
  })

  it('reads the resolved next action and actor from the API shape', () => {
    const action = nextAction(
      { ticket: { next_action: { code: 'pass_qc', label: 'Pass QC', actor: 'manager', target: '/app/manager/jobs/7' } } },
      null,
    )
    expect(action).toEqual({ code: 'pass_qc', label: 'Pass QC', actor: 'manager', target: '/app/manager/jobs/7' })
  })

  it('keeps the card thread chronological and returns the latest four newest first', () => {
    const thread = ['2026-12-28T10:00:00+03:00', '2026-12-28T07:00:00Z', '2026-12-28T08:00:00Z', '2026-12-28T09:00:00Z', '2026-12-28T11:00:00Z']
      .map((at, index) => ({ id: index + 1, at, title: `Event ${index + 1}` }))
    expect(activityItems({ thread }).map((item) => item.id)).toEqual([5, 4, 3, 2])
  })

  it('marks the current production stage overdue without losing Finishing', () => {
    const job = { ticket: { overdue_level: 'overdue', stages } }
    const production = productionSteps(job)
    expect(production[0]).toMatchObject({ key: 'production', state: 'overdue', stateLabel: 'Overdue' })
    expect(production.map((stage) => stage.key)).toContain('finishing')
  })
})
