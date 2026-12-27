<script setup lang="ts">
const row = (q: any) => ({
  id: q.id,
  to: `/admin/quotes/requests/${q.id}`,
  title: `${q.reference} · ${q.customer_name || ''}`,
  meta: [q.assigned_manager_name, q.manager_response_state ? words(q.manager_response_state) : '', q.manager_response_by ? `Response by ${dateTime(q.manager_response_by)}` : '', dateTime(q.created_at)].filter(Boolean).join(' · '),
  status: q.status,
  label: q.status_label,
  flag: q.manager_response_state === 'overdue',
})
</script>
<template><AppShell><AdminList title="Quote requests" path="admin/quote-requests/" :row="row" /></AppShell></template>
