# Vision roadmap — remaining items needing Youssef's decision/approval

Implemented live through PR #46 plus the remaining-vision pass:
commission rate from admin settings (default 5%, stored locally and in
pro plan features as commission_pct, cafe field read-only with source),
cafe + merchant own-location UI (geolocation + manual lat/lng, validated,
saved to profiles), WhatsApp wa.me fallback abstraction (never auto-sends;
Business API-ready flag only), R2 env wiring (.env.example +
r2_config_status names-only), legal/pricing placeholders in one
KARGO_LEGAL config in ui.js, shift-count central-first UI attempt with
local fallback.

Needs separate explicit approval / credentials / decisions:

1. Shift counts central table: exact migration ready in
   supabase/proposed_shift_counts.sql — NOT applied live. Approve to apply.
2. Actual commission rate and who pays it (default 5% until decided).
3. Cloudflare R2 bucket + S3 API token in deployment .env
   (R2_ENDPOINT_URL, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET).
4. WhatsApp Business API account/number + server-side sender for
   automatic alerts (credentials must never live in the browser).
5. Pricing: branch vs establishment, supplier price, server-side
   trial-expiry enforcement; legal entity + contact email for
   privacy/terms (KARGO_LEGAL in ui.js).
6. Rotate the Supabase key exposed in git history (manual).
