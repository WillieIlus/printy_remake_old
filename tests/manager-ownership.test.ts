import { describe, expect, it } from 'vitest'
import { managerOwnershipForQuote } from '../app/utils/managerOwnership'

describe('manager ownership projection', () => {
  it('shows a verified manager and only the enforced response-by time', () => {
    const ownership = managerOwnershipForQuote({
      assigned_manager: { display_name: 'Amina Manager' },
      manager_ownership: {
        state: 'awaiting_response', has_manager: true, manager_name: 'Amina Manager',
        response_by: '2026-12-25T12:30:00+00:00', next_step: {
          key: 'wait_for_response', label: 'Amina Manager is reviewing your request', description: 'You will see the response here.',
        },
      },
    })
    expect(ownership.manager_name).toBe('Amina Manager')
    expect(ownership.has_manager).toBe(true)
    expect(ownership.response_by).toBe('2026-12-25T12:30:00+00:00')
    expect(ownership.response_by_enforced).toBe(true)
  })

  it('does not turn the Printy fallback or an unassigned request into a person', () => {
    const ownership = managerOwnershipForQuote({
      assigned_manager: { display_name: 'Printy', is_printy_fallback: true },
      manager_ownership: {
        state: 'unmatched', has_manager: false, manager_name: '', response_by: null,
        next_step: { key: 'find_manager', label: 'No manager is available yet', description: 'Your request is saved.' },
      },
    })
    expect(ownership.has_manager).toBe(false)
    expect(ownership.manager_name).toBe('')
    expect(ownership.response_by).toBeNull()
    expect(ownership.next_step.key).toBe('find_manager')
  })

  it('shows a decline without keeping a future response-by promise', () => {
    const ownership = managerOwnershipForQuote({
      status: 'rejected',
      assigned_manager: { display_name: 'Amina Manager' },
      manager_ownership: {
        state: 'declined', has_manager: true, manager_name: 'Amina Manager', response_by: null,
        next_step: { key: 'start_new_request', label: 'Amina Manager declined this request', description: 'Start a new request.' },
      },
    })
    expect(ownership.state).toBe('declined')
    expect(ownership.manager_name).toBe('Amina Manager')
    expect(ownership.response_by).toBeNull()
    expect(ownership.next_step.key).toBe('start_new_request')
  })

  it('keeps the enforced deadline visible when a manager is overdue', () => {
    const ownership = managerOwnershipForQuote({
      manager_ownership: {
        state: 'overdue', has_manager: true, manager_name: 'Amina Manager',
        response_by: '2026-12-25T12:00:00+00:00',
        next_step: { key: 'overdue', label: 'Amina Manager has not responded yet', description: 'Operations has been alerted.' },
      },
    })
    expect(ownership.is_overdue).toBe(true)
    expect(ownership.response_by).toBe('2026-12-25T12:00:00+00:00')
    expect(ownership.next_step.key).toBe('overdue')
  })

  it('keeps an assigned draft pending without a response promise', () => {
    const ownership = managerOwnershipForQuote({
      status: 'draft',
      assigned_manager: { display_name: 'Amina Manager' },
    })
    expect(ownership.state).toBe('pending')
    expect(ownership.has_manager).toBe(true)
    expect(ownership.response_by).toBeNull()
    expect(ownership.next_step.key).toBe('prepare_quote')
  })

  it('never invents a deadline for an older API response', () => {
    const ownership = managerOwnershipForQuote({ assigned_manager: { display_name: 'Legacy Manager' } })
    expect(ownership.manager_name).toBe('Legacy Manager')
    expect(ownership.response_by).toBeNull()
    expect(ownership.next_step.description).toContain('No response-by time')
  })
})
