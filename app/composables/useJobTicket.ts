import type { JobTicketRole } from '~/utils/jobTicket'
import {
  customerTicketStages,
  legacyTicketReferences,
  ticketBadges,
  ticketCurrentAction,
  ticketReference,
  ticketTimeline,
} from '~/utils/jobTicket'

/** Canonical ticket URL for a role. Accepts JT or legacy QR references. */
export function jobTicketRoute(role: string, reference: string, query?: Record<string, any>) {
  const safeRole = ['buyer', 'manager', 'printer', 'admin'].includes(role) ? role : 'buyer'
  const to = `/${safeRole}/tickets/${encodeURIComponent(reference)}`
  return query ? { path: to, query } : to
}

/**
 * One read of the canonical Job Ticket projection for a page, shared by all
 * nested panels instead of each panel re-fetching its own slice. The backend
 * remains authoritative for every field and transition.
 */
export function useJobTicket(reference: () => string, role: JobTicketRole = 'buyer') {
  const resource = useResource<any>(() => api(`tickets/${encodeURIComponent(reference())}/`))
  const { changed, connection } = useLive()
  watchLiveChanges(changed, () => { void resource.reload() })

  const payload = computed(() => resource.data.value)
  const ticket = computed(() => payload.value?.ticket || null)
  const stages = computed(() => customerTicketStages(ticket.value))
  const action = computed(() => ticketCurrentAction(ticket.value, payload.value?.viewer_role || role))
  const badges = computed(() => ticketBadges(payload.value))
  const ref = computed(() => ticketReference(payload.value) || reference())
  const legacyRefs = computed(() => legacyTicketReferences(payload.value))
  const timeline = computed(() => ticketTimeline(payload.value, payload.value?.viewer_role || role))
  const viewerRole = computed<JobTicketRole>(() => payload.value?.viewer_role || role)

  return {
    ...resource,
    connection,
    payload,
    ticket,
    stages,
    action,
    badges,
    reference: ref,
    legacyReferences: legacyRefs,
    timeline,
    viewerRole,
    reload: resource.reload,
  }
}
