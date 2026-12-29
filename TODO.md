# Remaining work

Status on 24 December 2026, after testing against a local `printy_api` on Redis and PostgreSQL.
M-Pesa ran through the backend's sandbox stub. SMS was stubbed and email was written to files.

## Backend (`printy_api`): patch waiting to be applied

The server still runs `58ae88d`, so none of this is live. A deploy that says "No pending migrations" ran
without the patch.

`backend-patches/printy_api-chat-delivery-and-open-points.patch` holds four commits on top of `printy_api`
`main` (`58ae88d`). In a clone of `printy_api`, with the path to this file:

```sh
git checkout main && git pull
git am /path/to/printy_api-chat-delivery-and-open-points.patch
git push origin main
```

Then on the server, in the `printy_api` folder: `git pull --ff-only && scripts/deploy.sh`. It

- runs one small migration (`clients/0002`),
- needs `REDIS_URL`, installs a local Redis when it is missing, and stops before the restart when Redis
  does not answer,
- installs `printy-reminders.timer` with `sudo`. If that fails it prints a warning and goes on. The
  commands to do it by hand are in `docs/DEPLOY_NOTES.md`, section 6. Check with
  `systemctl list-timers printy-reminders.timer`.

This app also works without the patch. Until it is deployed there are no photos, online dots, speed choice,
problem actions, phone confirmation, decline reason, payout figures, event emails or reminders, and the
printer still passes the quality check.

How it works with the patch:

- **Quality check.** When the printer has finished, the manager approves the work or sends it back with a
  note. Nothing can be dispatched before the approval. A job without a manager keeps the old rule. Orders
  that already passed the old check go on as they are.
- **Reminders.** After 12 hours whoever has to act gets one email, after 24 hours the manager too. Only in
  working hours, and a printer only once the planned production time is over. `docs/EMAIL_DELIVERY.md` in
  `printy_api` has the rules.

By design, not a fault: every recommended manager shows the same price for the same job, and
`on_time_pct` stays empty until a manager has 10 completed jobs.

Still open:

1. **The manager cannot see the finished work on the page.** The check assumes that they look at it in the
   shop. The backend can store proof files, but this app has no place where a printer adds a photo.

## Manager ownership backend

- [ ] Apply `backend-patches/printy_api-manager-ownership.patch` after the
      audit-remediation and guest-submission patches on the current backend main
      baseline, then deploy it. See `docs/manager-ownership.md` for the validated
      base, apply order, behavior and test evidence. It has not been applied to
      production by this frontend branch.

## Phone onboarding and earnings backend

- [ ] Apply `backend-patches/printy_api-phone-onboarding-earnings.patch` after the
      audit-remediation, guest-submission and manager-ownership patches on the
      current backend main baseline, then deploy it through the normal backend
      flow. See `docs/phone-onboarding-earnings.md` for behavior, local-only SMS
      scope, apply order and test evidence. It has not been applied to production
      by this frontend branch; no real SMS provider or payout date is promised.

## Shared Redis and cache-backed runtime state

- [ ] Apply `backend-patches/printy_api-shared-redis-cache.patch` after the
      audit-remediation, guest-submission, manager-ownership and
      phone-onboarding-earnings patches, then run its `mpesa_payments.0003`
      migration through the normal backend deploy flow. See
      `docs/shared-redis-cache.md` for the shared-counter/token/presence/cache
      behavior, validation evidence and the real-Redis test limitation. It has
      not been applied to production by this frontend branch.

## Real-time reconciliation

- [ ] Apply `backend-patches/printy_api-realtime.patch` after the validated copy-rewrite and shared-Redis prerequisite state, then deploy through the normal backend flow. It adds authenticated SSE, typing, presence, and post-commit event publication with polling fallback. See `docs/realtime.md` for behavior, apply order, validation, and the real-Redis limitation. The frontend integration is in this branch; no production deployment has been performed.

## Money card finishing add-ons backend

- [ ] Apply `backend-patches/printy_api-manager-quote-addons.patch` to `printy_api`
      and deploy it. It lets the manager Money card's optional Lamination and
      Round corners add-ons re-price through shop-options/preview-pricing
      (`corner_rounding`/`finishings` pass-through plus the production-matching
      requirement). Lamination already prices on the current backend; round
      corners need this patch — until it is deployed the Money card says so
      instead of inventing a price. The patch was verified with
      `git apply --check` against `printy_api` main and `py_compile`; it has
      not been applied to production by this frontend branch.

## Calculator design (`/quote`)

- [ ] Add the Aglet Sans files to `public/fonts/` and `url()` sources to
      `app/assets/css/calculator-fonts.css`. Without them, only a locally installed copy is used.
- [ ] Add the images the design files reference under `export/`; they were never supplied.
- [ ] Compare side by side with `printy-calculator.html` and `recommended-manager-card.html`.
      Option chips come from the backend's configuration, so they differ from the mockup's.

## Frontend

- [ ] Automated tests cover `app/utils/format.ts` (`yarn test`) and a small Playwright suite in
      `tests/e2e/` (page loads, list rows opening their record, chat, handover code, problem actions, quality check, phone number and money), which CI does not run. The four-role journey spec is skipped.
- [ ] Have someone who owns the legal text check `/terms`, `/privacy` and `/help`. They were copied
      unchanged from `printy_ui` (version 2.0) and may describe it rather than this app.
- [x] Guest quote continuity: the calculator keeps a tab-scoped `sessionStorage` draft and a same-browser
      `localStorage` mirror, saves real edits to a server-side guest draft, and claims that draft during
      sign-up/sign-in. Authenticated buyers use `/api/calculator/drafts/`; `/quote?draft=<id>` restores the
      product, specifications, location, notes, artwork, manager and speed on another device. Multi-role
      account switching stays in `localStorage` (it is not a demo switcher).
- [ ] Apply `backend-patches/printy_api-guest-quote-submission.patch` to `printy_api` and deploy it. The
      patch makes intake submission atomic and idempotent under retries and concurrent submissions; the
      audit copy passed the full backend suite, but the production backend has not been changed by this
      frontend branch. See `docs/guest-quote-continuity.md` for the browser matrix and login-gate inventory.

## Not yet tested

- [ ] Sending a payout through M-Pesa B2C (`AUTO_PAYOUTS_ENABLED` is off).
- [ ] Refund and release outcomes of a dispute (only "Dismiss" was exercised).
- [ ] Real M-Pesa, SMS and email delivery.
- [ ] The reminder timer on a real server. The commands and the install step were tested on their own.
- [ ] A production deployment (HTTPS, real domain, cookie and CSRF settings).

## Before deploying

- Follow the Deploy section in `README.md`.
- Static hosting was tested on local HTTPS stand-in domains, not on the real host. After deploying,
  check sign-in, a reload after 30 minutes, artwork upload and file download.
