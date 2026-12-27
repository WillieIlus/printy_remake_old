# Real-time invalidation with Django Channels

`backend-patches/printy_api-channels.patch` is a separate phase-3 backend patch. It is applied **after** the validated prerequisite state and `backend-patches/printy_api-realtime.patch`; it does not replace the earlier copy/privacy patches.

## Architecture

- Daphne serves Django HTTP and WebSocket traffic through `config.asgi:application`.
- `REDIS_URL` configures both the existing shared cache and `channels_redis`. Production must use Redis for the channel layer; the in-memory layer is only for local development and tests.
- `/ws/realtime/` is an authenticated, read-only Channels socket. It accepts the existing HttpOnly JWT access cookie, with Django session authentication as a fallback. No user id or token is accepted in the URL or in a client message.
- Browser origins are checked against the existing CORS/CSRF trusted-origin settings. A loopback Nuxt/nginx proxy can forward the original origin with `X-Forwarded-Host` and `X-Forwarded-Proto`; those headers are trusted only from a loopback peer **and** the resulting origin must be in the configured allowlist. Nitro normalizes `ws`/`wss` to `http`/`https` for Django's origin check.
- Each connection joins `printy-user-<id>` and a generic presence group. Events are sent only to the intended user's group. A generic presence invalidation contains no user identity or presence value.
- Notification, message, read-receipt and presence publication schedules Channels delivery with `transaction.on_commit`. A rolled-back transaction cannot emit a socket event. Redis/channel-layer failures do not roll back the database action.
- Socket payloads are allowlisted identifiers and timestamps needed by the existing watchers. They do **not** contain message bodies, sender/recipient ids, notification text, or unread counts. The browser refetches through the existing authorized APIs; role and object privacy remain in Django/DRF.
- Legacy SSE remains available for compatibility and typing indicators. Typing is deliberately not published on the invalidation-only Channels socket.

## Frontend behavior

`useLive` prefers the credentialed WebSocket. On connection it establishes a cursor through the existing `/api/me/changes/` endpoint. Socket events trigger authorized API watchers and, where needed, a changes-feed refresh. The 8-second `/api/me/changes/` poll remains active as the reconnect fallback.

The workspace shell shows **Live**, **Reconnecting**, **Connecting**, or **Offline**, and provides a **Refresh** button. Unexpected network disconnects and failed handshakes show Reconnecting and retain polling; browser-offline and post-connect authentication/origin closes show Offline. The manager dashboard uses the same states. Manual Refresh replays the authorized changes feed and reloads authorized contacts without putting credentials in JavaScript, then reconnects if needed.

Quote, job, message, notification, and dashboard cards reload through this same feed and their authorized API projections. The buyer shell also mounts a modal for `quote_sent`, `quote_revised`, `quote_price_updated`, and `quote_date_updated`: it loads `dashboard/client/quotes/{id}/`, deduplicates socket/polling responses, and ignores manual replay rows. A manager revision can publish both `quote_sent` and `quote_price_updated`; the response fingerprint keeps that sequence to one modal. The NEW ribbon is limited to an unread quote request whose first quote has not been sent, and card ages use ticking relative timestamps such as `(30 seconds ago)`.

For a Node/Nuxt deployment, `server/routes/ws/realtime.ts` proxies the same-origin `/ws/realtime/` URL and forwards the HttpOnly cookie. Static builds derive `wss://api.printy.ke/ws/realtime/` from `NUXT_PUBLIC_API_BASE`. nginx must forward WebSocket upgrade headers and must not buffer the socket.

## Apply

From the validated phase-2 backend checkout:

```sh
git apply --check /path/to/printy_remake/backend-patches/printy_api-channels.patch
git apply /path/to/printy_remake/backend-patches/printy_api-channels.patch
python manage.py makemigrations --check --dry-run --settings=config.test_settings
python manage.py check --settings=config.test_settings
```

No database migration is required. Install `requirements.txt` before starting Daphne:

```sh
pip install -r requirements.txt
daphne -b 0.0.0.0 -p 8000 config.asgi:application
```

The deployment script uses `PRINTY_ASGI_UNIT` (default `daphne`). Merge the `/ws/` blocks from the backend and frontend nginx examples, then run `sudo nginx -t` on the actual server. See `docs/DEPLOY_NOTES.md`, `docs/PRODUCTION_DEPLOYMENT_RUNBOOK.md`, and `docs/env_vars.md` in the backend patch.

## Validation

- Django system check passed with only the existing stub-SMS and sandbox-M-Pesa warnings; no migrations or broken dependencies were reported.
- Focused backend realtime + Channels tests: **21 passed** (11 existing realtime tests and 10 new Channels tests), covering authentication, origin allowlisting, post-commit/rollback behavior, payload allowlisting, disconnect cleanup, and simultaneous buyer/manager/printer isolation.
- The three-role test passed with the real `channels_redis` backend against a temporary Unix-socket Redis server: **1 passed**. The same three-role test passed through the production Nitro WebSocket proxy with temporary users and real Redis.
- Nuxt typecheck passed. Full frontend suite: **103 tests passed across 14 files**, including socket lifecycle, polling fallback, SSE typing compatibility, connection-state tests, and new-request/relative-time coverage.
- Audit-checkout revision integration passed with real Redis: the actual manager prepare/send endpoints published `quote_sent` followed by `quote_price_updated`; the authenticated buyer socket, changes polling, buyer/manager detail reloads, and outsider rejection all succeeded (**1 integration test**). The focused realtime/Channels selection also passed **34 tests**.
- A temporary jsdom component interaction test passed (**1 test**) for opening, dismissing, paired-event dedupe, and a genuinely new revision. A real Chromium browser run was not completed because the sandbox could not download its browser binary.
- Full backend suite: **2,539 passed, 7 skipped, 2,056 subtests passed** (earlier full-suite checkpoint).
- Production static build passed with **36 prerendered routes**; the Node/Nitro production build also passed.
- No production deployment, live SMS, live payment, or real production Redis connection was performed.
