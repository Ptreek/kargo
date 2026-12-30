import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { rankRecommendations, sanitizeSuggestions } from "../_shared/ai-provider.ts";

// Ranks deterministic supply suggestions with Gemini, falls back to Groq
// then Mistral, then to the deterministic ranking. Auth and CORS follow support-chat.
// Body: { lang?: "ar"|"en", metrics?: {name: number}, suggestions: [...] }
// Only aggregated numbers are accepted; see _shared/ai-provider.ts.

const cors = {
  "Access-Control-Allow-Origin": "https://kargo.software",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "login_required" }, 401);
  const url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "server_config" }, 500);
  const sb = createClient(url, service);
  const { data: { user }, error: ue } = await sb.auth.getUser(auth.slice(7));
  if (ue || !user) return json({ error: "login_required" }, 401);
  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const suggestions = sanitizeSuggestions(body.suggestions);
  if (suggestions.length === 0) return json({ error: "no_suggestions" }, 400);
  const result = await rankRecommendations({
    metrics: body.metrics,
    suggestions,
    lang: body.lang === "en" ? "en" : "ar",
  });
  return json(result);
});
