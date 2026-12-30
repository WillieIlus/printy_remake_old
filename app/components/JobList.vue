<script setup lang="ts">
import { ticketRouteFor } from '~/utils/jobTicket'
const props = defineProps<{ role: 'buyer' | 'manager' | 'printer'; limit?: number }>()
const { changed } = useLive()
const PATHS = { buyer: 'dashboard/client/tracked-jobs/', manager: 'dashboard/partner/jobs/', printer: 'shop/assignments/' }
// "My jobs" keeps finished orders. The short list on the overview shows running ones only.
const { data, error, loading, reload } = useResource(() => api(PATHS[props.role], { query: props.role === 'buyer' && !props.limit ? { history: 1 } : {} }))
// Refresh job cards from the same server-side invalidation feed as quotes.
watchLiveChanges(changed, () => { void reload() })
const rows = computed(() => asList(data.value).slice(0, props.limit || 500).map(j => {
  if (props.role === 'buyer') return { id: j.id, to: ticketRouteFor('buyer', j) || `/buyer/jobs/${j.id}`, title: `${j.job_code} · ${j.short_title || j.title}`, meta: j.due_at ? `Due ${dateTime(j.due_at)}` : j.stage_note, ...jobStage(j), flag: (j.can_confirm_completion && !!j.handover_code) || j.artwork_required, at: j.updated_at || j.created_at }
  if (props.role === 'printer') return { id: j.id, to: ticketRouteFor('printer', j) || `/printer/jobs/${j.managed_job}`, title: `${j.quote_request_reference || j.managed_reference} · ${productName(j.canonical?.spec_summary?.product_type) || 'Print job'}`, meta: j.canonical?.quantity ? `${j.canonical.quantity} units` : '', amount: money(j.payout_amount), ...printerStage(j), flag: j.needs_attention, at: j.updated_at || j.created_at }
  const stage = j.ticket?.stages?.find((s: any) => s.state === 'current')
  const production = j.ticket?.stages?.find((s: any) => s.key === 'production')
  const qcOverlay = production?.overlays?.qc || j.ticket?.overlays?.qc
  const inQc = stage?.key === 'qc' || ['current', 'overdue', 'in_progress'].includes(qcOverlay?.state || qcOverlay?.status)
  return { id: j.id, to: ticketRouteFor('manager', j) || `/manager/jobs/${j.id}`, title: `${j.ticket_reference || j.code || j.reference} · ${words(j.product_label)}`, meta: [j.client_name, j.next_step?.next_action?.label].filter(Boolean).join(' · '), status: inQc ? 'qc' : j.status, label: inQc ? (qcOverlay?.label || stage?.label || 'Quality check') : stage?.label, flag: j.next_step?.is_mine, at: j.updated_at || j.created_at }
}))
const { query, stage, stages, shown } = useListFilter(rows)
</script>
<template>
  <DataState :loading="loading" :error="error" :empty="!rows.length" empty-text="No jobs yet. A job starts once a quote has been paid." @retry="reload">
    <ListFilter v-if="!limit && rows.length > 1" v-model:query="query" v-model:stage="stage" :stages="stages" />
    <RecordList :rows="shown" />
    <p v-if="!shown.length" class="px-5 py-8 text-center text-sm text-muted">Nothing matches. Clear the search to see everything.</p>
  </DataState>
</template>
