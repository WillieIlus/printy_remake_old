# Job Ticket — Phases 2–6 frontend status

Branch: `arena/a7cf403c-printy-remake`. Backend contract: `WillieIlus/printy_api` PR #44 (`6f4542e`), `GET /api/tickets/<JT|QR>/`.
This repo is the frontend only (`printy_remake`). Backend changes are listed in §5 and were **not** made here.

## 1. What changed

| Phase | Change | Files |
| --- | --- | --- |
| 2 Buyer | Ticket list (All / Needs my attention / In progress / Completed), one entry per ticket | `app/pages/buyer/tickets/index.vue` |
| 2 Buyer | Ticket detail, stage panels, timeline, conversation (Phase 1–2, unchanged here) | `app/pages/buyer/tickets/[reference].vue`, `JobTicketBuyerPanels.vue` |
| 3 Manager | Ticket page with QC gate, production detail, dispatch gate, conversation, timeline | `app/pages/manager/tickets/[reference].vue`, `JobTicketQualityControl.vue`, `JobTicketDispatchPanel.vue`, `JobTicketProductionPanel.vue` |
| 4 Printer | Assigned-only ticket page; production actions the server marks as the printer's own | `app/pages/printer/tickets/[reference].vue`, `JobTicketProductionPanel.vue`, `JobTicketDispatchPanel.vue` |
| 5 Navigation | `appRoute()` maps `/app/<role>/tickets/<JT|QR>` to the ticket page; job list rows link to tickets when a reference exists | `app/utils/format.ts`, `app/components/JobList.vue` |
| 5 Legacy | Legacy detail pages stay fully functional and gain an "Open Job Ticket" link | `app/components/LegacyTicketLink.vue`, four legacy pages |
| 6 Logic | Action guard, filters, route/link helpers, buyer list merge | `app/utils/jobTicket.ts` |
| 6 Tests | Routing, guard and panel tests | `tests/unit/job-ticket-routing.test.ts`, `tests/unit/job-ticket-panels.test.ts` |

## 2. Decisions

- **Legacy detail pages are not redirected.** `buyer/jobs/[id]`, `buyer/quotes/[id]`, `manager/jobs/[id]` and `printer/jobs/[id]` still carry operations the ticket page does not replicate (shop assignment, printer assignment actions, dispute, pricing). A redirect would strand them, so each keeps its content and links to its ticket. Request-less jobs (MJ- only) get no link.
- **`manager/quotes/[id]` is kept** for internal pricing and shop detail, linked from the manager ticket.
- **Buyer menu labels and quote list links are unchanged.** The e2e specs pin the legacy routes.
- **UI action guard.** A ticket page only requests an action the server marks as the viewer's own (`attention.needs_you`, `next_action.code`), and only from this allowlist: buyer `confirm_delivery`, `approve_artwork`; manager `pass_qc`; printer `accept_job`, `start_printing`, `advance_production`. The backend still re-checks everything.
- **Blocked codes.** `mark_dispatched`, `coordinate_delivery`, `dispatch_job`, `reassign_job` are never offered from a ticket page. `mark_dispatched` calls `mark_managed_job_delivered`, which sets the job DELIVERED and issues the buyer's receipt code. That conflicts with the brief's "dispatch is not delivery" rule.

## 3. Role visibility

| Surface | Buyer | Manager | Printer |
| --- | --- | --- | --- |
| Ticket page | Buyer projection (server) | Manager projection | Printer projection, assigned work only (403 otherwise) |
| Stages | Five customer stages | Five stages + Production detail (Finishing, QC overlays) | Five stages + Production detail |
| Timeline / conversation | Buyer-safe items; internal events filtered in the UI | Manager items | Printer items |
| Actions | Confirm receipt, approve artwork | Approve QC (`pass_qc`) | Accept / start / advance production |
| Dispatch | Read: "on its way" only from the server | Read gate; no dispatch action | Read gate; no dispatch action |
| Shop identity, prices, margin | Hidden | Manager view (server) | Only own assignment (server) |

## 4. Stage mapping (customer rail)

Quote, Payment, Artwork, Production, Delivery. Finishing and QC roll into Production as overlays, and are shown only in manager and printer Production detail. Dispatch and receipt sit under Delivery. Delivery completes only on buyer receipt (`confirm_delivery`), never on dispatch.

## 5. Backend dependencies (not implemented in this repo)

1. **Dispatch authorisation is not a separate event.** `_manager_dispatch_authorisation` treats manager QC approval as the gate. Manager QC approval, dispatch authorisation and physical dispatch need their own attributable events (brief §6).
2. **Dispatch vs delivery.** The existing dispatch action (`mark_dispatched`) marks the job DELIVERED and issues the receipt code. A dispatch-only action is required before the printer can record dispatch in this app.
3. **Parcel label.** No public JT label or QR is generated for printed parcels; the public track link is not yet JT-labelled on `track/[code]`.
4. **Ticket list feed.** The buyer list merges `dashboard/client/jobs/` and `dashboard/client/quotes/`. A single ticket list endpoint would be simpler.
5. **Federated messages after payment** are read by the ticket endpoint, but there is no separate per-ticket read/unread endpoint; `NEW` relies on `quote.is_new` / `attention.is_new`.

## 6. Not done

- Playwright e2e specs were not run in this session (see the validation log in the PR).
- Legacy detail pages are not retired; they remain operational detail pages.
- The public `track/[code]` page still shows the code the user typed.

## 7. Navigation (follow-up)

- Each role's sidebar has a **Job Tickets** entry (`/buyer/tickets`, `/manager/tickets`, `/printer/tickets`). Existing entries (My quotes, My jobs, Quote requests, Managed jobs, Assigned jobs) are kept so no workflow is lost.
- Each ticket list merges the role's jobs and quotes (`TICKET_LIST_SOURCES`), deduplicated by every reference a ticket carries (JT and QR aliases), with the same view filters.
- "New request" (buyer) and "New quote" (manager) buttons sit on the ticket lists.
