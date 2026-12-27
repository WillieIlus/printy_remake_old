<script setup lang="ts">
import { payoutNextAction } from '~/utils/payout'
// Payouts that M-Pesa rejected (retry) or that the server flagged for a person to check (approve).
const list = useResource(async () => {
  const [failed, review] = await Promise.all(['failed', 'needs_review'].map(status => api('admin/payouts/', { query: { status } })))
  return [...asList(review), ...asList(failed)]
})
const rows = computed<any[]>(() => list.data.value || [])
const reasons = reactive<Record<number, string>>({})
const notPaid = reactive<Record<number, boolean>>({})
const { busy, run } = useAction()
const toast = useToast()
const possiblyPaidReasons = new Set(['ambiguous_send_result', 'result_timeout', 'b2c_queue_timeout'])
const possiblyPaid = (p: any) => possiblyPaidReasons.has(p.waiting_reason)
const isReview = (p: any) => p.status === 'needs_review' || !!p.can_approve
const actionFor = (p: any) => payoutNextAction(p, { admin: true })

async function act(p: any, action: 'approve' | 'retry') {
  if (action === 'approve' && possiblyPaid(p) && !notPaid[p.id]) {
    toast.show('Check the M-Pesa statement and confirm that this money has not already been sent.', 'error')
    return
  }
  const amount = money(p.amount, p.currency)
  if (!window.confirm(action === 'approve' ? `Approve ${amount} to ${p.recipient_name}?` : `Retry ${amount} to ${p.recipient_name}?`)) return
  const body = action === 'approve'
    ? { reason: reasons[p.id], confirm_amount: p.amount, confirm_not_paid: Boolean(notPaid[p.id]) }
    : { reason: reasons[p.id] }
  if (await run(() => api(`admin/payouts/${p.id}/${action}/`, { method: 'POST', body }), action === 'approve' ? 'Payout approved.' : 'Payout queued again.')) list.reload()
}
</script>

<template>
  <section class="mt-5">
    <h2 class="font-bold text-ink">Payouts needing attention</h2>
    <DataState :loading="list.loading.value" :error="list.error.value" :empty="!rows.length" empty-text="No failed or flagged payouts." @retry="list.reload">
      <ul class="mt-3 space-y-3">
        <li v-for="p in rows" :key="p.id" class="app-surface p-5">
          <div class="flex justify-between gap-3"><b class="text-ink">{{ p.recipient_name || 'No recipient' }}</b><b class="tabular-nums text-ink">{{ money(p.amount, p.currency) }}</b></div>
          <p class="text-sm text-muted">{{ [p.job_reference, words(p.role), p.recipient_phone || 'No phone number', p.phone_status ? `phone: ${p.phone_status}` : ''].filter(Boolean).join(' · ') }}</p>
          <div class="mt-2"><StatusBadge :status="p.status" :label="p.state_label || words(p.status)" /></div>
          <p class="mt-2 text-sm text-ink">{{ actionFor(p) }}</p>
          <p class="mt-1 flex flex-wrap items-center gap-2 text-sm"><span class="text-danger">{{ p.failure_reason || p.waiting_detail || words(p.waiting_reason) }}</span></p>
          <p v-if="p.dispute_open" class="mt-1 text-sm text-danger">Open dispute: do not release or retry until it is resolved.</p>
          <p v-if="p.phone_verification_warning" class="mt-1 text-xs text-amber-700">{{ p.phone_verification_warning }}</p>
          <form class="mt-3 space-y-2" @submit.prevent="act(p, isReview(p) ? 'approve' : 'retry')">
            <input v-model="reasons[p.id]" class="field" aria-label="Reason for the audit log" placeholder="Reason (kept in the audit log)" required>
            <label v-if="isReview(p) && possiblyPaid(p)" class="flex items-start gap-2 text-sm text-ink">
              <input v-model="notPaid[p.id]" type="checkbox" class="mt-0.5 h-4 w-4 accent-[#d64225]" :required="possiblyPaid(p)">I checked M-Pesa: this money has not already been sent.
            </label>
            <button class="btn btn-secondary" :disabled="busy || (isReview(p) && possiblyPaid(p) && !notPaid[p.id])">{{ isReview(p) ? 'Approve payout' : 'Retry payout' }}</button>
          </form>
        </li>
      </ul>
    </DataState>
  </section>
</template>
