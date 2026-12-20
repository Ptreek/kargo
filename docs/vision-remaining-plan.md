# Vision roadmap — remaining items needing Youssef's decision/approval

Implemented live through PR #45 plus the vision completion pass:
forecasting/reorder/PO, WhatsApp wa.me reorder, waste, QA/OTP, wallet
ledger/settlement/commission math, shift inventory variance, invoice
text + PDF, merchant SKU velocity/slow-stock/clearance apply, Leaflet
Maadi map, R2 upload helper (env credentials only), Maadi pilot landing.

Needs separate explicit approval before any live change:

1. Shift counts central table (`shift_counts`: cafe_id, material, opening,
   received, expected_usage, closing, variance, unit_cost, created_at;
   RLS cafe-own + admin read) — today shift log is per-account local.
2. Commission rate source: admin/subscription-plan setting instead of the
   UI percentage field; decide the actual rate and who pays it.
3. Cloudflare R2 bucket + credentials in the deployment environment to
   actually run `upload_to_r2` for product images/invoice PDFs.
4. WhatsApp Business API account/number if reorder alerts should send
   automatically instead of wa.me links the cafe taps.
5. Real merchant/cafe coordinates in profiles for the delivery map
   (today: Maadi pilot point + manually added points).
6. Pricing decisions: per branch vs per establishment, supplier price,
   trial-expiry enforcement server-side, privacy/terms entity + contact.
7. Rotate the Supabase key exposed in git history (manual, see topic file).
