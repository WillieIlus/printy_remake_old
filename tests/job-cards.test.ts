import { describe, expect, it } from 'vitest'
import {
  buyerArtworkConfirmationRequired,
  buyerArtworkUploadRequired,
  buyerPaymentRequired,
  buyerReceiptRequired,
  jobCardAction,
  managerArtworkReviewRequired,
  managerArtworkUploadRequired,
  printerProofRequired,
  roleOwnsJobCardAction,
} from '../app/utils/jobCards'

describe('role job card action projections', () => {
  it('reads the existing nested action shapes', () => {
    expect(jobCardAction({ next_step: { next_action: { code: 'accept_quote', actor: 'client' } } })).toEqual({
      code: 'accept_quote', actor: 'client', isMine: undefined,
    })
    expect(jobCardAction({ printer_action: { action: 'upload_proof', label: 'Upload proof' } }).code).toBe('upload_proof')
    expect(jobCardAction({
      next_action: { code: 'none', actor: 'manager' },
      next_step: { next_action: { code: 'pay', actor: 'buyer' } },
    }).code).toBe('pay')
  })

  it('does not let a missing actor override an explicit non-mine flag', () => {
    expect(roleOwnsJobCardAction('buyer', { code: 'pay', actor: '', isMine: false })).toBe(false)
    expect(roleOwnsJobCardAction('buyer', { code: 'pay', actor: 'manager', isMine: true })).toBe(false)
  })

  it('opens managed-job payment only for an open buyer payment state', () => {
    const job = { status: 'awaiting_payment', payment_status: 'awaiting_payment', next_step: { code: 'accept_quote', actor: 'buyer' } }
    expect(buyerPaymentRequired(job)).toBe(true)
    expect(buyerPaymentRequired({ ...job, next_step: { code: 'accept_quote', actor: 'manager' } })).toBe(false)
    expect(buyerPaymentRequired({ ...job, next_step: { code: 'confirm_delivery', actor: 'buyer' } })).toBe(false)
    expect(buyerPaymentRequired({ ...job, next_step: { code: 'none', actor: 'buyer' } })).toBe(true)
    expect(buyerPaymentRequired({ ...job, next_step: { code: 'none', actor: 'manager' } })).toBe(false)
    expect(buyerPaymentRequired({ ...job, payment_confirmed: true })).toBe(false)
    expect(buyerPaymentRequired({ ...job, status: 'completed' })).toBe(false)
  })

  it('keeps delivered open for receipt confirmation but not completed jobs', () => {
    expect(buyerReceiptRequired({ status: 'delivered' })).toBe(true)
    expect(buyerReceiptRequired({ status: 'delivered', next_step: { code: 'confirm_delivery', actor: 'buyer' } })).toBe(true)
    expect(buyerReceiptRequired({ status: 'completed' })).toBe(false)
    expect(buyerReceiptRequired({ status: 'delivered', next_step: { code: 'none', actor: 'manager' } })).toBe(false)
    expect(buyerReceiptRequired({ status: 'delivered', dispute_open: true })).toBe(false)
    expect(buyerReceiptRequired({ status: 'delivered' }, { status: 'completed' })).toBe(false)
  })

  it('uses the server artwork confirmation state, not an upload flag', () => {
    expect(buyerArtworkConfirmationRequired({ artwork_confirmation: { state: 'requested' } })).toBe(true)
    expect(buyerArtworkConfirmationRequired({ artwork_confirmation: { state: 'approved' }, artwork_missing: true })).toBe(false)
    expect(buyerArtworkConfirmationRequired({ artwork_confirmation: { state: 'requested' }, status: 'completed' })).toBe(false)
  })

  it('keeps legacy artwork flags but respects the current role owner', () => {
    expect(buyerArtworkUploadRequired({ artwork_missing: true })).toBe(true)
    expect(buyerArtworkUploadRequired({ artwork_missing: true, next_step: { code: 'none', actor: 'manager' } })).toBe(false)
    expect(buyerArtworkUploadRequired({ artwork_required: true, artwork_approved: true })).toBe(false)
    expect(managerArtworkUploadRequired({ artwork_missing: true, next_action: { code: 'upload_artwork', actor: 'manager' } })).toBe(true)
    expect(managerArtworkUploadRequired({ artwork_missing: true, next_action: { code: 'upload_artwork', actor: 'buyer' } })).toBe(false)
    expect(managerArtworkReviewRequired({ artwork_uploaded: true, artwork_approved: false, next_action: { code: 'none', actor: 'buyer' } })).toBe(false)
    expect(managerArtworkReviewRequired({ artwork_required: false }, { artwork_uploaded: true, artwork_approved: false })).toBe(true)
    expect(managerArtworkUploadRequired({ next_action: { code: 'review_artwork', actor: 'manager' } })).toBe(true)
    expect(managerArtworkReviewRequired({ next_action: { code: 'review_artwork', actor: 'manager' } })).toBe(true)
    expect(managerArtworkReviewRequired({ next_action: { code: 'approve_artwork', actor: 'manager' } })).toBe(true)
    expect(managerArtworkUploadRequired({ next_action: { code: 'approve_artwork', actor: 'manager' } })).toBe(false)
  })

  it('requires an explicit printer proof permission', () => {
    expect(printerProofRequired({ managed_job_status: 'finishing', next_allowed_actions: ['upload_proof'] })).toBe(true)
    expect(printerProofRequired({ managed_job_status: 'finishing', printer_action: { action: 'upload_proof' } })).toBe(true)
    expect(printerProofRequired({ managed_job_status: 'finishing', next_allowed_actions: ['mark_ready'] })).toBe(false)
    expect(printerProofRequired({ managed_job_status: 'delivered', next_allowed_actions: ['upload_proof'] })).toBe(false)
    expect(printerProofRequired({ managed_job_status: 'ready', next_allowed_actions: ['mark_ready'], printer_action: { action: 'upload_proof' } })).toBe(false)
  })
})
