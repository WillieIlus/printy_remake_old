import { describe, expect, it } from 'vitest'
import {
  adminJobCard, adminOverdueCount, adminUnmatchedCount, isCurrentAdminTrial, normalizeAdminTrial, overdueAdminRequests,
} from '../app/utils/adminDashboard'

describe('admin dashboard API projections', () => {
  it('extracts the actual admin card row without selecting the envelope', () => {
    const row = { id: 7, code: 'MJ-0007', ticket: { progress: { percent: 40 } } }
    const payload = {
      reference: 'MJ-0007',
      card: { id: 'job-card-7', viewer: { role: 'admin' }, jobs: [row] },
    }
    expect(adminJobCard(payload)).toEqual(row)
    expect(adminJobCard({ reference: 'MJ-0007', card: { jobs: [] } })).toMatchObject({ reference: 'MJ-0007' })
    expect(adminJobCard({ id: 8, code: 'legacy' })).toMatchObject({ id: 8, code: 'legacy' })
  })

  it('keeps the legacy reporting trial shape and its sample definitions', () => {
    const legacy = {
      request_count: 3,
      assignment_count: 3,
      unmatched_count: 1,
      responded_count: 2,
      accepted_count: 1,
      declined_count: 1,
      overdue_count: 1,
      pending_count: 0,
      resolved_count: 3,
      response_count: 2,
      median_time_to_first_response_seconds: 90,
      acceptance_rate: 1 / 3,
      response_rate: 2 / 3,
      buyer_quote_acceptance: { accepted: 1, decided: 2, rate: 0.5 },
      managers: [{
        manager_id: 4,
        manager_name: 'Legacy Manager',
        assigned_count: 3,
        responded_count: 2,
        accepted_count: 1,
        declined_count: 1,
        overdue_count: 1,
        pending_count: 0,
        median_time_to_first_response_seconds: 90,
        acceptance_rate: 1 / 3,
        response_rate: 2 / 3,
      }],
    }
    const view = normalizeAdminTrial(legacy, null)
    expect(view).toMatchObject({
      request_count: 3,
      assignment_count: 3,
      accepted_count: 1,
      resolved_count: 3,
      response_count: 2,
      median_time_to_first_response_seconds: 90,
      acceptance_rate: 1 / 3,
      response_rate: 2 / 3,
    })
    expect(view?.managers[0]).toMatchObject({ accepted_count: 1, declined_count: 1, overdue_count: 1 })
    expect(view?.buyer_quote_acceptance?.rate).toBe(0.5)
  })

  it('normalizes the standalone metrics endpoint without inventing missing aggregates', () => {
    const current = {
      response_window_minutes: 30,
      managers: [{
        manager_id: 8,
        manager_name: 'Current Manager',
        assigned_requests: 4,
        responded_requests: 2,
        declined_requests: 1,
        overdue_unanswered: 1,
        pending_in_window: 0,
        median_first_response_seconds: 120,
      }],
      totals: {
        requests: 5,
        unmatched_open: 1,
        never_assigned_open: 1,
        overdue_open: 1,
        responded: 2,
        declined: 1,
      },
    }
    const view = normalizeAdminTrial(null, current)
    expect(view).toMatchObject({
      request_count: 5,
      assignment_count: 4,
      unmatched_count: 1,
      responded_count: 2,
      accepted_count: null,
      declined_count: 1,
      overdue_count: 1,
      resolved_count: null,
      decided_count: 3,
      response_count: 2,
      acceptance_rate: 2 / 3,
      response_rate: 0.5,
    })
    expect(view?.median_time_to_first_response_seconds).toBeNull()
    expect(view?.buyer_quote_acceptance).toBeNull()
    expect(view?.managers[0]).toMatchObject({
      assigned_count: 4,
      responded_count: 2,
      accepted_count: null,
      declined_count: 1,
      overdue_count: 1,
      decided_count: 3,
      median_time_to_first_response_seconds: 120,
      acceptance_basis: 'responded',
      acceptance_rate: 2 / 3,
      response_rate: 0.5,
    })
    expect(view?.totals).toMatchObject({ requests: 5, unmatched_open: 1, overdue_open: 1, responded: 2, declined: 1 })
  })

  it('does not fill missing current-trial values from the legacy contract', () => {
    const current = normalizeAdminTrial(null, {
      totals: { requests: 2 },
      managers: [],
    })
    const legacyReport = {
      manager_ownership: { overdue_count: 9, unmatched_count: 8 },
    }
    expect(isCurrentAdminTrial(current)).toBe(true)
    expect(adminOverdueCount(legacyReport, current)).toBeNull()
    expect(adminUnmatchedCount(legacyReport, current)).toBeNull()
    expect(adminUnmatchedCount({ manager_ownership: { unmatched_count: 8 } }, null)).toBe(8)
    expect(adminOverdueCount({ manager_ownership: { overdue_count: 4 } }, null)).toBe(4)
    const zeroCurrent = normalizeAdminTrial(null, { totals: { overdue_open: 0 }, managers: [] })
    expect(adminOverdueCount(legacyReport, zeroCurrent)).toBe(0)
  })

  it('uses detailed overdue rows when present and otherwise honors request flags', () => {
    const legacy = [{ id: 1, reference: 'QR-1' }]
    expect(overdueAdminRequests({ overdue_requests: legacy }, [{ id: 2 }])).toEqual(legacy)
    const legacyTrial = normalizeAdminTrial({ overdue_count: 1, managers: [] }, null)
    expect(overdueAdminRequests({ overdue_requests: legacy }, [], legacyTrial)).toEqual(legacy)
    expect(overdueAdminRequests(null, [
      { id: 2, manager_response_state: 'overdue' },
      { id: 3, manager_ownership: { is_overdue: true } },
      { id: 4, status: 'submitted' },
      { id: 5, manager_response_overdue: true },
    ]).map((row) => row.id)).toEqual([2, 3, 5])
    const current = normalizeAdminTrial(null, { totals: { requests: 1 }, managers: [] })
    expect(overdueAdminRequests(
      { overdue_requests: [{ id: 9 }] },
      [{ id: 2, manager_response_overdue: true }],
      current,
    ).map((row) => row.id)).toEqual([2])
  })

  it('does not turn an unavailable overdue report into zero', () => {
    expect(adminOverdueCount({ manager_ownership: { overdue_count: 4 } }, null)).toBe(4)
    expect(adminOverdueCount(null, { overdue_count: 2 })).toBe(2)
    expect(adminOverdueCount({}, {})).toBeNull()
  })
})
