// Shared AI ranking layer for Edge Functions.
//
// Design (approved): deterministic system calculations come first. The
// caller sends aggregated metrics + deterministic suggestions; Gemini
// (primary) only ranks and explains them, Groq then Mistral are the
// automatic fallbacks on error/timeout/quota, and a deterministic ranking
// is the last resort if all providers fail. The AI never invents items or numbers: its
// output is validated against the suggestion ids it was given.
//
// Secrets are server-side env vars only: GEMINI_API_KEY, GROQ_API_KEY,
// MISTRAL_API_KEY. Optional overrides: GEMINI_MODEL, GROQ_MODEL,
// MISTRAL_MODEL, AI_TIMEOUT_MS.
// Only aggregated numbers are sent to providers, never raw records.

export interface Suggestion {
  id: string;
  label?: string;
  score?: number;
  daysCover?: number;
  qty?: number;
  [key: string]: unknown;
}

export interface Recommendation {
  id: string;
  rank: number;
  reason: string;
}

export interface RankResult {
  provider: "gemini" | "groq" | "mistral" | "deterministic";
  recommendations: Recommendation[];
}

export interface RankInput {
  metrics?: Record<string, unknown>;
  suggestions: Suggestion[];
  lang?: string;
}

interface Deps {
  fetchFn?: typeof fetch;
  env?: (name: string) => string | undefined;
  timeoutMs?: number;
}

const NUMERIC_KEYS = ["score", "daysCover", "qty", "stock", "dailyUse", "leadDays", "wastePct"];
const MAX_SUGGESTIONS = 50;
const MAX_REASON = 220;

function defaultEnv(name: string): string | undefined {
  const d = (globalThis as { Deno?: { env: { get(n: string): string | undefined } } }).Deno;
  return d?.env.get(name);
}

function finiteNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

// Keep only aggregated numbers: drop strings/objects from metrics so no
// raw or identifying data can reach a provider by accident.
export function sanitizeMetrics(metrics: Record<string, unknown> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!metrics || typeof metrics !== "object") return out;
  for (const [k, v] of Object.entries(metrics).slice(0, 40)) {
    const n = finiteNumber(v);
    if (n !== undefined) out[String(k).slice(0, 60)] = n;
  }
  return out;
}

export function sanitizeSuggestions(suggestions: Suggestion[]): Suggestion[] {
  if (!Array.isArray(suggestions)) return [];
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of suggestions.slice(0, MAX_SUGGESTIONS)) {
    if (!s || typeof s.id !== "string" || !s.id.trim()) continue;
    const id = s.id.trim().slice(0, 80);
    if (seen.has(id)) continue;
    seen.add(id);
    const clean: Suggestion = { id };
    if (typeof s.label === "string") clean.label = s.label.slice(0, 80);
    for (const k of NUMERIC_KEYS) {
      const n = finiteNumber(s[k]);
      if (n !== undefined) clean[k] = n;
    }
    out.push(clean);
  }
  return out;
}

function deterministicReason(s: Suggestion, ar: boolean): string {
  if (s.daysCover !== undefined) {
    return ar
      ? `المخزون يكفي حوالي ${s.daysCover} يوم حسب الاستهلاك الحالي.`
      : `Stock covers about ${s.daysCover} days at current usage.`;
  }
  return ar ? "مرتب حسب حسابات السيستم." : "Ranked by the system calculations.";
}

// Last-resort ranking: highest deterministic score first, then lowest
// days of cover. Always available, never calls a provider.
export function deterministicRank(suggestions: Suggestion[], lang?: string): Recommendation[] {
  const ar = lang !== "en";
  return [...suggestions]
    .sort((a, b) =>
      (b.score ?? 0) - (a.score ?? 0) ||
      (a.daysCover ?? Number.POSITIVE_INFINITY) - (b.daysCover ?? Number.POSITIVE_INFINITY))
    .map((s, i) => ({ id: s.id, rank: i + 1, reason: deterministicReason(s, ar) }));
}

// Validate provider JSON: ids must come from the given suggestions, no
// duplicates, reasons are short strings. Missing suggestions are appended
// in deterministic order so the caller always gets the full list.
export function validateRanking(
  raw: unknown,
  suggestions: Suggestion[],
  lang?: string,
): Recommendation[] | null {
  const list = (raw as { recommendations?: unknown })?.recommendations;
  if (!Array.isArray(list) || list.length === 0) return null;
  const byId = new Map(suggestions.map((s) => [s.id, s]));
  const seen = new Set<string>();
  const out: Recommendation[] = [];
  for (const item of list) {
    const id = (item as { id?: unknown })?.id;
    const reason = (item as { reason?: unknown })?.reason;
    if (typeof id !== "string" || !byId.has(id) || seen.has(id)) return null;
    seen.add(id);
    out.push({
      id,
      rank: out.length + 1,
      reason: typeof reason === "string" && reason.trim()
        ? reason.trim().slice(0, MAX_REASON)
        : deterministicReason(byId.get(id) as Suggestion, lang !== "en"),
    });
  }
  for (const rec of deterministicRank(suggestions, lang)) {
    if (!seen.has(rec.id)) out.push({ ...rec, rank: out.length + 1 });
  }
  return out;
}

