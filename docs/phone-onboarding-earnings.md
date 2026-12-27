# Phone onboarding and earnings/payout remediation

`backend-patches/printy_api-phone-onboarding-earnings.patch` contains the backend
part of this remediation. The frontend changes are in this repository. **Nothing
in this branch has been deployed to production.**

## Approved behavior

- New accounts must capture a valid Kenyan M-Pesa phone number at sign-up. The
  number is normalized and saved as **unverified**; OTP verification is deferred
  until after sign-in in Settings. Account creation does not require OTP first.
- Settings distinguishes a missing number, a saved but unverified number, and a
  verified number. Legacy accounts are not backfilled or marked verified.
  Changing a number clears verification until the new number is confirmed.
- The post-sign-up/sign-in handoff opens phone verification in Settings unless
  an explicit safe `next` destination takes priority.
- Earnings and payout rows expose persisted payout status, amount, reference,
  dispute/hold state, phone proof, blockers, and a truthful next action. They do
  not invent an estimated payout date.
- Duplicate/replayed payout runs, provider failure/retry, ambiguous callbacks,
  and disputed-job holds remain guarded. Manual and external release paths use
  the same dispute/hold checks as automatic payouts.

## SMS scope: local fake only

No real SMS provider is selected or enabled by this remediation. A local DEBUG
stub may queue a fake code for UI/testing; the API explicitly says that no SMS
was sent and exposes the code only in the local/test echo mode. Production with
the stub remains paused/fail-closed, and code echo is restricted to
local/dev/test settings. A queued response from a real asynchronous provider is
not mislabeled as the local fake.

The existing `PAYOUT_REQUIRE_VERIFIED_PHONE` policy is not silently flipped: it
remains off by default. Phone proof and payout eligibility are exposed separately
so an unverified saved number is not described as verified. Enabling that strict
payout policy is a separate deployment/policy decision.

## Backend patch application

Start with backend main commit
`2511e54aeea0995b4a309f28896357061f509aff` and apply the existing patches in
this order:

1. `backend-patches/printy_api-audit-remediation.patch`
2. `backend-patches/printy_api-guest-quote-submission.patch`
3. `backend-patches/printy_api-manager-ownership.patch`
4. `backend-patches/printy_api-phone-onboarding-earnings.patch`

The new patch has **27 files**. It was checked with `git apply --check` on a
fresh clone after applying the three prerequisite patches, and all 27 resulting
files matched the tested audit workspace. It uses existing profile/payout fields;
no new database migration is included.

## Validation

- Backend audit workspace: **2497 passed, 5 skipped, 2041 subtests passed**
  (four existing warnings).
- Focused final phone/messaging/payout run: **150 passed, 53 subtests passed**.
- Frontend: `npm run typecheck` and `npm run build:server` passed; **46 Vitest
  tests passed**.
- Frontend browser suite: **34 passed, 1 skipped** (the pre-existing skipped
  four-role journey), using the available local Chromium binary.

## Frontend files

The main changes are in `app/pages/auth/sign-up.vue`, `sign-in.vue`,
`app/components/PhoneNumber.vue`, `EarningsPage.vue`,
`PayoutReview.vue`, `app/pages/admin/payments.vue`, and `app/utils/payout.ts`.
Regression coverage is in `tests/e2e/phone-onboarding.spec.ts`,
`tests/e2e/settings-money.spec.ts`, and `tests/unit/payout.test.ts`.

Existing uncommitted guest-quote and manager-ownership work was preserved; this
patch does not replace those deliverables.
