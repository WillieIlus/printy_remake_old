<script setup lang="ts">
import { isNewQuoteRequest, quoteRequestTime } from '~/utils/quoteRequest'

const props = defineProps<{ role: 'buyer' | 'manager'; limit?: number; client?: string }>()
const { changed } = useLive()
const { data, error, loading, reload } = useResource<any>(async () => {
  if (props.role === 'manager') return { quotes: asList(await api('dashboard/partner/quotes/')), drafts: [] }
  const [quotes, draftFeed] = await Promise.all([
    api('dashboard/client/quotes/'),
    // Drafts live in the calculator workflow, not the submitted-quote feed.
    // A failure here must not hide quotes the buyer can already see.
    api('calculator/buyer-quotes/').catch(() => []),
  ])
  return {
    quotes: asList(quotes),
    drafts: asList(draftFeed).filter((item: any) => item.item_type === 'draft' && item.draft).map((item: any) => item.draft),
  }
})
// One authenticated socket/Redis invalidation feed refreshes this card list.
// The APIs remain authoritative; no browser Redis connection or credentials.
watchLiveChanges(changed, () => { void reload() })
// The server shows a manager only the first name until the client has paid, so "Amina" and "Amina Otieno" are the same client.
function isClient(name?: string) {
  const [a, b] = [name, props.client].map(n => String(n || '').trim().toLowerCase()) as [string, string]
  return a === b || a.startsWith(`${b} `) || (!!a && b.startsWith(`${a} `))
}
function quoteMeta(q: any) {
  const ownership = q.manager_ownership
  const owner = props.role === 'manager'
    ? q.customer_name
    : ownership
      ? (ownership.has_manager ? ownership.manager_name || 'Manager assigned' : 'No manager assigned')
      : q.assigned_manager?.is_printy_fallback
        ? 'No manager assigned'
        : q.assigned_manager?.display_name || q.assigned_manager_name || 'No manager assigned'
  const next = q.next_step?.label || q.next_step?.next_action?.label || ownership?.next_step?.label
  return [owner, next].filter(Boolean).join(' · ')
}
const rows = computed(() => {
  const quoteRows = asList(data.value?.quotes).filter(q => !props.client || isClient(q.customer_name)).map(q => ({
    id: q.id,
    to: `/${props.role}/quotes/${q.id}`,
    title: `${q.code || q.reference || q.request_reference} · ${words(q.product || q.request_snapshot?.product_type) || 'Print request'}`,
    meta: quoteMeta(q),
    amount: q.client_total || q.latest_response?.total ? money(q.client_total || q.latest_response?.total) : undefined,
    ...quoteStatus(q),
    flag: q.needs_attention || q.next_step?.is_mine || q.manager_ownership?.is_overdue,
    // Unread also means a later revision. Only an unread request whose first
    // quote has not been sent is labelled NEW; revisions keep status indicators.
    isNew: isNewQuoteRequest(q),
    at: quoteRequestTime(q),
  }))
  const draftRows = asList(data.value?.drafts).map((draft: any) => {
    const inputs = draft.calculator_inputs_snapshot || {}
    const product = words(inputs.product_type) || draft.title || 'Print request'
    return {
      id: `draft-${draft.id}`,
      to: `/quote?draft=${draft.id}`,
      title: `${draft.draft_reference || 'Saved quote'} · ${product}`,
      meta: 'Unsent quote · Continue where you left off',
      status: 'draft',
      label: 'Saved',
      flag: true,
      at: draft.updated_at || draft.created_at,
    }
  })
  return [...draftRows, ...quoteRows].slice(0, props.limit || 500)
})
const { query, stage, stages, shown } = useListFilter(rows)
</script>
<template>
  <DataState :loading="loading" :error="error" :empty="!rows.length" :empty-text="role === 'buyer' ? 'You have no quote requests yet.' : client ? `No quote requests from ${client}.` : 'No quote requests are assigned to you.'" @retry="reload">
    <ListFilter v-if="!limit && rows.length > 1" v-model:query="query" v-model:stage="stage" :stages="stages" />
    <RecordList :rows="shown" />
    <p v-if="!shown.length" class="px-5 py-8 text-center text-sm text-muted">Nothing matches. Clear the search to see everything.</p>
  </DataState>
</template>
