# Valid-cart negative proof + PostgREST resolution plan (staging only)

Status: **plan/tests only — not run, nothing applied live.** Running it
needs a staging project (or an approved test cafe) plus explicit
approval from Youssef + miles for any live step. No real order, account,
or production data is created by this plan: every attempt must be
*rejected* by the supplier-ordering gate, and the proof is that nothing
changed.

## Why the empty-cart proof is not enough

The live gate proof so far used an empty cart (`place_orders('[]')`),
which proves the gate fires but not that a *valid* cart — real merchant,
real in-stock product, correct quantity — is stopped before any write.
This plan closes that with a valid cart on staging/a test cafe.

## The ambiguity being removed

`place_order(p_merchant, p_items)` (2-arg wrapper) vs
`place_order(p_merchant, p_items, p_idempotency_key default null)`
(gated). PostgREST resolves named-parameter RPCs by parameter names, so
`POST /rest/v1/rpc/place_order {"p_merchant":…,"p_items":[…]}` matches
both overloads → **PGRST203 ambiguous** today. After
`supabase/proposed_place_order_wrapper_removal.sql` the same call
resolves to the gated 3-arg function and returns the gate error
(`KARGO: طلبات الموردين قريبًا / Supplier ordering is coming soon`)
while ordering is off — a clean, mappable refusal instead of an
ambiguity error. Checkout itself uses `place_orders` and is unaffected.

## Fixture (staging / approved test cafe only)

- One test cafe account (role `cafe`), one test merchant, one active
  product with known stock `S` and price, quantity `1` in the cart.
- Supplier ordering flag **off** (verify first; abort if on).
- Snapshot before (service-role SQL, read-only):
  `orders`, `order_items` counts; product `stock`;
  `notifications` count for cafe+merchant+admins;
  wallet/commission rows if those tables exist
  (`to_regclass` guard — absent table = recorded as n/a, not assumed).

```sql
select
  (select count(*) from orders)        as orders,
  (select count(*) from order_items)   as order_items,
  (select stock from products where id = '<PRODUCT_ID>') as stock,
  (select count(*) from notifications) as notifications;
-- wallet/commission, only if present:
select to_regclass('public.wallet_transactions'),
       to_regclass('public.wallets');
```

## Attempts (as the test cafe, via PostgREST with its own JWT)

| # | Call | Expected while gate off |
|---|------|-------------------------|
| A1 | `place_orders` valid cart + idempotency key | gate error `KARGO … قريبًا`, no order id |
| A2 | `place_order` named `{p_merchant, p_items, p_idempotency_key}` valid | gate error |
| A3 | `place_order` named `{p_merchant, p_items}` only | before removal: PGRST203 ambiguous; **after removal: gate error** (the resolution proof) |
| A4 | A1 repeated concurrently ×2, same key | both gate error, still zero rows |
| A5 | A1 as merchant JWT and as anon | existing role/permission refusal, zero rows |
| A6 | Direct `insert` into `orders`/`order_items` as cafe | RLS refusal (no insert policy) |

## Assertions after every attempt

Re-run the snapshot; **all values identical to before**: zero new
`orders`/`order_items` rows, `stock` unchanged, zero new
`notifications`, wallet/commission counts unchanged (or n/a recorded).
Any delta = proof failed, stop and report, do not retry into a write.

## Also verify (read-only)

- `to_regprocedure('public.place_order(uuid,jsonb)')` is null after the
  migration; 3-arg and `place_orders(jsonb,uuid)` still exist with
  `authenticated` EXECUTE, `anon` denied.
- Internal cafe flows still work with the gate off (inventory, recipes,
  consumption, waste, shift) — spot-check one read each.
- Idempotent replay of a *pre-gate* order still returns that order with
  no side effects (existing behaviour, miles's condition).

## Approvals needed before running/applying

1. Youssef + miles explicit approval to apply the wrapper-removal
   migration (its own transaction) — production and/or staging.
2. A staging project or named test cafe/merchant/product to run A1–A6
   against; credentials only via the secure flow, never in chat.
3. Separate approval before ever flipping supplier ordering on.
