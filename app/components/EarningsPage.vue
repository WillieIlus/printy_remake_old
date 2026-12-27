<script setup lang="ts">
import { payoutNextAction, payoutStateLabel } from '~/utils/payout'

const props = defineProps<{ role: 'manager' | 'printer' }>()
const auth = useAuth()
const summary = useResource(() => (props.role === 'manager' ? api('manager-money/summary/') : Promise.resolve(null)))
const payouts = useResource(() => api('payouts/mine/'))
const rows = computed<any[]>(() => asList(payouts.data.value))
const settingsPath = computed(() => `/${props.role}/settings?verify_phone=1`)

const accountPhone = computed(() => {
  const fromApi = payouts.data.value?.account_phone
  if (fromApi?.status) return fromApi
  if (!auth.loaded.value || !auth.user.value) return null
  const user = auth.user.value
  return {
    status: !user.phone ? 'missing' : user.is_phone_verified ? 'verified' : 'unverified',
    next_action: !user.phone ? 'Add a phone number in Settings, then verify it.' : 'Verify this number in Settings.',
  }
})
const phoneNotice = computed(() => {
  if (!accountPhone.value || accountPhone.value.status === 'verified') return ''
  if (accountPhone.value.status === 'missing') return 'No phone number is saved on this account. Add and verify one in Settings.'
  return 'Your saved phone number is not verified. Verify it in Settings; a stored number is not proof of ownership.'
})

function sumAmount(predicate: (row: any) => boolean) {
  return rows.value.filter(predicate).reduce((total, row) => total + Number(row.amount || 0), 0)
}
const paidTotal = computed(() => sumAmount((row) => row.status === 'released'))
const unpaidTotal = computed(() => sumAmount((row) => row.status !== 'released'))

function actionFor(row: any) {
  return payoutNextAction(row)
}
function stateFor(row: any) {
  return payoutStateLabel(row)
}
</script>

<template>
  <div>
    <PageHeader title="Earnings" subtitle="Amounts and payout states recorded by Printy. No payout date is promised until the money is released." />
    <StatCards v-if="summary.data.value" class="mb-5" :stats="[
      { label: 'Jobs (30 days)', value: summary.data.value.totals.job_count, to: '/manager/jobs' },
      { label: 'Released (job total)', value: money(summary.data.value.totals.earnings_released), to: '#payouts' },
      { label: 'Held or pending', value: money(summary.data.value.totals.earnings_held_in_escrow), to: '/manager/jobs' },
      { label: 'Fees paid', value: money(summary.data.value.totals.fees_paid), to: '/manager/jobs' },
    ]" />
    <StatCards v-else class="mb-5" :stats="[
      { label: 'Payout rows loaded', value: rows.length, to: '#payouts' },
      { label: 'Paid', value: money(paidTotal), to: '#payouts' },
      { label: 'Not yet paid', value: money(unpaidTotal), to: '#payouts' },
    ]" />

    <p v-if="phoneNotice" class="mb-5 rounded-lg border border-line bg-canvas p-4 text-sm text-ink" role="status">
      {{ phoneNotice }}
      <NuxtLink :to="settingsPath" class="ml-1 font-semibold text-action underline">Open phone verification</NuxtLink>
    </p>

    <section id="payouts" class="app-surface scroll-mt-24 overflow-hidden">
      <h2 class="px-5 pt-5 font-bold text-ink">Payouts</h2>
      <DataState :loading="payouts.loading.value" :error="payouts.error.value" :empty="!rows.length" empty-text="No payouts yet." @retry="payouts.reload">
        <ul class="mt-3 space-y-3 px-5 pb-5">
          <li v-for="p in rows" :key="p.id" class="rounded-lg border border-line p-4">
            <div class="flex justify-between gap-3">
              <NuxtLink v-if="p.job_id" :to="`/${role}/jobs/${p.job_id}`" class="font-semibold text-ink underline">{{ p.job_reference || `Payout ${p.id}` }}</NuxtLink>
              <span v-else class="font-semibold text-ink">{{ p.job_reference || `Payout ${p.id}` }}</span>
              <b class="tabular-nums text-ink">{{ money(p.amount, p.currency) }}</b>
            </div>
            <p class="mt-1 text-xs text-muted">{{ words(p.recipient_role) }} · Payout {{ p.id }}</p>
            <div class="mt-2"><StatusBadge :status="p.status" :label="stateFor(p)" /></div>
            <p class="mt-2 text-sm text-ink">{{ actionFor(p) }}</p>
            <p v-if="p.waiting_detail" class="mt-1 text-xs text-muted">{{ p.waiting_detail }}</p>
            <p v-if="p.dispute_open && p.status !== 'released'" class="mt-1 text-sm text-danger">Open dispute: this payout is held.</p>
            <p v-if="p.payout_hold && p.status !== 'released'" class="mt-1 text-sm text-danger">A payout hold is active.</p>
            <p v-if="p.phone_verification_warning" class="mt-1 text-xs text-amber-700">
              {{ p.phone_verification_warning }} <NuxtLink :to="settingsPath" class="underline">Verify in Settings</NuxtLink>
            </p>
            <p v-if="p.transfer_reference" class="mt-2 text-xs text-muted">Transfer reference: {{ p.transfer_reference }}</p>
            <p v-if="p.released_at" class="mt-1 text-xs text-muted">Released {{ dateTime(p.released_at) }}</p>
          </li>
        </ul>
      </DataState>
    </section>
  </div>
</template>
