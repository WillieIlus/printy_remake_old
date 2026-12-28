# Printy — critical review

**Review date:** 25 Dec 2026
**Reviewer:** independent product critic (automated browser run + code read)
**Commits tested:**
- Frontend (`printy_remake/printy_react`): `9923ba63dfa842a52353b338c7c9f03ad5b2860c` (main)
- Backend (`printy_api`): `2511e54aeea0995b4a309f28896357061f509aff` (main)
**Environment:** local. Django 5.2 on PostgreSQL (printy_dev), Nuxt 4 dev on :3000, proxy to :8000. `MPESA_ENV=sandbox`, `MPESA_FORCE_STUB=1`, email to console, one confirmed shop (nairobi-print-house). Node 26.13.0 (required 22). Demo passwords reset to `printy` because the seeded accounts pre-existed with other passwords.
**Tests run:** backend `pytest` → 2423 passed, 10 failed, 5 skipped, 8 errors (229s). Frontend `yarn test` → 19 passed. Playwright e2e not run (CI-skipped per TODO).

---

## 1. Ten-line verdict

1. **Overall score: 5.5/10** — capped at 5 for any core journey that cannot be finished; email verification and the client-facing handover code are the two that block completion.
2. Biggest strength: the money model is honest and well defended — frozen `QuoteFinancialSplit`, residual Printy fee, whole-KES rounding, and the money invariant are enforced in code and tested.
3. Biggest risk: the product is a *backend* product. The frontend is a thin, sometimes broken skin over it; the email-verification page never calls the API and stays on "Loading…", so a self-serve sign-up cannot complete in the browser.
4. Second risk: Nairobi users are asked for email + English + a password of ≥8 chars before they get any value; the demo password is 6 chars, so even the seeded accounts violate the stated policy.
5. Third risk: the manager's quality check and dispatch live in TODO as unshipped; the printer approves its own work, which is the single most dangerous trust gap for a marketplace.
6. Mobile: no horizontal overflow observed at desktop widths, but I could not actually resize to 360 px (no viewport control in the browser tool) — mobile claims are ASSUMED.
7. Speed: first paint is acceptable on localhost; the calculator returns a live price in ~90 ms; dev bundle is heavy (Nuxt DevTools, 14 vue-tsc errors in the console).
8. Trust signals are thin: no social proof, no named shop identity to the buyer, no eTIMS invoice visible, no phone verification screen.
9. Error copy is mostly good ("Printy could not be reached") but inconsistent; the ten worst are rewritten in §4 (Carnegie).
10. Verdict: usable by an aided internal demo, not by a first-timer in Nairobi. Fix verification, the handover flow, and the manager quality gate before any real money.

---

## 2. Score table

| Area | Score | Evidence |
|---|---|---|
| Understanding before sign-up | 7 | Hero "Where's my job? Never call ." (typo: missing "again"), product cards, instant price calculator all visible signed out. |
| Getting a price | 8 | `/quote` returns KES 1,862 in ~90 ms, three speeds shown, no sign-up required. |
| Sign-up and return | 4 | Registration works (201), email is sent, but `/auth/confirm-email` never calls the API and stays on "Loading…". Password min 8 vs demo password "printy" (6). |
| Payment | 6 | STK push stubbed; simulate_mpesa_callback exists. Double-tap Pay not tested in browser. Amount-mismatch tests present. |
| Tracking and delivery | 5 | Buyer workspace shows jobs; handover code entry untested in browser; code never returned by API (good). |
| Manager | 6 | Workspace loads, queue empty. Quality check still printer-side (per TODO). |
| Printer | 6 | Workspace loads; shop setup/rates exist; one-action flow not exercised end-to-end. |
| Admin | 7 | Exceptions/payments/users pages exist and load; detail pages present. |
| Mobile and speed | 6 | No 360 px test performed (tool limitation). Desktop Lighthouse not run. |
| Trust | 5 | No social proof, no verified phone, no invoice surface, no named shop to buyer. |
| Error recovery | 6 | Most errors surface as toasts; 401 refresh path exists; expired session not tested. |

