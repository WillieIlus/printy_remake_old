# Guest quote continuity and login gates

Tested on 25 December 2026 against the local Nuxt app and the audit `printy_api` copy. The backend change is in `backend-patches/printy_api-guest-quote-submission.patch`; it is not a production deploy.

## What the calculator now preserves

- A guest draft is written to `sessionStorage` for the current tab and mirrored to `localStorage` for the same browser origin. Both also keep a stable guest `sessionKey`.
- Real edits save a server-side guest draft. Opening `/quote` without editing does not create an empty draft that later looks resumable.
- Registration sends `session_key` and `guest_draft_id`; sign-in/sign-up claim that draft instead of creating a second one. Authenticated buyers use `/api/calculator/drafts/` for list, detail, update and send.
- `/quote?draft=<id>` restores a server draft after authentication. The guest session key is not put in the URL.
- Product, quantity, every product-specific specification, location, notes, artwork, selected manager and speed are restored. Restoration no longer depends on the default product changing, which had caused quantity `100` to overwrite a restored `425` on a fresh device.
- The guest submit button now preserves the complete current quote URL in `next`, including a product or draft query.

## Browser verification

| Scenario | Result | Evidence |
|---|---|---|
| Same-tab sign-in | Quantity `250`, location, notes, artwork and faster speed restored; submitted successfully | `/tmp/audit/output/evidence/continuity-signin.json` |
| Same-tab sign-up and email verification | Quantity `375`, location and notes restored after verification and sign-in | `/tmp/audit/output/evidence/continuity-signup.json` |
| New tab | New tab had no tab-scoped draft and restored the shared local draft | `/tmp/audit/output/evidence/continuity-contexts.json` |
| Fresh browser context / another device | Quantity `425`, location, notes, artwork, manager and faster speed restored through the server draft | `/tmp/audit/output/evidence/continuity-contexts.json` |
| Non-default product and specifications | Flyers, quantity `275`, A4, double-sided, black-only, half-fold, gloss lamination, GSM `120`, location and notes restored in a fresh context | `/tmp/audit/output/evidence/continuity-products.json` |
| Storage sources | `sessionStorage` alone, `localStorage` alone, and a new tab all restored quantity `456` | `/tmp/audit/output/evidence/storage-contexts.json` |
| Slow configuration race | A delayed config response did not overwrite the saved draft with empty inputs; Flyers and quantity `275` restored after it arrived | `/tmp/audit/output/evidence/restore-race-check.json` |
| Return path | `/quote?product=flyer` survived the guest sign-in gate as `next=/quote?product=flyer` | `/tmp/audit/output/evidence/next-gate-check.json` |
| Buyer and manager quote lists | Real API response shapes rendered saved drafts and submitted quote rows | `/tmp/audit/output/evidence/quote-list-check.json`, `quote-list-manager-check.json` |

Frontend checks: `yarn typecheck` passed and `yarn test --run` passed **34 tests**. Backend checks after the submission lock: **2461 passed, 5 skipped, 2039 subtests passed**.

## Duplicate submission prevention

The frontend has a busy guard and submits the same `draft_id`. The backend patch adds a transaction and row lock, plus a short cache lock for databases such as SQLite where `select_for_update()` is not a real row lock.

Verified with real authenticated requests:

- Retrying a completed submission returned `200`, the original intake and `already_submitted: true`.
- Two simultaneous first submissions returned `201` and `200` with the same intake; the database contained exactly one quote request for that draft.
- Evidence: `/tmp/audit/output/evidence/duplicate-submit.json`.

## User-facing login and verification gates

“Next” below means the local return path, never an external URL. `safeNextPath` rejects external, protocol-relative, backslash and auth-loop destinations.

