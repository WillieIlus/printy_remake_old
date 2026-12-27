import { describe, expect, it } from 'vitest'
import { payoutNextAction, payoutStateLabel, phoneStateFromUser } from '../../app/utils/payout'

describe('phone state', () => {
  it('distinguishes a missing number from a saved, unverified number', () => {
    expect(phoneStateFromUser({})).toBe('missing')
    expect(phoneStateFromUser({ phone: '0712345678' })).toBe('unverified')
    expect(phoneStateFromUser({ phone: '0712345678', is_phone_verified: true })).toBe('verified')
  })
})

describe('payout presentation', () => {
  it('gives a released payout only its recorded action', () => {
    expect(payoutStateLabel({ status: 'released', disbursement_mode: 'manual' })).toBe('Paid')
    expect(payoutNextAction({ status: 'released', disbursement_mode: 'manual' })).toContain('Paid outside Printy')
    expect(payoutNextAction({ status: 'processing' })).toContain('do not start another payout')
  })

  it('prioritizes an open dispute over completion and phone blockers', () => {
    const row = { status: 'pending', dispute_open: true, waiting_reason: 'job_not_completed' }
    expect(payoutStateLabel(row)).toBe('Held for dispute')
    expect(payoutNextAction(row)).toContain('Resolve the open dispute')
  })

  it('keeps a failed payout state visible when a dispute is also open', () => {
    const row = { status: 'failed', dispute_open: true }
    expect(payoutStateLabel(row)).toBe('Failed — review needed')
    expect(payoutNextAction(row)).toContain('do not pay twice')
  })

  it('does not suggest that an ambiguous provider result can be retried', () => {
    const row = { status: 'needs_review', waiting_reason: 'result_timeout' }
    expect(payoutNextAction(row)).toContain('Check the M-Pesa statement')
    expect(payoutNextAction(row)).not.toMatch(/date|within \d+ days/i)
  })

  it('uses an explicit next action from the persisted backend projection', () => {
    expect(payoutNextAction({ next_action: 'Wait for the review team.' })).toBe('Wait for the review team.')
  })

  it('distinguishes receipt confirmation from production and delivery', () => {
    const delivered = {
      status: 'pending',
      waiting_reason: 'job_not_completed',
      job_status: 'delivered',
      state_label: 'Awaiting receipt confirmation',
      next_action: 'Waiting for you to confirm you received the job.',
    }
    const production = {
      status: 'pending',
      waiting_reason: 'job_not_completed',
      job_status: 'in_production',
      state_label: 'In production',
      next_action: 'Wait until production and delivery are finished, then the buyer can confirm receipt.',
    }
    expect(payoutStateLabel(delivered)).toBe('Awaiting receipt confirmation')
    expect(payoutNextAction(delivered)).toContain('confirm you received')
    expect(payoutStateLabel(production)).toBe('In production')
    expect(payoutNextAction(production)).toContain('production and delivery')
  })

  it('upgrades older generic delivery labels without inventing a payout date', () => {
    const row = { status: 'pending', waiting_reason: 'job_not_completed', job_status: 'delivered', state_label: 'Held until delivery' }
    expect(payoutStateLabel(row)).toBe('Awaiting receipt confirmation')
    expect(payoutNextAction(row)).toBe('Waiting for you to confirm you received the job.')
    expect(payoutNextAction(row)).not.toMatch(/date|within \d+ days/i)
  })
})
