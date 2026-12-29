// offer-rank — LLM ranking/explanation for deterministic offer candidates.
// Approved design 2026-12-29: numbers first, language model last. The client
// sends ONLY aggregated candidates (buckets/bands/reason codes, supplier
// pseudonyms); this function allowlists fields, asks Gemini to rank/explain,
// falls back to Groq then Mistral when their keys are configured, then to the
// deterministic score order. Output is validated: IDs subset of shortlist,
// no invented numbers. Provider/model names are never returned to users.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const cors = {"Access-Control-Allow-Origin":"https://kargo.software","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json = (b, s = 200) => new Response(JSON.stringify(b), {status: s, headers: {...cors, "Content-Type": "application/json"}});
const TIMEOUT_MS = 4000;

function sanitize(raw) {
  if (!Array.isArray(raw)) return [];
  const buckets = new Set(["0-2", "3-5", "6+", "unknown"]);
  const bands = new Set(["high", "medium", "low", "unknown"]);
  const confs = new Set(["high", "medium", "low"]);
  const reasonRe = /^[A-Z0-9_]{2,40}$/;
  return raw.slice(0, 20).map((c, i) => ({
    id: "C" + (i + 1),
    cover_bucket: buckets.has(c?.cover_bucket) ? c.cover_bucket : "unknown",
    risk: bands.has(c?.risk) ? c.risk : "unknown",
    confidence: confs.has(c?.confidence) ? c.confidence : "low",
    score: Math.max(0, Math.min(1, Number(c?.score) || 0)),
    reasons: (Array.isArray(c?.reasons) ? c.reasons : []).filter(r => reasonRe.test(String(r))).slice(0, 5),
    supplier: /^S\d{1,3}$/.test(String(c?.supplier || "")) ? String(c.supplier) : "S1",
  }));
}
function validate(payload, output) {
  if (!output || !Array.isArray(output.ranked)) return null;
  const allowed = new Set(payload.map(c => c.id));
  const allowedNumbers = new Set();
  payload.forEach(c => {
    allowedNumbers.add(String(c.score));
    (c.reasons.join(" ") + " " + c.cover_bucket).match(/\d+/g)?.forEach(n => allowedNumbers.add(n));
  });
  const seen = new Set(), ranked = [];
  for (const item of output.ranked) {
    if (!allowed.has(item?.id) || seen.has(item.id)) return null;
    seen.add(item.id);
    const ar = String(item.explanation_ar || "").trim().slice(0, 240);
    const en = String(item.explanation_en || "").trim().slice(0, 240);
    if (!ar || !en) return null;
    for (const n of (ar + " " + en).match(/\d+(?:\.\d+)?/g) || [])
      if (!allowedNumbers.has(n)) return null;
    ranked.push({id: item.id, explanation_ar: ar, explanation_en: en});
  }
  if (!ranked.length) return null;
  payload.forEach(c => { if (!seen.has(c.id)) ranked.push({id: c.id, explanation_ar: "", explanation_en: ""}); });
  return ranked;
}
function prompt(payload) {
  return `Rank these cafe restock offer candidates and explain each briefly. ` +
    `You must NOT invent numbers, prices, quantities or items. Use only the reason codes given. ` +
    `Return ONLY strict JSON: {"ranked":[{"id":"C1","explanation_ar":"...","explanation_en":"..."}]} ` +
    `with every id exactly once. Arabic in Egyptian dialect, short. Candidates: ${JSON.stringify(payload)}`;
}
function parseJson(text) {
  if (!text) return null;
  const m = String(text).match(/\{[\s\S]*\}/);
  try { return JSON.parse(m ? m[0] : text); } catch { return null; }
}
async function withTimeout(fn) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try { return await fn(ctl.signal); } finally { clearTimeout(t); }
}
async function askGemini(payload) {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  return await withTimeout(async (signal) => {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
      method: "POST", signal,
      headers: {"Content-Type": "application/json", "x-goog-api-key": key},
      body: JSON.stringify({contents: [{parts: [{text: prompt(payload)}]}],
        generationConfig: {maxOutputTokens: 900, temperature: 0.2, responseMimeType: "application/json"}})});
    if (!r.ok) return null; // 429/quota: no retry, next tier
    const d = await r.json();
    return parseJson(d?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join(""));
  }).catch(() => null);
}

async function askGroq(payload) {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) return null; // backup not configured yet: next tier
  const model = Deno.env.get("GROQ_MODEL") || "openai/gpt-oss-20b";
  return await withTimeout(async (signal) => {
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST", signal,
      headers: {"Content-Type": "application/json", "Authorization": `Bearer ${key}`},
      body: JSON.stringify({model, temperature: 0.2, max_tokens: 900,
        response_format: {type: "json_object"},
        messages: [{role: "user", content: prompt(payload)}]})});
    if (!r.ok) return null;
    const d = await r.json();
    return parseJson(d?.choices?.[0]?.message?.content);
  }).catch(() => null);
}
async function askMistral(payload) {
  const key = Deno.env.get("MISTRAL_API_KEY");
  if (!key) return null; // backup not configured yet: deterministic tier
  const model = Deno.env.get("MISTRAL_MODEL") || "mistral-small-latest";
  return await withTimeout(async (signal) => {
    const r = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST", signal,
      headers: {"Content-Type": "application/json", "Authorization": `Bearer ${key}`},
      body: JSON.stringify({model, temperature: 0.2, max_tokens: 900,
        response_format: {type: "json_object"},
        messages: [{role: "user", content: prompt(payload)}]})});
    if (!r.ok) return null;
    const d = await r.json();
    return parseJson(d?.choices?.[0]?.message?.content);
  }).catch(() => null);
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", {headers: cors});
  if (req.method !== "POST") return json({error: "method"}, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({error: "login_required"}, 401);
  const url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({error: "server_config"}, 500);
  const sb = createClient(url, service);
  const {data: {user}, error: ue} = await sb.auth.getUser(auth.slice(7));
  if (ue || !user) return json({error: "login_required"}, 401);
  let body; try { body = await req.json(); } catch { return json({error: "bad_json"}, 400); }
  const payload = sanitize(body.candidates);
  if (!payload.length) return json({ranked: [], mode: "standard"});
  // Fallback chain (Youssef decision): Gemini -> Groq -> Mistral -> deterministic.
  for (const ask of [askGemini, askGroq, askMistral]) {
    const ranked = validate(payload, await ask(payload));
    if (ranked) return json({ranked, mode: "smart"});
  }
  return json({ranked: payload.map(c => ({id: c.id, explanation_ar: "", explanation_en: ""})), mode: "standard"});
});