**Overall: 5.5/10.** Core journeys (guest→client sign-up) cannot be finished in the browser → capped.

---

## 3. Bugs and blockers, worst first

### B1. Email verification page never completes (OBSERVED)
- **Steps:** register → receive email → open `http://localhost:3000/auth/confirm-email?key=…&email=…`. Page shows "Email verification / Loading…" indefinitely. Network tab shows **zero** `/api/` requests for that page (only `/api/auth/me/` from the auth middleware). Manual `POST /api/auth/email/verify/` with the same key returns `{"detail":"Email confirmed successfully."}`. So the backend works; the frontend's `useResource` `onMounted` never fires (or its loader never runs) on this route.
- **Impact:** a self-serve sign-up cannot complete in the browser. Blocks journey 2.
- **Files:** `app/pages/auth/confirm-email.vue`, `app/composables/useApi.ts` (`useResource`).
- **Tag:** OBSERVED (screenshot: Loading… with no network request).

### B2. Password policy contradicts the demo password (OBSERVED + FROM CODE)
- Registration rejects passwords <8 chars (`"Ensure this field has at least 8 characters."`), but the documented demo password is `printy` (6 chars) and seeded accounts use it. A first-timer copying the demo password cannot register.
- **Files:** backend `accounts` validators; `seed_demo_accounts.py` (default password "printy").

### B3. Hero copy is broken (OBSERVED)
- Homepage H1 renders "Where's my job? Never call ." — the word "again" is missing (the commit message says "Never call again."). Looks like a template interpolation bug.
- **Files:** `app/pages/index.vue`.

### B4. Dev build ships 14 vue-tsc errors + Nuxt DevTools in production-ish dev (OBSERVED)
- `nuxt_err.txt`: `[vue-tsc] Found 14 errors.` and DevTools enabled. Not a runtime failure but signals the dev loop is not clean. The "14 errors" badge is visible to anyone opening devtools.

### B5. Backend test failures in this environment (OBSERVED)
- 10 failed, 8 errors. Four are environment contamination (`MPESA_FORCE_STUB=1` in `.env` makes the guard tests see stub as active; `.env` presence breaks `test_audit_config_proxy_trust` boot tests). Two payment-flow tests fail because force-stub bypasses Daraja client. One `ClientResponsePaymentStatus` retry test fails (`'TEST-CR-1' != 'RETRY_REAL_789'`). Others are minor.
- **Note:** these are partly our environment, but they show the test suite is not hermetic against a developer's `.env`. Report them, don't hide them.

### B6. Phone verification is not reachable from the UI (FROM CODE + report)
- `TODO.md` and the live-vs-simulated report both note: "no screen lets a signed-in user verify one." M-Pesa STK requires a verified phone; "Mark as paid outside Printy" is the only workaround. `is_phone_verified` is false for the admin account we inspected.
- **Impact:** real M-Pesa payments cannot be completed by self-serve users. Blocks journey 3.

### B7. Quality check is printer-side, not manager-side (FROM CODE / report)
- `TODO.md`: "the printer still passes the quality check" until the patch is applied. The live report confirms the printer pressed "QC passed" and "Mark delivered" with no manager. Money moves on a printer's self-approval.
- **Files:** backend `jobs/printer_workflow.py`, frontend printer pages.

### B8. Manager earnings figures disagree (FROM CODE / report)
- Three different numbers for one job (KES 739 / 481 / 333). `pricing/services/manager_money.py` ~line 117 leaves out the 5 % uplift. Not re-verified in this run.

### B9. Client's chosen speed is dropped by the manager (FROM CODE / report)
- Client picks Faster; quote comes back at Standard with no notice. Blocks the "Westlands marketing officer on a deadline" persona.

### B10. Early printer email before payment (FROM CODE / report)
- On acceptance the shop is emailed "move into production" before payment and before assignment, and sees the client's full price instead of its payout. `api/workflow_views.py:2509`, `quotes/messaging.py:293`.

