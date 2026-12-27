# Manager ownership backend patch

`backend-patches/printy_api-manager-ownership.patch` contains the quote-request
manager ownership, response-window, buyer projection, direct-shop, and admin
reporting changes. It has **not** been applied to production or deployed.

## Validated base and apply order

The patch was generated and checked against `printy_api` main commit
`2511e54aeea0995b4a309f28896357061f509aff`, with these existing patches already
applied:

1. `backend-patches/printy_api-audit-remediation.patch`
2. `backend-patches/printy_api-guest-quote-submission.patch`
3. `backend-patches/printy_api-manager-ownership.patch`

It is not a patch for the older `58ae88d` server baseline. Bring the backend to
the current main baseline through the existing backend deployment flow first,
then apply the patches in that order. The audit-remediation and guest-continuity
artifacts remain separate; the ownership patch does not replace or remove them.

No new database migration is required: the patch uses the existing nullable
`QuoteRequest` ownership/response fields and stores reassignment history in the
existing request snapshot.

## Behavior included

- Real managers are distinguished from Printy house/queue accounts. Historical
  ownership remains identifiable after verification or active-status changes,
  while new assignments require an active, verified, assignable manager.
- Single-item submissions inherit the source manager. Pre-job responses are
  recorded even when no `JobManagerAssignment` exists.
- Buyer projections expose safe ownership state, public manager name, enforced
  deadline, and next step without internal response notes.
- Direct-shop intake retains the shop owner in the database for legacy routing,
  but exposes closed ownership with no real manager or response-by promise.
- Admin reporting includes ownership/unmatched/overdue metrics and uses the same
  manager classification rules as assignment and verification views.
- Existing legacy rows are not given retroactive deadlines automatically.

## Verification

- Full audit backend suite: **2479 passed, 5 skipped, 2039 subtests passed**.
- Clean-base focused patch suite: **53 passed, 1 skipped, 33 subtests passed**.
- Frontend: `npm run typecheck` passed; **40 tests passed**.
- The patch applied with `git apply --check` to a fresh export with the two
  prerequisite patches, and all 22 patched files matched the tested workspace.
