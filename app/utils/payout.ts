/** Truthful payout presentation fallbacks for older printy_api responses. */
const RECEIPT_WAIT = 'Waiting for you to confirm you received the job.'
const RECEIPT_WAIT_LABEL = 'Awaiting receipt confirmation'
const PRODUCTION_WAIT_LABEL = 'In production'

function awaitingReceipt(row: any): boolean {
  return row?.waiting_reason === 'job_not_completed'
    && String(row?.job_status || '').toLowerCase() === 'delivered'
    && !row?.dispute_open && !row?.payout_hold
}

export function phoneStateFromUser(user: any): 'missing' | 'unverified' | 'verified' {
  if (!user?.phone) return 'missing'
  return user.is_phone_verified ? 'verified' : 'unverified'
}

export function payoutStateLabel(row: any): string {
  if (!row?.dispute_open && !row?.payout_hold && (row?.state_label === 'Held until delivery' || awaitingReceipt(row))) return RECEIPT_WAIT_LABEL
  if (row?.state_label === 'Awaiting job completion') return PRODUCTION_WAIT_LABEL
  if (row?.state_label) return row.state_label
  const status = String(row?.status || 'pending')
  if (status === 'released') return 'Paid'
  if (status === 'processing') return 'M-Pesa processing'
  if (status === 'failed') return 'Failed — review needed'
  if (status === 'needs_review') return 'Needs review'
  if (status === 'on_hold') return 'On hold'
  if (status === 'cancelled') return 'Cancelled'
  if (row?.dispute_open || row?.waiting_reason === 'dispute_open') return 'Held for dispute'
  if (row?.payout_hold || row?.waiting_reason === 'lateness_hold') return 'On hold'
  if (['recipient_phone_missing', 'recipient_phone_invalid', 'recipient_phone_unverified'].includes(row?.waiting_reason)) return 'Phone action needed'
  if (row?.waiting_reason === 'payment_not_verified') return 'Awaiting payment confirmation'
  if (!row?.dispute_open && !row?.payout_hold && awaitingReceipt(row)) return RECEIPT_WAIT_LABEL
  if (row?.waiting_reason === 'job_not_completed') return PRODUCTION_WAIT_LABEL
  return 'Payout pending'
}

export function payoutNextAction(row: any, options: { admin?: boolean } = {}): string {
  // The backend projection is authoritative. These fallbacks keep an older
  // API honest without inventing a date or allowing a duplicate payment.
  if (row?.next_action) {
    if (/held until delivery/i.test(row.next_action) || awaitingReceipt(row)) return RECEIPT_WAIT
    if (/wait until the job is completed/i.test(row.next_action)) return 'Wait until production and delivery are finished, then the buyer can confirm receipt.'
    return row.next_action
  }
  if (row?.status === 'released') return row.disbursement_mode === 'manual'
    ? 'Paid outside Printy. The transfer reference is recorded; no further payout action is needed.'
    : 'Paid. The M-Pesa reference is recorded; no further payout action is needed.'
  if (row?.status === 'processing') return 'M-Pesa is processing this payout. Check the status again later; do not start another payout.'
  if (row?.status === 'needs_review') return options.admin
    ? 'Review the payout and check the M-Pesa statement before approving or retrying it.'
    : 'Printy must review this payout. Check the M-Pesa statement before any retry; you cannot retry it here.'
  if (row?.status === 'failed') return options.admin
    ? 'Review the provider failure, then retry or record a verified external transfer.'
    : 'The payout failed or needs review. Contact Printy support before trying again; do not pay twice.'
  if (row?.status === 'cancelled') return 'This payout was cancelled. Contact Printy support if you expected payment.'
  if (row?.dispute_open || row?.waiting_reason === 'dispute_open') return 'Resolve the open dispute before this payout can be paid.'
  if (row?.status === 'on_hold' || row?.payout_hold || row?.waiting_reason === 'lateness_hold') return 'A payout hold is active. Contact Printy support for the next step.'
  if (['recipient_phone_missing', 'recipient_phone_invalid', 'recipient_phone_unverified'].includes(row?.waiting_reason)) return 'Add, update, or verify your M-Pesa phone number in Settings.'
  if (row?.waiting_reason === 'payment_not_verified') return 'The client payment is not confirmed yet. Do not start another payment while its status is being checked.'
  if (!row?.dispute_open && !row?.payout_hold && (row?.state_label === 'Held until delivery' || awaitingReceipt(row))) return RECEIPT_WAIT
  if (row?.waiting_reason === 'job_not_completed') return 'Wait until production and delivery are finished, then the buyer can confirm receipt.'
  return 'Waiting for Printy to review and release this payout. No payout date is promised yet.'
}