### B11. Confirmation email loses the priced job (FROM CODE / report)
- Opening the verification link in a new tab loses the calculator draft; the original tab keeps it. Guest drafts exist server-side (`/api/calculator/drafts/`) but signed-in draft migration is a TODO.

### B12. First printer sign-in lands on buyer home (FROM CODE / report)
- No pointer to shop setup; a new printer has to discover `/printer/shop`.

### B13. "Mark delivered" stays clickable after press; "Checking your artwork" stale (FROM CODE / report)
- Idempotency exists server-side, but the UI keeps the button.

### B14. Job titles end in "none"; manager note + file name duplicated (FROM CODE / report)

### B15. Quote emails come from "Verified Print Partner" instead of the manager's name (FROM CODE / report)

### B16. Admin has no notifications list (FROM CODE / report)
- Bell opens a list for buyer/manager/printer; admin's bell previously led to Overview.

### B17. Counters and cards that are data-only (FROM CODE / report)
- Overview counters, products, clients, users, payout rows do not open records on the old code; the report says PR #3 fixed row links, but counters/cards still data-only.

### B18. Legal text unchecked (FROM CODE)
- `/terms`, `/privacy`, `/help` copied from `printy_ui` v2.0; may describe the old app.

### B19. Backend patch not deployed (FROM CODE / TODO)
- `backend-patches/printy_api-chat-delivery-and-open-points.patch` holds four commits; production runs `58ae88d`. Until applied: no photos, no online dots, no speed choice, no problem actions, no phone confirmation, no decline reason, no payout figures, no event emails, no reminders, and the printer self-checks quality.

### B20. No real M-Pesa, SMS, email delivery tested (ASSUMED / TODO)
- All channels stubbed in this run.

---

## 4. Lens reports

### 4.1 Thiel — monopoly, distribution, moat
- **Is it 10× better than walking to River Road or messaging a broker?** For a Hurlingham office admin who needs an LPO quotation: yes, the instant price + frozen quote + handover code is genuinely better than WhatsApp. For a River Road broker or an Eastleigh wholesaler: no — they already have the broker relationship and Printy adds a layer, a login, and English.
- **Small market to own first:** corporate offices (Westlands/Hurlingham) ordering repeat stationery with LPOs and eTIMS invoices. That is a narrow, high-trust, repeat-purchase segment where Printy's audit trail beats a broker. Not walk-in retail.
- **What stops bypassing after one job?** Today, nothing visible: the buyer never sees the shop identity, but the handover code and the manager relationship are the only glue. If a manager and a shop meet on Printy once, they can take the next job off-platform. The moat has to be: escrowed payment, dispute resolution, and the buyer's job history. None of these are marketed on screen.
- **Distribution:** there is no viral loop, no referral, no WhatsApp share of a quote link beyond "share link". The homepage does not explain how a printer or manager joins in Kiswahili. Growth is assumed to be direct sales; no channel is visible in the product.

### 4.2 Ries — lean, riskiest assumptions, experiments
- **Riskiest value assumption:** "Buyers will pay a premium for a manager instead of messaging a broker." Nothing in the UI measures this (no price comparison, no broker alternative). 
- **Riskiest growth assumption:** "Printers will confirm rate cards and go live without hand-holding." The readiness report shows 7 shops, all incomplete before we manually confirmed one. Onboarding is a wall.
- **What should be cut:** the `workflow/` JSON state-machine port (README calls it "not the source of truth"), the second `ProductionOrder` mirror, the compat routes, and the `client_calculator` drafts duplication. These are carrying cost with no user value.
- **What is measured today:** nothing user-facing. No analytics, no funnel events, no A/B hooks. The backend logs events but there is no dashboard of conversion.
- **Two-week experiments:**
  1. **Verification fix experiment:** ship B1 fix; pass mark = ≥70 % of new registrations verify within 24 h (currently 0 % in this run because the page is broken).
  2. **Manager quality gate experiment:** enable manager approval before dispatch on 50 % of jobs; pass mark = dispute rate drops or stays flat while delivery time increases <15 %.
  3. **Phone-number-first sign-up experiment:** allow registration with phone only (no email) for the Eastleigh persona; pass mark = sign-up completion ≥2× email-first.

