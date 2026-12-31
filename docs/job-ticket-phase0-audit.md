# Job Ticket (JT) Unification — Phase 0 Audit & Migration Plan

**Date:** 2026-12-30
**Branch:** `arena/a7cf403c-printy-remake` @ `15b2647` (clean at start)
**Frontend inspected:** `/home/user/printy_remake` (Nuxt 4, `printy-web`, `15b2647`)
**Backend inspected:** `WillieIlus/printy_api` `main` @ `b1c9d8b` (full history + all remote branches checked)
**Inputs:** `printy_job_ticket_implementation_brief.md`, `rules.txt`, `Screenshorts.pdf`

> **Status: UNBLOCKED (2026-12-30).** `WillieIlus/printy_api` PR #44 is merged
> to `main` @ `6f4542e` and implements §7.1–§7.7 (`JT-` canonical references
> with preserved `QR-` aliases, canonical job resolver, exactly five customer
> stages with `overlays`, `GET /api/tickets/<JT|QR>/`, QC→dispatch-authorisation
> audit + gate). Phase 1 foundation and the buyer canonical ticket detail are
> now implemented in this repo. The backend architecture record is
> `docs/job-ticket-architecture.md` in `printy_api`.
>
> **Original Phase 0 findings below remain the historical audit of `printy_api`
> @ `b1c9d8b`**, before PR #44. No production data mutation/backfill has been
> performed or authorised.

---

## 1. Executive finding

The new Job Ticket contract described in the brief **does not yet exist in `printy_api`**, on `main` or on any remote branch:

| Requirement | `printy_api` reality @ `b1c9d8b` |
| --- | --- |
| Public `JT-` reference (`ticket_reference`, `ticket_id`) | **Absent.** Canonical customer reference is `QuoteRequest.request_reference`, generated as `QR-YYYYMMDD-NNNN` (`clients/services/managed_clients.py:119`). `ManagedJob` uses that same string as `job_code` (`jobs/job_codes.py:26–66`); fallback `MJ-YYYYMMDD-NNNN` (`jobs/models.py:347–354`). `git grep` for `JT-`, `ticket_reference`, `ticket_id` across every remote branch returns no implementation. |
| Exactly five customer-facing stages: Quote → Payment → Artwork → Production → Delivery | **Absent.** The server-authoritative `ticket` projection (`jobs/ticket_projection.py:622–945`) emits **7 stages** in order `quote, artwork, payment, production, finishing, qc, delivery` (`jobs/workflow_projection.py:24–41`) with `stage_count: 7`. A separate legacy 5-stage module (`jobs/stage_mapping.py:17–22`) emits `quote_accepted, artwork_approval, production, qc, delivery` — different keys, no Payment stage. Neither matches the brief's 5-stage order. |
| One canonical ticket detail projection (`ticket_id`, `ticket_reference`, 5-stage progress, role-aware current action, timeline, conversation, attachments, read/unread, authorised actions) | **Absent.** There is no unified ticket-detail endpoint. Read data is split across `managed-jobs/<pk>/card/`, `quote-cards/<type>/<pk>/`, `dashboard/client/quotes/<id>/`, `dashboard/partner/quotes/<id>/`, `dashboard/client/tracked-jobs/<id>/`, `shop/assignments/`, `managed-jobs/<pk>/files/`, `managed-jobs/<pk>/messages/`, `managed-jobs/<pk>/payments/`, `track/<code>/`. |
| One conversation per ticket via `QuoteRequestMessage` across pre/post-payment | **Absent.** Two distinct stores/projections: pre-job `QuoteRequestMessage` conversation on `latest_response.conversation` (`api/workflow_views.py`, `quotes/messaging.py`, `client/responses/<id>/reply/`), and post-job `ManagedJobMessage` audiences on `managed-jobs/<pk>/messages/` (`api/job_messaging_views.py`). `useChats.ts:214` explicitly reconciles them with "Once a request is paid the conversation goes on in the job." |
| Manager QC approval + dispatch authorisation; printer physical dispatch only after authorisation; dispatch ≠ delivery | **Partially present.** Backend has `approve_quality_check` (`jobs/printer_workflow.py`), `dispatch_job_to_shop` (assigning a shop, not handing over a parcel), and `mark_managed_job_delivered` / `confirm_managed_job_completed` (`jobs/delivery_services.py`). `managed-jobs/<pk>/delivery/mark-delivered/` is callable by **both** manager and printer on the current frontend and sets the handover code; `next_action` code `coordinate_delivery`/`mark_dispatched` has no separate server-side "dispatch authorised by manager" gate visible in the ticket projection. |
| Public JT/QR never exposes PIN/OTP, phone, shop identity, margins, internal fees | **Already enforced server-side** for the signed-out `track/<code>/` allowlist (`jobs/views.py:570–619`, `jobs/visibility.py`, `jobs/serializers.py`) and in the frontend dashboard projector (`app/utils/workspaceDashboard.ts`). |

