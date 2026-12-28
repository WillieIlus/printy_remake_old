# Printy critical review — 28 December 2026

**Scope:** live `https://printy.ke` + `https://api.printy.ke`, GitHub `origin/main` pulled fresh (`printy_remake` `9a3d90b`, `printy_api` `a7bf683`). M-Pesa and phone confirmation are sandbox/out of scope as requested. Local verification used the static export (`yarn build`) served on `:3100` against the local Django API on `:8000`.

## Score

| Area | Live today | Local branch (not deployed) |
|---|---:|---:|
| **Overall** | **5 / 10** | **7 / 10** |
| Trust marketing — escrow / disputes / job history | 4 | 8 |
| Viral loop — referrals + WhatsApp sharing | 3 | 7 |
| Guest quote by phone | 2 | 6 (capped by production SMS being paused) |
| Printer onboarding | 5 | 5 (unchanged) |
| Auth / static-site routing | 3 | 8 |
| Backend growth + escrow foundations | 8 | 8 |

Live is held back mainly by a **static-hosting routing bug** that breaks every auth link that carries query parameters, by **growth backend code that the frontend never called**, and by **phone verification being switched off in production** (`PHONE_OTP_ENABLED` unset → `503 otp_paused` on both anonymous phone endpoints). Locally those are fixed/tested, but none of it is pushed or deployed yet.

## Screenshots

All under `screenshots/review-2026-12-28/`.

### Before (live, 28 Dec)

| Screenshot | What it shows |
|---|---|
| `before/live-home-desktop.png`, `before/live-home-mobile.png` | Live hero reads **"Never call Again."**; no escrow/dispute/history section, no counters, no social proof, and no use of the existing Kiswahili dictionary. |
| `before/live-confirm-email-invalid-key.png` | A real `?key=...&email=...` URL reports **"missing its confirmation key"**. Network log on live showed only `GET /api/auth/me/` — no `POST /api/auth/email/verify/`. |
| `before/live-quote-guest.png` | Calculator says "No signup to start", but the button says **"Sign in to continue"** and the handler redirects to sign-in; no phone option. |
| `before/live-sign-up.png` | Sign-up asks for email, phone, password; `?ref=...` has no visible or network effect. |
| `before/local-buyer-settings-referral.png` | Referral card exists only in settings; link points to sign-up and shows no quote-request count. |
| `before/local-printer-home.png`, `before/local-buyer-quotes.png`, `before/local-buyer-jobs.png`, `before/local-printer-shop-setup.png` | Logged-in buyer/printer workspace states for context. |

### After (local static export + local API)

| Screenshot | What changed |
|---|---|
| `after/after-home-desktop.png`, `after/after-home-mobile.png`, `after/after-home-swahili.png` | Corrected hero ("Never call again." / "Usipige simu tena."), honest payments/disputes/history section, live public counters (zero values hidden), EN/SW working. |
| `after/after-confirm-email-invalid-key.png` | On the same URL the static build now sends `POST /api/auth/email/verify/` with the key, prefills the email, and shows the real backend error. |
| `after/after-sign-up-with-referral.png` | Sign-up loaded from `?ref=5LLW78`; the request body includes `referral_code: "5LLW78"` and the account is attributed in the database. |
| `after/after-quote-guest-panel-open.png` | Guest clicks **"Request this quote"** and gets the on-page "Send this request by phone" panel instead of a sign-in redirect. |
| `after/after-quote-guest-paused-section.png`, `after/after-quote-guest-paused-full.png` | With OTP off (production parity) the panel explains SMS is paused and offers account creation / sign-in. |
| `after/after-quote-guest-request-sent.png` | **Local test mode only** (`PHONE_OTP_ENABLED=true`, console SMS, OTP echo): request `QR-20261228-0126` created with no account, reference shown, WhatsApp share card. |
| `after/after-buyer-settings-referral.png` | Referral link now points to `/quote?ref=CODE`; WhatsApp share button; shows 1 quote request via link, 2 friends joined, 0 joined-and-requested. |

## What I verified against the old top-ten table

