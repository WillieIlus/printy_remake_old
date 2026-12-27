# Shared Redis and cache-backed runtime state

## Scope

`backend-patches/printy_api-shared-redis-cache.patch` is a separate backend patch. Apply it **after** the existing audit-remediation, guest-quote-submission, manager-ownership, and phone-onboarding-earnings patches. It does not replace or revert those patches.

The browser continues to use the existing same-origin `/api` proxy. Redis URLs, credentials, connections, OAuth tokens, and throttle counters stay on the Django server; no browser Redis client or credentials are introduced.

## What changed

- All project DRF throttles explicitly use Django's default-cache proxy. Production `config/settings.py` requires `REDIS_URL` and configures `django.core.cache.backends.redis.RedisCache`; LocMem remains limited to DEBUG/test runs. This covers login, client OTP request/verify, calculator, public recommendation, and the other existing throttles without changing their rate policies.
- Both Daraja STK clients now share one OAuth cache key scoped by Daraja base URL and consumer key. Tokens are cached for `expires_in - 60` seconds. The legacy `mpesa_payments` client also retains a database restart fallback, scoped by the new `MpesaAccessToken.cache_key` field so tokens cannot cross credential/environment boundaries. Migration: `mpesa_payments.0003_mpesaaccesstoken_cache_key`.
- Chat presence is touched by both `/api/me/changes/` and `/api/me/contacts/` polls. The existing 45-second online window and last-seen serialization are unchanged.
- The calculator product-availability map remains fingerprint-keyed with a 60-second cache TTL. Anonymous recommended-manager responses use a 20-second cache and `Cache-Control: public, max-age=20`; authenticated responses remain `no-store` and bypass that public entry.
- JWT rotation grace markers and the M-Pesa STK-query cooldown use the shared cache. A missing JWT rotation marker fails closed, so an explicit logout cannot be mistaken for a rotation; the cooldown uses atomic `cache.add`, so another worker cannot query the same prompt during the cooldown.

## Apply and migrate

From a `printy_api` checkout containing the prerequisite patches:

```sh
git apply --check /path/to/printy_remake/backend-patches/printy_api-shared-redis-cache.patch
git apply /path/to/printy_remake/backend-patches/printy_api-shared-redis-cache.patch
python manage.py makemigrations --check --dry-run --settings=config.test_settings
python manage.py migrate --noinput
python manage.py check
```

Set `REDIS_URL` in the backend environment before starting production gunicorn workers. Do not put it in the Nuxt runtime config or browser code.

## Validation

- Full backend pytest suite in the working audit tree: **2513 passed, 7 skipped, 2050 subtests passed**.
- Focused tests in a fresh clone after all prerequisite patches plus this patch: **75 passed, 5 skipped, 23 subtests passed**.
- `makemigrations --check --dry-run`: no changes detected.
- Frontend typecheck and Vitest: **46 tests passed across 5 files**.
- The five real-Redis tests were skipped locally because `TEST_REDIS_URL` was not set. They run in the existing CI PostgreSQL/Redis job. No real Redis connection, Daraja request, SMS delivery, deployment, or payout date was established by this work.
