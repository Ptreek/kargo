// Drains ai_notify_outbox and emails admins. Called by the team channel
// after a DM/mention send with the sender admin's JWT (JWT verification ON);
// the caller must be an admin. Recipient email is resolved server-side
// (service_role) from auth.users and never returned to a client.
// Uses the existing RESEND_API_KEY / KARGO_EMAIL_FROM secrets.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async (req) => {
  const auth = req.headers.get("Authorization") ?? "";
  const { data: caller } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  if (!caller?.user) return Response.json({ error: "denied" }, { status: 401 });
  const { data: profile } = await sb.from("profiles").select("role").eq("id", caller.user.id).single();
  if (profile?.role !== "admin") return Response.json({ error: "denied" }, { status: 403 });

  const { data: rows } = await sb.from("ai_notify_outbox")
    .select("*").eq("status", "pending").order("created_at").limit(20);
  let sent = 0;
  for (const r of rows ?? []) {
    const { data: user } = await sb.auth.admin.getUserById(r.recipient_admin);
    const email = user?.user?.email;
    if (!email) { await sb.from("ai_notify_outbox").update({ status: "skipped" }).eq("id", r.id); continue; }
    const subject = r.kind === "dm" ? "رسالة برايفت جديدة على سيستم kargo" : "حد منشنك على سيستم kargo";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("KARGO_EMAIL_FROM") ?? "Kargo <support@kargo.software>",
        to: [email], subject,
        text: `${r.snippet}\n\nافتح قناة التيم: https://kargo.software/ai-team.html\nتقدر توقف تنبيه الإيميل من إعدادات التنبيه في القناة.`,
      }),
    });
    await sb.from("ai_notify_outbox")
      .update({ status: res.ok ? "sent" : "failed", sent_at: res.ok ? new Date().toISOString() : null })
      .eq("id", r.id);
    if (res.ok) sent++;
  }
  return Response.json({ sent });
});