| Gate | What the user has seen / what is preserved |
|---|---|
| `/quote` while configuring | No login is required. The user sees product choices, live server-priced estimate, quantity/specifications, location, notes, artwork upload, manager choices and speed. Guest edits are saved locally and to the guest server draft. |
| Calculator **Sign in to continue** | The user has already configured the quote. The calculator saves locally and makes a best-effort server save, then opens **Welcome back** with `next` set to the current `/quote` URL. The draft remains in browser storage and on the server. |
| Header **Sign in** / **Create account** on public pages | These are optional entry points, not forced gates. They carry the current page as `next`; the public page and its state remain available until the user chooses to authenticate. |
| Private `/buyer/**`, `/manager/**`, `/printer/**`, `/admin/**` routes | Global middleware first checks `/api/auth/me/`. A guest is sent to **Welcome back** with the full requested path in `next`. A signed-in user without the required role is sent to their home workspace. `/printer/shop` is the deliberate new-printer setup exception after authentication. |
| `/notifications` | Redirects to the signed-in user's role notifications page, or to **Welcome back** with `next=/notifications`. |
| Any API `401` outside the auth endpoints | `useApi` tries the auth refresh where appropriate, clears the stale user, and sends the user to **Welcome back** with the current path, query and hash in `next`. The current page may show its error/toast briefly before navigation. |
| Sign-in success | An explicit safe `next` wins. Without one, a buyer with a browser draft returns to `/quote`; a buyer without one is sent to their latest server draft as `/quote?draft=<id>`; other roles go to their workspace home. |
| Browser dropped the sign-in cookie | The password may be accepted but the session is not retained. The user sees an explanation and the cookie banner can offer **Open in new tab** / cookie permission instructions. |
| Sign-up | Registration itself is open. The form claims the guest draft before verification. After **Create account**, the user sees **We sent a verification link…** and **Go to sign in**; `next`, email and role are carried through the transition links. |
| Email confirmation | The signed link is public and shows **Email confirmed successfully**, **already verified**, or a specific invalid/expired-link error. Its **Sign in** link carries `next` and email when those were present. |
| Email link opened on another device | The default allauth email contains `key` and `email`, not `next`. The sign-in fallback therefore uses the claimed server draft; the guest session key is never needed in the email URL. |
| `/q/<token>` public quote | A guest can read the quote summary and sees **Sign in to accept** when acceptance is available. Accepting requires authentication; an already-accepted guest quote tells the user to sign in with the buyer account to view or pay. |
| `/client/<token>` signed client link | This is a phone-OTP gate rather than an account-login gate. The public order link asks for an SMS code before revealing the price and unlocking artwork/payment actions. |
| `/client-invite` | The invite claim is public and creates the client account/password; it does not require an existing login. |
| Email/phone verification inside a workspace | These are verification gates, not additional login pages. The workspace can show **Verify your email address to unlock every action** or the phone verification control while the backend enforces the relevant action. |

### Does only sign-in honor `next`?

No. Sign-in consumes `next`; sign-up and email confirmation propagate it through `authTransitionQuery`. The legacy `/sign-in?redirect=...` alias maps `redirect` to `next`, and `/sign-up` forwards its query. The calculator, quote header and public shell now preserve the current route. The notifications alias uses its fixed `/notifications` destination, logout intentionally has no return path, and the manager-join entry point starts a role-specific sign-up rather than a quote return path.

## Backend gate summary

- Public/guest calculator config, previews, recommended managers, guest draft upsert, artwork upload/detail/preview remain available without an account.
- Guest draft claim, authenticated draft list/create/detail/update/send, buyer quote feed, intake submission, quote acceptance, payments, messages, notifications and workspace dashboards require authentication.
- Buyer-only operations additionally use `IsBuyerActor`; manager/production/admin operations use their role, staff, superuser or marketplace permissions. A `401` follows the frontend sign-in redirect above; a `403` is a role/ownership/verification refusal and is shown as the backend error rather than treated as a guest quote loss.
- The complete effective API route permission inventory is in `docs/api-login-gates.txt`. It was generated from the audit backend URL resolver; `AllowAny` rows are public and every other row requires authentication and/or a role.
