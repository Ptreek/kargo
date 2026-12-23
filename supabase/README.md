# Supabase SQL records

The single canonical schema is the **root `schema.sql`**. Files here
are records of migrations already applied to the live project at the
owner's explicit approval; they are kept for audit and are referenced
by the contract tests, so do not rename them casually:

- `proposed_cashier_tokens.sql` — applied 2026-12-17
  (`kargo_cashier_sync_tokens`).
- `proposed_public_plans.sql` — applied 2026-12-20
  (`kargo_public_plans_read`).
- `proposed_shift_counts.sql` — applied 2026-12-20
  (`kargo_shift_counts_central`).
- `schema.sql` — **deprecated** stub that raises an exception on
  purpose; never run it. Run the root `schema.sql` instead.

Live schema changes, RLS widening, and data deletion always need the
owner's explicit approval first.
