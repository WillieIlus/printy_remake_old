import { describe, expect, it } from 'vitest'
import {
  activeJobCount, activityItems, completedJobCount, completedThisWeek, formatClock, formatQuantity,
  inProgressJobCount, isOverdue, jobCode, managerJobListItem, managerStages, managerSummaryCounts,
  needsYou, nextAction, overdueJobCount, overdueSeconds, productionSteps, progressPercent,
  productFor, quantityFor, quoteRequestCount, remainingClock, remainingLabel, unreadNotificationCount,
  weekStartNairobi,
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
  it('keeps the five-stage customer rail without dropping Finishing/QC from production', () => {
    const job = { ticket: { stages } }
    expect(managerStages(job).map((stage) => stage.key)).toEqual(['quote', 'payment', 'artwork', 'production', 'delivery'])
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
    expect(jobCode({ code: 'QR-0042', ticket_reference: 'JT-0042' }, null, null)).toBe('JT-0042')
    expect(jobCode({ code: 'QR-0042' }, null, null)).toBe('QR-0042')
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

  it('recognises the older resolver late level only when no ticket level exists', () => {
    expect(isOverdue({ status: 'in_production', next_step: { overdue_level: 'late' } })).toBe(true)
    expect(isOverdue({ status: 'in_production', next_step: { overdue_level: 'warn' } })).toBe(false)
    expect(isOverdue({ status: 'in_production', ticket: { overdue_level: 'waiting_on_buyer' }, next_step: { overdue_level: 'late' } })).toBe(false)
  })

  it('reconciles all six summary cards to their authoritative records', () => {
    const jobs = [
      { id: 1, status: 'in_production', section: 'in_progress', attention: { needs_you: true }, ticket: { overdue_level: 'on_track' } },
      { id: 2, status: 'finishing', section: 'in_progress', attention: { needs_you: false }, ticket: { overdue_level: 'overdue' } },
      { id: 3, status: 'assigned', section: 'in_progress', attention: { needs_you: false }, ticket: { overdue_level: 'waiting_on_buyer' } },
      { id: 4, status: 'payment_confirmed', section: 'paid', attention: { needs_you: true }, ticket: { overdue_level: 'on_track' } },
      { id: 5, status: 'delivered', section: 'finished', attention: { needs_you: false }, workflow: { completed_at: '2026-12-28T09:00:00Z' }, ticket: { overdue_level: 'on_track' } },
      { id: 6, status: 'completed', section: 'completed', attention: { needs_you: true }, ticket: { overdue_level: 'done' } },
      { id: 7, status: 'cancelled', section: 'paid', attention: { needs_you: true }, ticket: { overdue_level: 'cancelled' } },
      { id: 8, status: 'quoted', section: 'new', attention: { needs_you: true }, ticket: { overdue_level: 'on_track' } },
      { id: 9, status: 'disputed', section: 'in_progress', attention: { needs_you: true }, ticket: { overdue_level: 'on_track' } },
      // A repeated row for job 2 must never double-count any card.
      { id: 2, status: 'finishing', section: 'in_progress', attention: { needs_you: false }, ticket: { overdue_level: 'overdue' } },
    ]
    const quotes = [
      { id: 101, reference: 'QR-101' },
      { id: 102, reference: 'QR-102' },
      { id: 101, reference: 'QR-101' },
      { id: 103, reference: 'QR-103' },
    ]
    const summary = managerSummaryCounts({
      attention: { jobs: 4, quotes: 7 },
      counts: { role: 'partner', counts: { unread_notifications: 3, unread_messages: 99, active_jobs: 8 } },
      jobs,
      jobsLoaded: true,
      quotes,
      quotesLoaded: true,
    })
    // Needs You is the backend attention aggregate for jobs (not quotes, and
    // not a frontend max() — the rows alone would suggest five).
    expect(summary.needsYou).toBe(4)
    // Only backend in_progress jobs 1, 2 and 3: paid awaiting dispatch,
    // finished delivered, completed, cancelled, merely-quoted and disputed
    // rows are excluded, and the duplicate job 2 counts once.
    expect(summary.inProgress).toBe(3)
    expect(inProgressJobCount(jobs)).toBe(3)
    // Received quotes are unique quote requests; the duplicate row is one.
    expect(summary.quotesReceived).toBe(3)
    expect(quoteRequestCount(quotes)).toBe(3)
    // Completed is the completed job only: the delivered job's workflow
    // timestamp does not make it a completed job.
    expect(summary.completed).toBe(1)
    expect(completedJobCount(jobs)).toBe(1)
    // Overdue is the one outstanding ticket-overdue job: waiting-on-buyer is
    // paused, and terminal done/cancelled rows are never overdue.
    expect(summary.overdue).toBe(1)
    expect(overdueJobCount(jobs)).toBe(1)
    // Unread notifications are the counts endpoint's manager notifications,
    // never unread chat messages.
    expect(summary.unreadNotifications).toBe(3)
  })

  it('keeps every summary card empty (not zero) until its source has loaded', () => {
    expect(managerSummaryCounts({ jobsLoaded: false, quotesLoaded: false })).toEqual({
      needsYou: null,
      inProgress: null,
      quotesReceived: null,
      completed: null,
      overdue: null,
      unreadNotifications: null,
    })
    expect(managerSummaryCounts({ attention: {}, counts: { counts: {} }, jobs: [], quotes: [] })).toEqual({
      needsYou: null,
      inProgress: 0,
      quotesReceived: 0,
      completed: 0,
      overdue: 0,
      unreadNotifications: null,
    })
  })

  it('builds a My Jobs list item from the backend projections', () => {
    const item = managerJobListItem({
      id: 42,
      reference: 'MJ-42',
      product_label: 'business_cards',
      client_name: 'Amina',
      status: 'in_production',
      section: 'in_progress',
      updated_at: '2026-12-28T10:00:00Z',
      attention: { needs_you: true },
      ticket: {
        overdue_level: 'on_track',
        progress: { percent: 60 },
        stages: [{ key: 'production', label: 'Production', state: 'current' }],
      },
      next_step: {
        canonical_stage_label: 'Production',
        is_mine: true,
        owner_role: 'manager',
        waiting_label: 'Waiting for the manager',
        next_action: { key: 'advance_production', label: 'Advance production', actor: 'manager' },
      },
    })
    expect(item).toMatchObject({
      id: 42,
      code: 'MJ-42',
      description: 'Business cards',
      client: 'Amina',
      stageLabel: 'Production',
      progress: 60,
      needs: true,
      overdue: false,
      at: '2026-12-28T10:00:00Z',
    })
    expect(item.nextAction).toMatchObject({ code: 'advance_production', label: 'Advance production', actor: 'manager' })
  })

  it('marks the current production stage overdue without losing Finishing', () => {
    const job = { ticket: { overdue_level: 'overdue', stages } }
    const production = productionSteps(job)
    expect(production[0]).toMatchObject({ key: 'production', state: 'overdue', stateLabel: 'Overdue' })
    expect(production.map((stage) => stage.key)).toContain('finishing')
  })
})
