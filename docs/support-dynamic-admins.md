# Dynamic support@ to current admins (draft)

Flow: support@kargo.software -> Cloudflare Email Worker -> Supabase Edge Function
`inbound-support` -> dynamic admin lookup (profiles role=admin + Auth admin API,
same pattern as admin-notify) -> Resend to every current admin, reply_to = sender.

Removed admins stop automatically; new admins are included automatically.
No static recipient list. No secret values in code.

Secrets (names only):
- Supabase: INBOUND_SUPPORT_SECRET, RESEND_API_KEY, KARGO_EMAIL_FROM
- Cloudflare Worker: INBOUND_SUPPORT_URL, INBOUND_SUPPORT_SECRET

Protections: shared-secret header, loop header X-Kargo-Forwarded, automated-mail
headers blocked, size caps, support-only recipient check.

Not deployed. Deployment steps after approval:
1. Set INBOUND_SUPPORT_SECRET in Supabase and Cloudflare (same value, entered by owner).
2. Deploy Edge Function inbound-support.
3. Deploy Cloudflare Email Worker and bind it as Email Routing action for support@ only.
4. Send test mail, verify every current admin receives, remove a test admin role and retest.

Limits v1: plain text only, attachments not forwarded, HTML stripped to raw body text.