| Old item | Status on live today | Notes |
|---|---|---|
| 1. Confirm-email | **Still broken live**; fixed on local branch | Root cause: `route.query` read once during setup, frozen at prerender time in the static build. Same bug dropped `email`/`role` prefills and `ref`. |
| 2. Password policy | Fixed | Backend registration `min_length=8`; seed password aligned to `printy123`; sign-up enforces policy. |
| 3. Hero copy | **Regressed on live** ("Never call Again."); fixed on branch | Corrected across EN/SW; headline now uses the locale dictionary. |
| 4. Deploy backend patch | Done, and API is ahead of the old report | Growth endpoints, public stats, CSRF fixes, gunicorn config all live. Phone endpoints answer 503 by design while OTP is off. |
| 5. Phone verification screen | Present; blocked by paused OTP | Settings shows missing/unverified phone + "Add and verify a phone number". Live `signup-code` and `guest-by-phone` return `503 otp_paused`. Confirmation mechanics themselves are sandbox/out of scope. |
| 6. Speed carry-through | Present in backend (`quote_speed_changed` notifications); not re-tested end-to-end | Worth an e2e pass when speed changes are next touched. |
| 7. Manager QC | Present in backend (manager QC gate, artwork changes visible to buyer); not re-tested here | No new blocker found in this pass. |
| 8. Social proof | Backend live, frontend missing; fixed on branch | `GET /api/public/stats/` returns honest counts (`{"print_managers":0,"print_shops":1,"jobs_completed":16}` live at review start). Homepage never called it; now shows non-zero counters and hides zero manager count. |
| 9. Kiswahili / phone-only sign-up | Kiswahili homepage fixed on branch; phone-only sign-up still pending | Dictionary existed but homepage ignored `useLocale()`. Backend phone sign-up exists but sign-up UI is still email-first and OTP is paused. |
| 10. Clickable counters | Still absent | Branch counters are honest but plain text; link them to `/track`, `/products`, and a public manager directory once one exists. |

## Main findings and how to settle them

### P0 — Static build drops query parameters on auth and referral links
On the live static site:
- `/auth/confirm-email?key=...&email=...` never POSTs `auth/email/verify/` and shows "missing its confirmation key".
- `/auth/sign-in?email=...` and `/auth/sign-up?email=...&role=manager` render empty/default fields (role stays `client`).
- `/auth/sign-up?ref=CODE` ignores the referral code entirely.
The same URLs work on the Node dev server. The static export (`nuxt generate`, DigitalOcean static site) prerenders setup with empty query; local checks confirmed the fix works once the static build is served with the SPA fallback.

**Fixed locally:** reactive query reads after router readiness (`confirm-email.vue`, `sign-in.vue`, `sign-up.vue`) and global middleware persisting `?ref=` (`app/middleware/referral.global.ts`, `app/utils/referral.ts`), sign-up sends `referral_code`.

### P0/P1 — Phone-only guest quote and phone-only sign-up are backend-only and switched off in production
- Backend contracts exist and pass tests: `POST /api/auth/phone/signup-code/`, `POST /api/quote-requests/guest-by-phone/`, registration with `phone_code` / `phone`.
- Live returns `503 {"code":"otp_paused", ...}` for both anonymous phone endpoints. `PHONE_OTP_ENABLED` defaults off in `config/settings.py`.
- Live calculator still says "No signup to start" then "Sign in to continue".
- **Fixed locally:** calculator guest CTA now opens `GuestQuoteByPhone`, saves the draft, requests the SMS code, submits the request, shows the reference and share card; if SMS is paused it explains that and offers email sign-up/sign-in. CTA now reads "Request this quote".
- **Decision needed:** fund/enable SMS (`PHONE_OTP_ENABLED=true`) or hide phone entry points behind a public capability flag until live. Phone-only sign-up tab on `/auth/sign-up` still needs building.

### P1 — Homepage did not market escrow, disputes or job history, and ignored existing localization
- Live homepage only had hero, three generic points, six steps, join CTA. Locale dictionary already had trust/stats/join keys, unused, and some overclaims ("no code, no payout", "reorder" which does not exist anywhere).
- **Fixed locally:** `index.vue` now renders localized trust section (`Held in custody by Printy`, `Disputes, decided fairly`, `Your full job history`), public stats (hidden when zero), steps, join CTA, and joined/requested copy. Copy was deliberately aligned to current policy: payouts released after the job is **ready or completed** and payment confirmed, or after a **dispute** decision. Hero "Never call again." / "Usipige simu tena."
- The stats API's `print_managers: 0` exposes the supply gap: the page honestly hides the manager counter until featured managers exist.

### P1 — Escrow policy gap: UI/intent says "after handover", backend/legal allow "ready or completed"
- Legal `app/content/legal.ts` §5 Release: "after the job is ready or completed and your payment is confirmed, or after a dispute review".
- Backend `jobs/payout_services.py`: `RELEASE_ALLOWED_JOB_STATUSES = {READY, COMPLETED}`; `payout_hold` blocks release; disputes set `status=DISPUTED`, `payout_hold=True`.
- Admin payout-run/custody paths enforce completion via `auto_payouts` blockers (`job_not_completed`), but direct API `POST /api/managed-jobs/<pk>/payouts/release/` (`api/payment_views.py:581`) and the Django admin action call `release_managed_job_payouts` without `custody_release_blockers`, so READY is still releasable there.
- `EarningsPage.vue` says "Money is held until the client confirms delivery", which is stronger than T&C/API.
- **Recommendation:** choose one policy. If handover-only is the promise, require `COMPLETED` (or explicit admin dispute resolution) in `release_managed_job_payouts` and remove READY from allowed statuses, then tighten T&C and earnings copy. If "ready or completed" stays, keep the copy I wrote and update Earnings/other UI copy to match. Homepage copy currently matches the existing T&C/backend.

