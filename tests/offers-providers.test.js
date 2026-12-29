// Provider contract tests: Gemini, Groq and Mistral must behave identically —
// same prompt/input, same output contract, same validator, same timeout and
// generation settings, fixed fallback order, deterministic last tier.
// Run: node tests/offers-providers.test.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const O = require('../offers.js');
const src = fs.readFileSync('supabase/functions/offer-rank/index.ts', 'utf8');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

check('fallback order Gemini -> Groq -> Mistral -> deterministic', () => {
  assert.ok(src.includes('[askGemini, askGroq, askMistral]'));
  assert.ok(src.includes('mode: "standard"'));
});
for (const [name, fn, key] of [
  ['Gemini', 'askGemini', 'GEMINI_API_KEY'],
  ['Groq', 'askGroq', 'GROQ_API_KEY'],
  ['Mistral', 'askMistral', 'MISTRAL_API_KEY'],
]) {
  check(name + ' path: same prompt, timeout, validator, absent-key skip', () => {
    const body = src.slice(src.indexOf('async function ' + fn));
    const chunk = body.slice(0, body.indexOf('\n}\n') + 3);
    assert.ok(chunk.includes('prompt(payload)'), fn + ' uses shared prompt');
    assert.ok(chunk.includes('withTimeout'), fn + ' uses shared timeout');
    assert.ok(chunk.includes('parseJson'), fn + ' uses shared parser');
    assert.ok(chunk.includes('Deno.env.get("' + key + '")'), fn + ' key from env only');
    assert.ok(/if \(!key\) return null/.test(chunk), fn + ' skips when unconfigured');
    assert.ok(/900/.test(chunk) && /0\.2/.test(chunk), fn + ' same tokens/temperature');
  });
}
check('single shared validator gates every provider', () => {
  assert.strictEqual((src.match(/validate\(payload, await ask\(payload\)\)/g) || []).length, 1);
  assert.ok(src.includes('for (const ask of [askGemini, askGroq, askMistral])'));
});
check('identical output contract accepted from any provider shape', () => {
  const payload = [{id: 'C1', cover_bucket: '0-2', risk: 'high', confidence: 'high',
    score: 0.9, reasons: ['COVER_2D'], supplier: 'S1'}];
  for (const label of ['gemini', 'groq', 'mistral']) {
    const out = {ranked: [{id: 'C1', explanation_ar: 'المخزون يكفي يومين أو أقل',
      explanation_en: 'stock covers two days or less'}]};
    const ranked = O.validateRanking(payload, out);
    assert.ok(ranked && ranked[0].id === 'C1', label);
  }
});
check('no provider/model names returned to users', () => {
  assert.ok(!/mode:\s*"(gemini|groq|mistral)"/i.test(src));
  assert.ok(src.includes('mode: "smart"') && src.includes('mode: "standard"'));
});
console.log(passed + ' provider contract tests passed');