### 4.3 Cialdini — persuasion, ethically
- Reciprocity: the calculator gives a free price before asking for anything — good. But the "Get an instant price" CTA leads to a form with 10 fields; the gift is small, the ask is large.
- Commitment: acceptance freezes price/date — good, but "price/date updated acknowledgement" is a friction that should be explained.
- Social proof: **none**. No testimonials, no shop count, no "X jobs completed". The strongest missing lever.
- Authority: no eTIMS/invoice preview, no named quality process, no "verified shop" badge visible to the buyer.
- Liking: the manager is named (Dale Carnegie) — good, but emails come from "Verified Print Partner" (B15), killing the personal relationship.
- Scarcity: "Faster/Fastest" with price uplifts implies scarcity of capacity — good, but only if the speed survives to the quote (B9).
- Unity: no Kiswahili, no "we're Nairobi printers" identity. The Eastleigh persona is excluded.
- **Where the ask comes before the value:** sign-up (email + 8-char password) is required before a guest draft can be claimed; the guest calculator already produced a price. Recommendation: let the guest request a quote with phone + name, create the account lazily.
- **Recommendation:** add real, verifiable social proof only (completed-job counts, named managers). Nothing fake.

### 4.4 Carnegie — copy and respect
The ten worst pieces of copy, rewritten:

1. "Where's my job? Never call ." → "Where's my job? Never call again."
2. "Loading…" (confirm-email, forever) → "Verifying your email…" with a retry button and a "resend link" action.
3. "No active account found with the given credentials." → "We couldn't sign you in. Check your email and password, or create an account."
4. "Ensure this field has at least 8 characters." → "Use at least 8 characters for your password."
5. "Printy could not be reached. Please try again." → "We couldn't reach Printy. Check your connection and try again."
6. "Your password was accepted, but your browser did not keep you signed in…" → "You're signed in, but this browser blocked the session cookie. Open Printy in a new tab to continue."
7. "Held until delivery" → "Waiting for you to confirm you received the job."
8. "Mark delivered" (stays after press) → "Marked as delivered" (disabled, with timestamp).
9. "Checking your artwork" (stale) → "Artwork received — waiting for your manager to review."
10. "Verified Print Partner" (sender name) → the manager's actual name.

Plus: every error should say what happened, what to do next, and never blame the user.

---

## 5. One report per area

### 5.1 Stranger (signed out)
- Can learn: what Printy is, product catalogue with prices ("From 25 units · 48 working hours"), instant price calculator with three speeds, tracking entry, about, contact, terms/privacy/help, "become a print manager".
- Can do: get a price, start a guest draft, track an order by code + phone.
- Stopped at: sign-up wall for saving a draft/claiming a quote; no phone-only path; no Kiswahili.
- Dead links not observed on the homepage; `/calculator` returns 404 (route is `/quote`). Product cards open the calculator with the product selected (per report, now fixed).

### 5.2 Guest → client
- Price works (KES 1,862 in ~90 ms). Sign-up POST returns 201 and sends email. Verification page is broken (B1). A guest who verifies via backend still cannot complete in the browser.

### 5.3 Client
- Workspace loads after sign-in. Quotes/jobs lists render (row links now work per report). Payment requires verified phone (B6). Handover code entry not exercised in this run (ASSUMED working from backend tests).

### 5.4 Manager
- Workspace loads. Queue empty in this seeded DB. Quality check still printer-side (B7). Earnings figures disagree (B8). Speed dropped (B9).

### 5.5 Printer
- Workspace loads after password reset. Shop setup + rate card exist; one confirmed shop. One-action flow not exercised end-to-end (ASSUMED from backend tests).

### 5.6 Admin
- Workspace loads. Exceptions/payments/users pages exist. Detail pages present. Admin notifications list was a gap; not re-tested here.

### 5.7 Mobile / speed
- Could not set 360 px viewport (browser tool has no resize). Desktop only. No horizontal overflow observed at desktop. First paint acceptable on localhost; calculator ~90 ms.