### P1 — Printer onboarding is a six-step wall plus manual approval, with little expectation-setting
- `api/views.py` `ShopViewSet.perform_create` forces `is_public=False`; only admin approval (`api/admin_ops_views.py`) calls `complete_shop_rate_card_setup`, sets `is_confirmed`, `is_active=True`, `is_public=True`.
- `setup/services.py` requires six steps (profile, papers, print pricing, finishing, turnaround, publish) and a usable rate card.
- `join/manager.vue` / homepage copy now say Printy checks each account before buyers see them, but the printer sees no "under review / expected time / missing items" summary on the public join page.
- **Recommendation:** after saving a shop show a persistent setup checklist with per-step status, "Submitted for review" state, typical review time, admin notification, and sample rates/templates to cut pricing friction. Keep approval as the quality gate.

### P2 — Referral + WhatsApp loop is only partly exposed
- Referral card existed only on settings pages, linked to sign-up (which ignored `ref`). Backend `referral_stats` only counted sign-ups and "active" accounts, not guest quote requests.
- **Fixed locally:** link goes to `/quote?ref=CODE`; share text includes WhatsApp `wa.me`; quote request via guest phone persists `referral_code` on the draft snapshot; backend returns `referral_requests` and counts drafts that generated requests. Verified attribution in DB (`ref-check-... -> ava@studionorth.co.ke`; stats `signups: 2, requests: 1`).
- **Still missing:** WhatsApp share button on manager quote share page (endpoint returns `whatsapp_text`, UI only copies), and referral/share CTA on buyer handover/completion screen, which is where happy buyers are most likely to share.

## Changes made (local branches, uncommitted)

**Frontend** — branch `review/2026-12-28-growth-escrow`:
- `app/utils/referral.ts`, `app/middleware/referral.global.ts`
- `app/pages/auth/confirm-email.vue`, `sign-in.vue`, `sign-up.vue`
- `app/pages/index.vue`, `app/composables/useLocale.ts`
- `app/components/GuestQuoteByPhone.vue`, `app/components/ShareLinkCard.vue`, `app/components/ReferralShare.vue`, `app/components/PriceCalculator.vue`

**Backend** — branch `review/2026-12-28-growth-loops`:
- `accounts/services/referrals.py` (referral request count)
- `accounts/serializers.py` (`referral_requests`)
- `api/workflow_views.py` (normalize/persist referral on guest-by-phone draft)
- `api/test_growth_loops.py` (2 new tests)

No database migration is needed for the backend changes. Nothing has been pushed or deployed.

## Verification

- Live: probed `/api/public/stats/`, anonymous phone endpoints, downloaded live JS chunks, Playwright against `https://printy.ke` (before screenshots).
- Static export served on `:3100`: Playwright verified confirm-email POST + real error, email/role prefills, `?ref` persistence, sign-up sending `referral_code`, guest paused fallback, and enabled phone flow (local test env only).
- DB check: referral attribution and guest request `QR-20261228-0126` (`created_by=None`, phone `254712345678`, draft snapshot ref `5LLW78`).
- Frontend: `yarn test` — 27 files / 171 tests pass. `yarn typecheck` — 14 errors, all in the global `@nuxt/devtools` install under `AppData/Roaming/npm`, 0 in `app/`, `server/`, `tests/`. `yarn build` (`nuxt generate`) succeeds (36 routes) after temporarily disabling `devtools` and `typeCheck` for the local build, because the global devtools install breaks Vite 8/rolldown typechecking on this machine; `nuxt.config.ts` was restored.
- Backend: `pytest api/test_growth_loops.py accounts/test_phone_verification_flow.py` — 51 passed.

## Top ten fixes by impact / effort

| # | Fix | Impact | Effort | Status |
|---|---|---|---|---|
| 1 | Fix static-build query handling (confirm-email, email/role prefill, referral capture) | Critical | Low | Done locally |
| 2 | Deploy frontend + backend branches and add smoke test for static deep links with query params | Critical | Low–Med | Next |
| 3 | Decide SMS/OTP: enable `PHONE_OTP_ENABLED` with budget or gate phone UI behind a public capability flag | High | Low (ops) / Med | Open — 503 on live |
| 4 | Homepage trust/dispute/history marketing + real stats + EN/SW | High | Low | Done locally |
| 5 | Resolve release-at-READY gap (tighten `release_managed_job_payouts` or align T&C/UI copy) | High | Med | Open — policy decision |
| 6 | Add phone-only sign-up mode to auth screen (backend contract is ready) | Med–High | Med | Open — blocked on SMS |
| 7 | Printer onboarding checklist + "under review" status + admin SLA + rate templates | High | Med | Open |
| 8 | Put WhatsApp share on manager quote page and buyer handover/completion page | Med | Low | Open |
| 9 | Make stats counters clickable and add a real public manager/shop directory | Med | Low–Med | Open |
| 10 | Clean stale docs (`TODO.md`, docs saying "not deployed"), add release smoke checklist | Low–Med | Low | Open |