Because `rules.txt` and §9/§14 of the brief forbid inventing endpoints, fields, permissions or transitions,
and forbid simulating successful backend operations, **Phase 1 (shared ticket foundation) cannot start
against the real contract until §7 is resolved.** Implementing a `JT-` label or a 5-stage rail purely in
the browser would contradict the server's `QR-` identity and 7-stage `ticket` projection (a stop
condition under `rules.txt`).

---

## 2. Backend contract actually available today

All paths below are under `/api/` (via `app/composables/useApi.ts` → `server/routes/api/[...path].ts` proxy → `NUXT_API_BASE`).

### 2.1 Canonical identity & references
* `QuoteRequest` (`quotes/models.py:185`) — `request_reference` (`QR-YYYYMMDD-NNNN`), `status`, `created_at`, `updated_at`, `due_date`, `latest_response`, `responses`, `attachments`, `artwork`, `managed_job`, `manager_ownership`, `next_step`, `ticket`.
* `ManagedJob` (`jobs/models.py:64`) — `managed_reference` (`MJ-…`), `source_quote_request`, `source_quote`, `code` = `job_code(managed_job)` = `source_quote_request.request_reference` (Law 10.1). `jobs/views.py:623+` `_resolve_managed_job_by_code` resolves by pk, `MJ-…`, or `QR-…`.
* `JobAssignment` (`jobs/models.py:533`) — `assignment_reference`, `quote_request_reference`, `managed_job`, `shop`, `payout_amount`, `next_allowed_actions`, `printer_action`.
* `QuoteRequestMessage` — pre-payment conversation attached to a response (`latest_response.conversation`).
* `ManagedJobMessage` — post-payment conversation, audience-scoped (`client`, `printer`) in `managed-jobs/<pk>/messages/`.

### 2.2 Server-computed `ticket` object (`jobs/ticket_projection.py`)
Present on quote-request serializers (`api/workflow_views.py:2327`), job cards (`api/dashboard_views.py:1322–1335`), tracked-job detail (`jobs/views.py:516`), public track (`jobs/views.py:588`):

```ts
{
  stage_count: 7,
  current_stage_key: 'quote' | 'artwork' | 'payment' | 'production' | 'finishing' | 'qc' | 'delivery',
  stage_index: number,
  stages: [{ key, label, state: 'done'|'current'|'upcoming', entered_at, exited_at, duration_seconds }],
  started_at, due_at, server_now,
  progress: { mode: 'time'|'stage', percent, elapsed_seconds, remaining_seconds, overdue_seconds, paused },
  owner: { role, label, is_mine },
  next_action: { label, target, code, key, actor },
  waiting_since, overdue_level, clock_rule: 'paid_and_artwork_approved',
  attention: { needs_you, reasons, primary_code, ... }
}
```
Notes that matter for migration:
* Stage order differs from the brief (Artwork before Payment) and the backend explicitly supports **out-of-order** completion: payment may be `done` while artwork is `current` (`_stage_states`, `jobs/ticket_projection.py:400–490`).
* `progress` is server-computed; the frontend must not infer stage advancement locally.
* `attention.needs_you` is viewer-specific and already role-masked.
* `build_attention` (`jobs/attention.py`) computes `needs_you`, `reasons`, `primary_code`, targets scoped to the viewer's own detail route.
* Timeline in `managed-jobs/<pk>/card/` is `jobs[0].thread` (event rows with `id, type, title, actor, at`); `card` also carries `qc`, `delivery`, `problem`, `speed`, `next_action`, `ticket`, `attention`.

### 2.3 Endpoints currently consumed by the frontend

