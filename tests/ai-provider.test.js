// Node tests for supabase/functions/_shared/ai-provider.ts (type-stripped import).
// Run: node tests/ai-provider.test.js   (exit code 0 = all pass)
'use strict';
const assert = require('node:assert');

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log('ok -', name);
}

const SUGGESTIONS = [
  { id: 'milk', label: 'Milk', score: 40, daysCover: 5, qty: 20 },
  { id: 'beans', label: 'Beans', score: 90, daysCover: 1, qty: 10 },
  { id: 'cups', label: 'Cups', score: 10, daysCover: 12, qty: 500 },
];
const env = (map) => (name) => map[name];
const geminiOk = (payload) => async () => ({
  ok: true,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
});
const chatOk = (payload) => async () => ({
  ok: true,
  json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
});

(async () => {
  const AI = await import('../supabase/functions/_shared/ai-provider.ts');

  await check('deterministic ranking sorts by score then days of cover', () => {
    const r = AI.deterministicRank(SUGGESTIONS, 'en');
    assert.deepStrictEqual(r.map((x) => x.id), ['beans', 'milk', 'cups']);
    assert.deepStrictEqual(r.map((x) => x.rank), [1, 2, 3]);
  });

  await check('metrics sanitizer keeps aggregated numbers only', () => {
    const m = AI.sanitizeMetrics({ orders7d: 120, cafeName: 'x', nested: { a: 1 }, bad: NaN });
    assert.deepStrictEqual(m, { orders7d: 120 });
  });

  await check('validation rejects invented ids', () => {
    const r = AI.validateRanking(
      { recommendations: [{ id: 'invented', reason: 'x' }] }, SUGGESTIONS, 'en');
    assert.strictEqual(r, null);
  });

  await check('validation appends missing suggestions deterministically', () => {
    const r = AI.validateRanking(
      { recommendations: [{ id: 'cups', reason: 'promo' }] }, SUGGESTIONS, 'en');
    assert.deepStrictEqual(r.map((x) => x.id), ['cups', 'beans', 'milk']);
  });

  await check('gemini primary is used when it succeeds', async () => {
    const r = await AI.rankRecommendations(
      { metrics: { orders7d: 120 }, suggestions: SUGGESTIONS, lang: 'en' },
      { env: env({ GEMINI_API_KEY: 'test', GROQ_API_KEY: 'test' }),
        fetchFn: geminiOk({ recommendations: [{ id: 'beans', reason: 'low cover' }] }) });
    assert.strictEqual(r.provider, 'gemini');
    assert.strictEqual(r.recommendations[0].id, 'beans');
    assert.strictEqual(r.recommendations.length, 3);
  });

  await check('groq fallback runs when gemini errors', async () => {
    let call = 0;
    const fetchFn = async (...args) => {
      call++;
      if (call === 1) return { ok: false, status: 429, json: async () => ({}) };
      return chatOk({ recommendations: [{ id: 'milk', reason: 'rising use' }] })(...args);
    };
    const r = await AI.rankRecommendations(
      { suggestions: SUGGESTIONS, lang: 'en' },
      { env: env({ GEMINI_API_KEY: 'test', GROQ_API_KEY: 'test' }), fetchFn });
    assert.strictEqual(r.provider, 'groq');
    assert.strictEqual(r.recommendations[0].id, 'milk');
  });

  await check('deterministic fallback when all providers fail', async () => {
    const r = await AI.rankRecommendations(
      { suggestions: SUGGESTIONS, lang: 'en' },
      { env: env({}), fetchFn: async () => { throw new Error('down'); } });
    assert.strictEqual(r.provider, 'deterministic');
    assert.deepStrictEqual(r.recommendations.map((x) => x.id), ['beans', 'milk', 'cups']);
  });

  await check('mistral fallback runs when gemini and groq error', async () => {
    const urls = [];
    let call = 0;
    const fetchFn = async (url, init) => {
      urls.push(url);
      call++;
      if (call < 3) return { ok: false, status: 429, json: async () => ({}) };
      const body = JSON.parse(init.body);
      assert.strictEqual(url, 'https://api.mistral.ai/v1/chat/completions');
      assert.strictEqual(body.model, 'mistral-small-latest');
      assert.deepStrictEqual(body.response_format, { type: 'json_object' });
      assert.strictEqual(init.headers.Authorization, 'Bearer test');
      return chatOk({ recommendations: [{ id: 'cups', reason: 'promo window' }] })();
    };
    const r = await AI.rankRecommendations(
      { suggestions: SUGGESTIONS, lang: 'en' },
      { env: env({ GEMINI_API_KEY: 'test', GROQ_API_KEY: 'test', MISTRAL_API_KEY: 'test' }), fetchFn });
    assert.strictEqual(r.provider, 'mistral');
    assert.strictEqual(r.recommendations[0].id, 'cups');
    assert.strictEqual(urls.length, 3);
  });

  await check('deterministic fallback when full chain errors', async () => {
    let call = 0;
    const r = await AI.rankRecommendations(
      { suggestions: SUGGESTIONS, lang: 'en' },
      { env: env({ GEMINI_API_KEY: 'test', GROQ_API_KEY: 'test', MISTRAL_API_KEY: 'test' }),
        fetchFn: async () => { call++; return { ok: false, status: 500, json: async () => ({}) }; } });
    assert.strictEqual(call, 3);
    assert.strictEqual(r.provider, 'deterministic');
    assert.deepStrictEqual(r.recommendations.map((x) => x.id), ['beans', 'milk', 'cups']);
  });

  console.log(passed + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
