# Backend handover — manager quote pricing unification (frontend PR #19)

**Status:** frontend merged (`printy_remake` PR #19, merge commit `d29fa7c`).
This patch is **not yet applied to `printy_api` production** — apply it there
so the new frontend workspace works end-to-end, especially round corners.

## What the frontend does now

The manager quote detail page has **one** pricing workspace. Quantity,
printer, specs, lamination (on/off + type), round corners and markup all feed
**one** recalculation. The frontend depends on these existing endpoints
behaving as today — no new endpoints, no changed financial rules:

| Endpoint | Frontend sends | Frontend reads |
|---|---|---|
| `POST dashboard/partner/quotes/<id>/shop-options/` | specs object: `quantity?`, `lamination?` (`matt/gloss/soft-touch-lamination`), `corner_rounding?` (bool), `finishings?` (`[{slug: "corner-rounding"}]`) | `results[]`: `shop_id`, `name`, `can_produce`, `production_cost`, `preview_snapshot`, `cost_lines`/`production_breakdown`; `missing_fields` |
| `POST dashboard/manager/quote-requests/<id>/preview-pricing/` | `{shop_id, markup_pct, specs}` (same specs object) | `breakdown` = full `production_breakdown_from_preview` **plus** `printer_total`, `markup_pct`, `markup_amount`, `broker_client_price`, `platform_fee`/`printy_fee`, `broker_payout`/`manager_payout`, `printer_side_fee`, `printer_payout`, `client_total`, `manager_total_to_client`, `per_piece`, `fee_waived`; `eligible_shops[]` with production cost + breakdown + `cost_lines`. Amounts arrive as strings — frontend parses them. |
| `GET pricing/speed-options/?shop=&base_production_cost=&markup_pct=&quote_request=` | manager role + `markup_pct` + `quote_request` | `options[]`: `price` (production for tier), `client_price` (client pays), `label`, `turnaround_hours`; also `markup_pct`, `fee_waived`, `base_client_price` |
| `POST dashboard/partner/quotes/<id>/prepare/` | `{shop, pricing_snapshot{selected_shops:[{id, slug, preview}]}, markup_pct, note, ...specs}` | frozen split (`manager_total_to_client`, `printer_payout`, `manager_payout`/`markup_amount`, `printy_fee`) |
| `POST dashboard/partner/quotes/<id>/send-to-client/` | `{speed_tier?}` | sent quote; backend re-validates/recomputes server-side (unchanged) |

Notes the backend should keep honouring:

- `preview-pricing` returns **400 below the margin floor / above the markup
  cap** — the frontend surfaces that as an explicit error, never a guessed
  price. Keep it.
- `prepare` derives the base price from `pricing_snapshot.selected_shops[].preview.totals`
  and validates `quantity` against the preview quantity. The frontend always
  sends a snapshot priced at the current inputs, so this stays consistent.
  Extra spec keys in the prepare body are currently ignored by the serializer
  (tolerated, same as `note` always has been).
- Whole-KES split identities are unchanged:
  `client_total = production_cost + manager_markup`;
  `shop_payout + manager_payout + printy_fee = client_total`.

## The gap this patch closes (round corners)

Everything above already works **except round corners**: the manager payloads
drop `corner_rounding`/`finishings`, so a shop is never priced for corner
rounding and the finishing never reaches the engine. The patch
(`printy_api-manager-quote-addons.patch`, 8 insertions, 3 files) fixes
exactly that:

1. **`api/dashboard_views.py`** — `_assigned_request_match_payload` now picks
   `corner_rounding` and `finishings` from overrides/nested/calculator inputs,
   so both `shop-options` and `preview-pricing` specs carry them into matching.
2. **`api/workflow_serializers.py`** — `PartnerAssignedRequestShopOptionsSerializer`
   declares optional `corner_rounding` (Boolean) and `finishings` (JSON) so
   they survive validation into `validated_data`.
3. **`services/production_matching.py`** — `_explicit_finishing_requirements`
   maps truthy `corner_rounding` to the canonical `corner-rounding`
   requirement (the `finishings[]` slug path already worked via
   `normalize_finishing_slug` / `resolve_finishing_rate_for_slug`).

Behaviour after the patch (unchanged platform rules):

- A shop with an active corner-rounding rate (`round_corner_piece` family —
  see `finishing_normalization.py`) prices a `round_corners` line; the
  frontend displays it and includes it in every total.
- A shop without the rate is `can_produce: false` for that spec when corners
  are requested — **unless no shop on the platform offers corner rounding**,
  in which case `_finishing_selections` treats it as a preference and matching
  proceeds without it (frontend then detects the missing line and rolls the
  toggle back with a "price unchanged" message instead of guessing).
- If the business wants round corners actually sellable, shops still need an
  **active** `round_corner_piece` rate row confirmed on their rate cards
  (seed rows exist but are inactive). That's data configuration, not code.

## Apply + deploy

```bash
# in printy_api checkout (verified against main 6b3dcef, 2026-12-29)
git apply printy_api-manager-quote-addons.patch
python -m py_compile api/dashboard_views.py api/workflow_serializers.py services/production_matching.py
python manage.py test api.test_production_matching   # finishing + preview-pricing coverage
```

Then deploy as usual. Suggested smoke checks (manager auth):

```bash
# 1) shop-options with round corners — expecting a priced round-corners line
#    for shops that have the rate, can_produce=false (not a 500) for others:
curl -X POST $API/dashboard/partner/quotes/<id>/shop-options/ \
  -H "Authorization: Bearer <manager-token>" -H "Content-Type: application/json" \
  -d '{"quantity":100,"lamination":"matt-lamination","corner_rounding":true,"finishings":[{"slug":"corner-rounding"}]}'

# 2) preview-pricing must reconcile with (1): breakdown lines sum to
#    printer_total; printer_payout + manager_payout + printy_fee == client_total:
curl -X POST $API/dashboard/manager/quote-requests/<id>/preview-pricing/ \
  -H "Authorization: Bearer <manager-token>" -H "Content-Type: application/json" \
  -d '{"shop_id":<shop>,"markup_pct":100,"specs":{"quantity":100,"lamination":"matt-lamination","corner_rounding":true,"finishings":[{"slug":"corner-rounding"}]}}'

# 3) prepare with the snapshot from (1), then send — sent total must equal
#    the preview client_total for the same inputs (no lamination/corners
#    dropped between preview and prepare).
```

## Optional follow-ups (not in this patch, not required)

- Declare optional `lamination`/`corner_rounding`/`finishings` on
  `PartnerAssignedQuoteCreateSerializer` for explicitness — functionally
  neutral today because pricing comes from the snapshot preview.
- Activate/seed `round_corner_piece` rates for shops that offer rounding, so
  the toggle prices instead of rolling back.

## References

- Frontend: `printy_remake` PR #19 (`app/pages/manager/quotes/[id].vue`,
  `app/utils/quotePricing.ts`, `tests/quote-pricing.test.ts`).
- Patch verified: `git apply --check` clean + `py_compile` clean against
  `printy_api` main `6b3dcef`.