| Area | Endpoints |
| --- | --- |
| Auth & shell | `auth/me/`, `auth/token/refresh/`, `me/attention/`, `me/notifications/`, `dashboard/counts/` |
| Buyer quotes | `dashboard/client/quotes/`, `dashboard/client/quotes/<id>/`, `client/responses/`, `client/responses/<id>/{accept,reject,reply,speed,acknowledge,acknowledge-date}/`, `quote-requests/<id>/{cancel,attachments,artwork,messages/read}/`, `calculator/buyer-quotes/`, `quote-cards/request/<id>/` |
| Buyer jobs | `dashboard/client/jobs/`, `dashboard/client/tracked-jobs/`, `dashboard/client/tracked-jobs/<id>/`, `managed-jobs/<id>/{card,files,payments,actions/next,artwork/workflow,delivery/mark-delivered,confirm-completion}`, `managed-jobs/<id>/messages/`, `managed-jobs/<id>/payments/` |
| Manager | `dashboard/partner/jobs/`, `dashboard/partner/quotes/`, `dashboard/partner/quotes/<id>/{shop-options,prepare,send-to-client,decline}/`, `dashboard/manager/quote-requests/<id>/preview-pricing/`, `dashboard/partner/production-shops/`, `shop/responses/<id>/reply/`, `managed-jobs/<id>/actions/next/`, `managed-jobs/<id>/artwork/workflow/`, `managed-jobs/<id>/delivery/mark-delivered/` |
| Printer | `shop/assignments/`, `job-assignments/<id>/{accept,reject,advance,undo,report-issue}/`, `managed-jobs/<id>/{card,files,delivery/mark-delivered,messages/}` |
| Shared/public | `track/<code>/`, `q/<token>/{accept}`, `share/<token>/`, `client-portal/links/<token>/`, `me/contacts/`, SSE/WebSocket realtime (`useLive.ts`, `server/routes/ws/realtime.ts`) |

### 2.4 Role privacy and gate mechanics already in place
* **Server:** `jobs/visibility.py`, `jobs/serializers.py`, `jobs/card_projection.py`, `jobs/buyer_tracking.py` (signed-out allowlist), `jobs/attention.py` (viewer-scoped labels, no shop/money/identity for buyer or public).
* **Frontend:** `app/utils/workspaceDashboard.ts` implements an allowlist projector with secret redaction (`projectDashboardRow` / `projectDashboardRows`) so buyer and printer dashboards cannot leak shop identity, client identity, margins, fees or raw pricing sentinels. No weakening of this projector is planned.
* **Payment:** `app/utils/payment.ts` (`paymentOutcome`) requires verified backend state; `needs_review` and `awaiting_confirmation` are never shown as paid.
* **QC:** `app/components/QualityCheck.vue` submits QC evidence for manager approval; `manager/jobs/[id].vue` exposes `checking` from `job.qc.state === 'waiting_for_manager'`. Backend `approve_quality_check` is a manager gate, but the *dispatch authorisation* step that the brief requires ("manager authorises, printer physically dispatches") is not yet a distinct server-enforced transition.

---

## 3. Frontend architecture discovered

### 3.1 Routing map (`app/pages/`)