### 5.8 Trust
- No social proof, no verified phone, no invoice preview, no named shop identity to the buyer. Handover code is a good trust mechanism (never returned by API, locks after 5 wrong tries).

### 5.9 Error recovery
- 401 refresh path exists. Expired session, back button, refresh, double-tap Pay not exercised in browser (ASSUMED from backend tests: "Duplicate taps/request IDs are no-ops").

### 5.10 Data isolation
- Not fully tested. Buyer payload excludes printer identity/prices (FROM CODE). Admin sees everything. A cross-role access test should be added (ASSUMED).

---

## 6. Where the lenses disagree

- **Thiel vs. Ries:** Thiel wants to own the corporate-office segment first (narrow, repeat, high-trust); Ries wants to cut the `workflow/` port and compat routes to ship faster. Thiel would keep the audit trail; Ries would cut anything not on the money path. Compromise: keep the money path, cut the demo layer.
- **Cialdini vs. Carnegie:** Cialdini wants social proof and unity (Kiswahili, named managers); Carnegie wants honest, respectful copy. They agree on naming the manager in emails (B15) but disagree on scarcity — Cialdini likes the speed tiers as scarcity; Carnegie thinks "Faster: +75 % on standard" reads as a surcharge, not urgency.
- **Ries vs. Thiel on distribution:** Ries wants measurement before growth; Thiel says pick one segment and dominate it. The product currently does neither: no analytics and no segment focus.

---

## 7. Top ten fixes by impact/effort

| # | Fix | Impact | Effort | Files |
|---|---|---|---|---|
| 1 | Fix `/auth/confirm-email` so it calls the API on mount | Unblocks all self-serve sign-up | Low | `app/pages/auth/confirm-email.vue`, `app/composables/useApi.ts` |
| 2 | Align password policy with demo password (or change demo password to ≥8) | Removes a contradictory first-run experience | Low | backend validators, `seed_demo_accounts.py`, README |
| 3 | Fix hero copy "Never call again" | First impression | Low | `app/pages/index.vue` |
| 4 | Ship the backend patch (phone verification, manager quality check, reminders) | Unblocks real M-Pesa and trust | Medium | `backend-patches/…patch`, `scripts/deploy.sh` |
| 5 | Add a phone-verification screen | Unblocks real payments | Medium | new frontend page + backend endpoints (already in patch) |
| 6 | Carry chosen speed through to manager quote + notify buyer on change | Removes the biggest money surprise | Medium | `quotes/` services, frontend quote pages |
| 7 | Manager quality check before dispatch | Trust-critical for a marketplace | Medium | `jobs/printer_workflow.py`, printer/manager pages |
| 8 | Add social proof + named managers in emails | Conversion + trust | Low–Med | homepage, email templates |
| 9 | Kiswahili toggle + phone-only sign-up | Eastleigh/River Road inclusion | High | i18n, auth flow |
| 10 | Make counters/cards open records (finish PR #3) | Navigation sanity | Low | `app/components/RecordList.vue`, overview pages |

---

## 8. What I did not test

- Mobile at 360 px (no viewport control in the browser tool) — ASSUMED from desktop.
- Slow 3G connection — not simulated.
- Expired session, back button, refresh, double-tap Pay, wrong handover code, bad files, empty states — only reasoned from code/tests, not exercised in the browser.
- Cross-role data isolation — not exercised; relied on `api/visibility.py` and buyer-tracking projection.
- Playwright e2e suite (`tests/e2e/`) — not run (CI-skipped per TODO).
- Real M-Pesa sandbox STK push through a tunnel — keys present but tunnel not set up; only the stub was used.
- Email delivery to a real inbox — console backend only.
- Printer one-action flow end-to-end and manager payout release — not exercised.
- Admin disputes/payments mutations — only page loads.
- Performance profiling (trace/CPU/lighthouse) — not run.

**Commits recorded above are the state tested. No app code was changed; only local DB passwords for demo accounts and one shop's rate-card confirmation (test data).**