function buildPrompt(input: RankInput, suggestions: Suggestion[]): string {
  const ar = input.lang !== "en";
  return [
    "You rank cafe supply suggestions that a deterministic system already calculated.",
    "Rules: use ONLY the suggestion ids given; never invent items, quantities or numbers;",
    "order by urgency (low days of cover and high score first); one short reason per item",
    `in ${ar ? "Egyptian Arabic" : "English"}, based only on the numbers given.`,
    'Reply with JSON only, exactly: {"recommendations":[{"id":"...","reason":"..."}]}',
    `Aggregated metrics: ${JSON.stringify(sanitizeMetrics(input.metrics))}`,
    `Suggestions: ${JSON.stringify(suggestions)}`,
  ].join("\n");
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(prompt: string, env: (n: string) => string | undefined, fetchFn: typeof fetch, timeoutMs: number): Promise<unknown> {
  const key = env("GEMINI_API_KEY");
  if (!key) throw new Error("gemini_not_configured");
  const model = env("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const r = await fetchWithTimeout(fetchFn,
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 800, temperature: 0.2, responseMimeType: "application/json" },
      }),
    }, timeoutMs);
  if (!r.ok) throw new Error(`gemini_http_${r.status}`);
  const d = await r.json();
  const text = d?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
  return JSON.parse(text);
}

async function callGroq(prompt: string, env: (n: string) => string | undefined, fetchFn: typeof fetch, timeoutMs: number): Promise<unknown> {
  const key = env("GROQ_API_KEY");
  if (!key) throw new Error("groq_not_configured");
  const model = env("GROQ_MODEL") || "openai/gpt-oss-20b";
  const r = await fetchWithTimeout(fetchFn,
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 800,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
    }, timeoutMs);
  if (!r.ok) throw new Error(`groq_http_${r.status}`);
  const d = await r.json();
  const text = d?.choices?.[0]?.message?.content || "";
  return JSON.parse(text);
}

async function callMistral(prompt: string, env: (n: string) => string | undefined, fetchFn: typeof fetch, timeoutMs: number): Promise<unknown> {
  const key = env("MISTRAL_API_KEY");
  if (!key) throw new Error("mistral_not_configured");
  const model = env("MISTRAL_MODEL") || "mistral-small-latest";
  const r = await fetchWithTimeout(fetchFn,
    "https://api.mistral.ai/v1/chat/completions",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 800,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
    }, timeoutMs);
  if (!r.ok) throw new Error(`mistral_http_${r.status}`);
  const d = await r.json();
  const text = d?.choices?.[0]?.message?.content || "";
  return JSON.parse(text);
}

// Gemini primary -> Groq -> Mistral -> deterministic. Any provider error,
// timeout, quota response or invalid JSON moves to the next layer; this
// function itself does not throw for provider problems.
export async function rankRecommendations(input: RankInput, deps: Deps = {}): Promise<RankResult> {
  const suggestions = sanitizeSuggestions(input.suggestions);
  const env = deps.env || defaultEnv;
  const fetchFn = deps.fetchFn || fetch;
  const timeoutMs = deps.timeoutMs ?? (Number(env("AI_TIMEOUT_MS")) || 8000);
  if (suggestions.length === 0) return { provider: "deterministic", recommendations: [] };
  const prompt = buildPrompt(input, suggestions);
  const attempts: Array<["gemini" | "groq" | "mistral", () => Promise<unknown>]> = [
    ["gemini", () => callGemini(prompt, env, fetchFn, timeoutMs)],
    ["groq", () => callGroq(prompt, env, fetchFn, timeoutMs)],
    ["mistral", () => callMistral(prompt, env, fetchFn, timeoutMs)],
  ];
  for (const [provider, call] of attempts) {
    try {
      const ranked = validateRanking(await call(), suggestions, input.lang);
      if (ranked) return { provider, recommendations: ranked };
    } catch {
      // fall through to the next layer
    }
  }
  return { provider: "deterministic", recommendations: deterministicRank(suggestions, input.lang) };
}