| Route | Current role / purpose | JT migration disposition |
| --- | --- | --- |
| `/buyer` | `WorkspaceDashboard.vue` (role=buyer) | Buyer ticket list (unified, no separate quotes/jobs lists) |
| `/buyer/quotes` | `QuoteList.vue` | **Redirect** to `/buyer` (or unified ticket list with Quote filter); merge drafts into one "Saved requests" section only |
| `/buyer/quotes/[id]` | Full quote detail, offers, accept/reject, artwork, payment link | **Redirect/alias** to canonical ticket `JT-…` for the same `QuoteRequest` |
| `/buyer/quotes/new` | Calculator entry | Keep (request creation is the ticket's Quote stage) |
| `/buyer/jobs` | `JobList.vue` (buyer) | **Redirect** to `/buyer` unified ticket list |
| `/buyer/jobs/[id]` | Tracked-job detail, payment, artwork, receipt confirmation | **Canonical ticket detail** (`/buyer/tickets/[reference]` or `/buyer/jobs/[reference]` — one canonical route per role) |
| `/buyer/messages`, `/manager/messages`, `/printer/messages` | `MessagesPage.vue` / `loadChats()` | Keep as inbox index; each item links into canonical ticket conversation |
| `/manager`, `/manager/jobs` | `ManagerDashboard.vue`, `ManagerJobsWorkspace.vue` | Manager unified ticket workspace (operational filters, not stages) |
| `/manager/quotes`, `/manager/quotes/[id]` | Pricing workspace | Merge into manager ticket Quote panel; keep pricing logic intact |
| `/manager/jobs/[id]` | Managed-job detail + QC + dispatch | **Canonical manager ticket detail** |
| `/printer`, `/printer/jobs`, `/printer/jobs/[id]` | Assigned-work queue + assignment detail | **Canonical printer ticket detail** (assigned jobs only) |
| `/track/[code]` | Public signed-out tracking (`QR-…` / `MJ-…`) | Keep legacy `QR-…` resolution; display `JT-…` once backend exposes it; enforce 5-stage rollup |
| `/track`, `/q/[token]`, `/client/[token]`, `/share/[token]` | Public tracking / quote / client portal / shop quote share | Keep as legacy entry points; resolve to same ticket where authorised; never expose private data |
| `/admin/**` | Operations desk, queues | Preserve operational screens; show JT reference where ticket is present |

### 3.2 Components (`app/components/`)
* **Stage projection:** `StageList.vue` (499 lines — horizontal 7-stage rail from `ticket.stages`, metrics, clock, live connection, action summary), `StatusBadge.vue`, `ListFilter.vue`, `RecordList.vue`, `JobList.vue`, `QuoteList.vue`, `ManagerJobsWorkspace.vue`, `ManagerDashboard.vue`, `WorkspaceDashboard.vue`.
* **Ticket-detail building blocks:** `PageHeader.vue`, `ArtworkUpload.vue`, `ArtworkResponse.vue`, `MpesaPayment.vue`, `QualityCheck.vue`, `HandoverForm.vue`, `HandoverCode.vue`, `DisputeForm.vue`, `JobProblem.vue`, `FilePreviewLink.vue`, `FilePreviewDialog.vue`, `ReferralShare.vue`.
* **Conversation:** `ChatThread.vue` (optimistic send, receipts, typing, mentions, attachments), `JobMessages.vue` (job audiences), `QuoteMessages.vue` (quote conversation), `MessagesPage.vue`, `ChatAvatar.vue`.
* **Design system (preserve):** `app/assets/css/main.css`, `aglet.css`, `Neumorphic*.vue`, `DataState.vue`, `ToastHost.vue`, `AppModal.vue`, `AppShell.vue`, `PublicShell.vue`. Colours in `StageList.vue`: orange `#F07822`, ink `#17191D`, paper `#F6F4EE`, green `#27945D`, red `#C94040`, line `#E8E0D5`.

### 3.3 Composables & utilities
* `useApi.ts` — `api()`, `useResource()`, `useAction()`, `useToast()`, `asList()`, CSRF cookie, `X-Printy-Active-Role`, token refresh.
* `useAuth.ts`, `useLive.ts` (398 lines — SSE/WS + Redis-backed invalidation, contacts, typing, receipts), `useRealtime.ts`, `useChats.ts` (237 lines — `jobChats`, `quoteChat`, `sendChat`, `markChatRead`, `loadChats`), `useListFilter.ts`, `useLocale.ts`, `useRelativeTime.ts`.
* `jobTracker.ts` (320 lines) — `stageSummary`, `trackerStageState`, `trackerTiming`, `trackerAction`, `trackerNeedsAction`, `trackerOwner`. Reads `ticket.stages` and falls back to legacy `workflow.stages`.
* `jobCards.ts` (165 lines) — `jobCardAction`, `roleOwnsJobCardAction`, `buyerPaymentRequired`, `buyerReceiptRequired`, `buyerArtworkUploadRequired`, `managerArtworkReviewRequired`, `printerProofRequired`.
* `managerDashboard.ts` (565 lines), `workspaceDashboard.ts` (214 lines, privacy projector), `format.ts` (197 lines, `appRoute()` deep-link mapper), `payment.ts`, `quoteRequest.ts`, `jobActions.ts`, `managerOwnership.ts`, `realtime.ts`, `messageLifecycle.ts`, `productionBreakdown.ts`.

### 3.4 Deep-link / notification mapping (`app/utils/format.ts:73–105`)
`appRoute()` maps backend `/app/...` links to `/buyer/quotes/<id>`, `/buyer/jobs/<id>`, `/manager/quotes/<id>`, `/manager/jobs/<id>`, `/printer/jobs?assignment=<id>`, etc. **All of these must be updated to resolve to the canonical ticket URL** using the same reference resolver, preserving query params and authorised context.

### 3.5 Test baseline (commands actually run)
| Command | Result |
| --- | --- |
| `yarn install --frozen-lockfile` | Done in 26.57s (warnings about unmet optional peer deps `rolldown`, `vite`) |
| `yarn test` | **31 test files, 221 tests passed** (9.59s); warnings: `.nuxt/tsconfig.json` not found when running vitest standalone |
| `yarn typecheck` | **Passed** (12.66s) |
| `yarn lint` | **Not defined** in `package.json` (no ESLint config/script exists) |
| `yarn build` / `yarn build:server` | Not run in Phase 0 (no code changes yet; static build requires `NUXT_PUBLIC_API_BASE`) |

---

## 4. Five-stage mapping (proposed, pending backend authority)

| Customer-facing stage | From current 7-stage `ticket.stages` | Backend evidence / internal substeps rolled up | Buyer-visible rules |
| --- | --- | --- | --- |
| 1. **Quote** | `quote` | QuoteRequest created, offers/revisions, acceptance, manager assignment | One ticket across competing offers; no shop identity or raw shop prices |
| 2. **Payment** | `payment` | STK initiated, `awaiting_confirmation`, `needs_review`, verified `confirmed`/`release_ready`/`payout_on_hold`/`released` | Only verified backend state marks done; never infer from click |
| 3. **Artwork** | `artwork` | Upload, manager/printer feedback, `artwork_confirmation`, approval | Upload ≠ approval; may legitimately precede Payment (`done` while Payment `current`) |
| 4. **Production** | `production` + `finishing` + `qc` | Printer acceptance, printing, finishing, QC evidence, manager QC approval/rejection, rework | Buyer sees simple summary; manager/printer keep operational substep views/overlays |
| 5. **Delivery** | `delivery` | Dispatch authorisation (pending backend), parcel handover, courier details, delivered, buyer receipt confirmation | Ready ≠ dispatched ≠ delivered ≠ completed; no PIN/OTP on label or public QR |

**Conflict requiring backend decision (§7.1):** the brief's order is `Quote → Payment → Artwork → Production → Delivery`, whereas `jobs/workflow_projection.py` orders `quote → artwork → payment → …`, and `_stage_states()` explicitly allows Payment `done` before Artwork `current`. A frontend-only reorder would not change `current_stage_key`, `stage_index`, `next_action` or `owner`, producing contradictory UI. The backend must own the 5-stage projection (or explicitly authorise a defined rollup mapping with authoritative stage/owner/action fields).

---

## 5. Migration plan by phase

### Phase 1 — Shared ticket foundation *(blocked until §7.1–§7.3)*
* Add `app/utils/jobTicket.ts`: canonical reference normalisation (`JT-` primary, `QR-`/`MJ-` aliases), 5-stage projection from authoritative backend data, role-aware current-action / waiting-on resolver, timeline dedupe key, privacy guard.
* Add `app/composables/useJobTicket.ts`: single fetch + stale/retry/error state, live invalidation via `useLive()`, no duplicate nested fetches.
* Create shared components (reusing existing CSS/neumorphic primitives):
  `JobTicketCard`, `JobTicketHeader` (copy JT ref, no DB ids), `JobTicketProgress` (desktop horizontal + mobile compact, 5 nodes only), `JobTicketCurrentAction` (one orange primary action or "who has the ball" waiting state), `JobTicketSummary`, `JobTicketTimeline`, `JobTicketConversation` (wraps `ChatThread`), `JobTicketFiles`.
* Add canonical route resolution helper used by `appRoute()` and all ticket links.

### Phase 2 — Buyer experience
* One `/buyer` ticket list (filters: All / Needs my attention / In progress / Completed) and one ticket detail.
* Stage panels: `JobTicketQuotePanel`, `JobTicketPaymentPanel`, `JobTicketArtworkPanel`, `JobTicketProductionPanel`, `JobTicketDeliveryPanel`; reuse `MpesaPayment`, `ArtworkUpload`, `ArtworkResponse`, `HandoverForm`, `FilePreviewLink`, `DisputeForm`, `ReferralShare`.
* Buyer sees manager as primary contact; never shop identity, raw printer prices, margins, internal fees/notes, private printer↔manager messages.

### Phase 3 — Manager experience
* Unified managed-ticket workspace with operational filters (list in brief §5) that are **view filters only**, never persisted stages.
* `JobTicketQualityControl` (inspect evidence, approve/reject QC, audit "QC approved by"), `JobTicketDispatchPanel` (authorise dispatch, audit "Dispatch authorised by"), internal pricing breakdown and shop/assignment data retained verbatim from `manager/quotes/[id].vue` and `manager/jobs/[id].vue`.

### Phase 4 — Printer experience
* Assigned tickets only; `JobTicketProductionPanel` operational substeps, `ArtworkUpload` proof, `JobProblem`, QC evidence submission.
* Printer dispatch screen: JT ref, dispatch instructions, public JT parcel label/QR (no private PIN/OTP), courier/handover details, physical dispatch after manager authorisation only. No self-QC approval, no delivery completion on dispatch.

### Phase 5 — Navigation & legacy compatibility
* Update `AppShell` menus, `appRoute()`, `JobList`, `QuoteList`, `ManagerJobsWorkspace`, `WorkspaceDashboard`, `ManagerDashboard`, `MessagesPage`, `NotificationsPage`, `useChats.ts` link targets to canonical ticket route.
* Legacy `/buyer/quotes/*`, `/buyer/jobs/*`, `/manager/quotes/*`, `/manager/jobs/*`, `/printer/jobs/*` resolve or redirect to canonical ticket route preserving query/hash; `/track/QR-…` continues to resolve to the same ticket and displays `JT-…`.
* `NEW` ribbon driven strictly by backend read/unread state (`jobs/read_state.py`, `me/attention/`, `contacts[key].unread`); distinguish new ticket vs unread messages vs action required.

### Phase 6 — Cleanup & validation
* Retire obsolete customer-facing 7-stage displays from buyer/public screens only after parity and regression tests; **keep manager/printer operational substeps and all backend statuses/models/endpoints**.
* Add unit tests for reference alias resolution, 5-stage rollup, role privacy, action authority, chat continuity; run `yarn test`, `yarn typecheck`, `yarn build:server`, `yarn test:e2e` where environment permits; capture buyer/manager/printer screenshots.

---

## 6. Component disposition summary

| Disposition | Components |
| --- | --- |
| **Reuse unchanged** | `ChatThread`, `ChatAvatar`, `ArtworkUpload`, `ArtworkResponse`, `MpesaPayment`, `QualityCheck`, `HandoverForm`, `HandoverCode`, `DisputeForm`, `JobProblem`, `FilePreviewLink`, `FilePreviewDialog`, `FileInput`, `DataState`, `StatusBadge`, `ListFilter`, `RecordList`, `PageHeader`, `AppShell`, `PublicShell`, `Neumorphic*` |
| **Adapt / wrap** | `StageList` → `JobTicketProgress` (5-stage projection, compact mobile rail), `JobMessages` + `QuoteMessages` → `JobTicketConversation`, `JobList` + `QuoteList` → `JobTicketCard` / unified list, `WorkspaceDashboard` + `ManagerDashboard` + `ManagerJobsWorkspace` → role-specific ticket workspaces |
| **Create (Phase 1–4)** | `JobTicketCard`, `JobTicketHeader`, `JobTicketProgress`, `JobTicketCurrentAction`, `JobTicketSummary`, `JobTicketTimeline`, `JobTicketConversation`, `JobTicketFiles`, `JobTicketQuotePanel`, `JobTicketPaymentPanel`, `JobTicketArtworkPanel`, `JobTicketProductionPanel`, `JobTicketQualityControl`, `JobTicketDispatchPanel`, `JobTicketDeliveryPanel`, `JobTicketRoleSummary` |
| **Retire from customer-facing paths only (Phase 6)** | Duplicate quote/job detail markup in `buyer/quotes/[id].vue`, `buyer/jobs/[id].vue`, `manager/jobs/[id].vue`, `printer/jobs/[id].vue` (routes retained as aliases); 7-stage display from buyer/public screens |

---

## 7. Outstanding backend dependencies (blockers)

Each item is a **backend change required in `printy_api`**, not something the frontend should fake.

1. **Canonical `JT-` identity with `QR-` alias resolution (BLOCKER)**
   * Define `JT-` as the new public prefix for `QuoteRequest.request_reference` (canonical stored field, no second reference column), with `ticket_reference` / `ticket_id` exposed on all read projections that carry a ticket.
   * Provide safe, reversible migration/backfill from existing `QR-…` values and keep `QR-…` resolving to the same ticket (bookmarks, SMS/email, `/track/QR-…`, `job_code`, `from_quote_ref`, `tracking_url`). Preserve authorisation and phone verification on signed-out track; never expose a private delivery PIN/OTP.
   * Frontend needs **one deterministic resolver** by reference (`JT-…` or `QR-…` or `MJ-…`) that returns the canonical ticket identity, without creating a new ticket or duplicating a chat.

2. **Authoritative five-stage ticket projection (BLOCKER)**
   * Add (or switch the customer-facing projection to) exactly five stages in order `quote, payment, artwork, production, delivery`, with backend-computed `state`, `current_stage_key`, `stage_index`, `owner`, `next_action`, `attention`, `progress`, `server_now`, and real/null timestamps.
   * Explicitly resolve the Payment/Artwork order conflict and out-of-order completion (payment confirmed before artwork approved). Keep internal 7-stage / operational states for manager and printer substep views; do not delete existing statuses, models, or endpoints.
   * Define the customer-safe timeline projection (deduped across quote events, job events, payment events, artwork, QC, dispatch, delivery) with role-appropriate actor labels and no internal notes.

3. **One conversation per ticket (BLOCKER)**
   * Federate `QuoteRequestMessage` pre-payment and post-payment into one ticket-scoped thread under the same ticket identity (audience separation for manager↔printer must remain; buyer must never see private printer↔manager communication).
   * Provide role-based message permissions, attachments, timestamps, sent/delivered/seen receipts, unread counts, read-state mutation, latest-unread discoverability via the same thread — no second thread created on ManagedJob creation.

4. **Dispatch authorisation gate and delivery distinction (BLOCKER for manager/printer §4)**
   * Add an explicit server-enforced manager "dispatch authorised" state distinct from QC approval and from physical parcel handover; printer `mark_delivered`/dispatch requires that state and cannot self-approve QC.
   * Continue to enforce buyer receipt confirmation as the separate completion gate (`confirm_managed_job_completed`), and never expose the handover code/PIN on a public QR or printer dispatch screen.

5. **Unified ticket detail / authorised-actions contract (HIGH)**
   * Provide a stable ticket projection (or document the exact combination of existing endpoints) containing: `ticket_id`, `ticket_reference`, 5-stage progress, role-specific `current_action` + waiting-on party, quote/payment/artwork/production/delivery state, timeline, conversation reference, attachments, read/unread state, and `allowed_actions`. Backend remains authoritative for every transition (payment, acceptance, artwork approval, QC approval, dispatch authorisation, dispatch, delivery confirmation, read/unread).

6. **Read-state / NEW indicator semantics (MEDIUM)**
   * Confirm which backend field distinguishes "new ticket" from "unread conversation" and "action required", and which endpoint marks a ticket read on detail view (`jobs/read_state.py` already exists; expose/confirm its ticket-level contract).

7. **Deep-link targets (MEDIUM)**
   * Update backend-generated `/app/...` notification URLs and `tracking_url()` / email/SMS templates to use canonical `JT-` routes while keeping legacy `QR-` forms valid.

---

## 8. Stop condition and next step

Per `rules.txt` ("Stop and report before proceeding if … a production mutation/backfill is needed but unauthorised … code contradicts a product decision") and brief §9 ("Do not fabricate response fields … If an expected field or action is not yet implemented, document the dependency. Do not simulate a successful backend operation in the UI"):

* **Do not start Phase 1 implementation yet.** Any frontend `JT-` label or 5-stage rail built today would contradict the live `printy_api` `QR-` / 7-stage contract and risk losing chat continuity or weakening role privacy.
* **Required decision:** agree the backend contract in §7 (especially items 1–4) and confirm authorisation for the `QR-` → `JT-` migration/backfill in `printy_api` (no production data mutation has been performed here). Once the backend branch/PR is available, Phase 1 can be implemented and validated against real responses.
* **Safe to prepare in parallel without touching the live contract:** component/visual design using the existing design tokens, unit-test fixtures for the future projection (clearly marked as contract tests, not live API mocks), and the route/redirect map above.
