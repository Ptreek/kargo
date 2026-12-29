/* offers.js — deterministic forecast/offer layer (approved design 2026-12-29).
   Numbers first, language model last: this module computes candidates,
   scores, guardrails and reason codes from the cafe's own forecast rows.
   An LLM may only rank/explain the shortlist (see offer-rank Edge Function);
   it never sets quantity/price. Aggregated payload only: no cafe identity,
   no exact prices/revenue, supplier pseudonyms. Owner approves before order.
   UMD so node tests can require it. No model/provider names for users. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KargoOffers = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX_CANDIDATES = 20;
  var WEIGHTS = { coverage: 0.35, risk: 0.30, confidence: 0.15, packFit: 0.10, supplierStock: 0.10 };

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d || 0); }
  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function coverBucket(days) {
    if (days == null || !isFinite(days)) return 'unknown';
    return days <= 2 ? '0-2' : days <= 5 ? '3-5' : '6+';
  }
  function riskBand(risk) {
    if (risk == null) return 'unknown';
    if (typeof risk === 'string') {
      var s = risk.toLowerCase();
      return /high|عال/.test(s) ? 'high' : /med|متوس/.test(s) ? 'medium' : 'low';
    }
    var pct = Number(risk) <= 1 ? Number(risk) * 100 : Number(risk);
    return pct >= 60 ? 'high' : pct >= 30 ? 'medium' : 'low';
  }

  /* rows: forecast rows {r:{product_id,supplier,on_hand,supplier_stock,unit},
     suggested, perDay, f:{stockoutRisk,confidence,daysCoverForecast}, demo}
     catalog: [{id, price, stock, supplier}] — price used locally only for
     guardrail (>0), never sent out. opts:{coverDays, leadDays} */
  function buildCandidates(rows, catalog, opts) {
    opts = opts || {};
    var coverCapDays = num(opts.coverDays, 7) + num(opts.leadDays, 2);
    var byId = {};
    (catalog || []).forEach(function (p) { byId[p.id] = p; });
    var supplierCodes = {}, nextSupplier = 1;
    var out = [];
    (rows || []).forEach(function (x) {
      var r = x.r || {}, p = byId[r.product_id];
      // Guardrails: only materials the cafe uses, real supplier stock,
      // a positive deterministic suggestion, orderable in catalog.
      if (!p || !(num(p.stock) > 0) || !(num(p.price) > 0)) return;
      var suggested = Math.floor(num(x.suggested));
      if (!(suggested > 0)) return;
      // Cover cap: never propose more than cover+lead days of expected use.
      var perDay = num(x.perDay);
      var cap = perDay > 0 ? Math.ceil(perDay * coverCapDays) : suggested;
      var qty = Math.max(0, Math.min(suggested, Math.floor(num(p.stock)), cap));
      if (!(qty > 0)) return;
      var daysCover = x.f && x.f.daysCoverForecast != null ? num(x.f.daysCoverForecast)
        : (perDay > 0 ? num(r.on_hand) / perDay : null);
      var risk = riskBand(x.f && x.f.stockoutRisk);
      var conf = (x.f && x.f.confidence) || 'low';
      var coverageGap = daysCover == null ? 0.3 : clamp01(1 - daysCover / Math.max(1, coverCapDays));
      var riskScore = risk === 'high' ? 1 : risk === 'medium' ? 0.55 : risk === 'low' ? 0.15 : 0.3;
      var confScore = conf === 'high' ? 1 : conf === 'medium' ? 0.65 : 0.35;
      var packFit = qty >= suggested ? 1 : clamp01(qty / suggested);
      var stockScore = clamp01(num(p.stock) / Math.max(1, qty * 2));
      var score = WEIGHTS.coverage * coverageGap + WEIGHTS.risk * riskScore +
        WEIGHTS.confidence * confScore + WEIGHTS.packFit * packFit +
        WEIGHTS.supplierStock * stockScore;
      var reasons = [];
      if (daysCover != null && daysCover <= 2) reasons.push('COVER_2D');
      else if (daysCover != null && daysCover <= 5) reasons.push('COVER_5D');
      if (risk === 'high') reasons.push('STOCKOUT_RISK_HIGH');
      else if (risk === 'medium') reasons.push('STOCKOUT_RISK_MED');
      if (qty < suggested) reasons.push('SUPPLIER_STOCK_LIMIT');
      if (conf === 'low') reasons.push('LOW_CONFIDENCE');
      if (!reasons.length) reasons.push('STEADY_USAGE');
      var sup = r.supplier || p.supplier || '';
      if (!supplierCodes[sup]) supplierCodes[sup] = 'S' + (nextSupplier++);
      out.push({
        product_id: r.product_id, qty: qty, suggested: suggested,
        daysCover: daysCover, coverBucket: coverBucket(daysCover),
        risk: risk, confidence: conf, score: Math.round(score * 1000) / 1000,
        reasons: reasons, supplierCode: supplierCodes[sup],
        unit: r.unit || p.unit || '', demo: !!x.demo
      });
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out.slice(0, MAX_CANDIDATES);
  }

  /* Aggregated, pseudonymised payload for ranking. No names, prices,
     revenue, exact stock or history — buckets/bands/reason codes only. */
  function aggregatedPayload(candidates) {
    return (candidates || []).slice(0, MAX_CANDIDATES).map(function (c, i) {
      return {
        id: 'C' + (i + 1), cover_bucket: c.coverBucket, risk: c.risk,
        confidence: c.confidence, score: c.score, reasons: c.reasons.slice(),
        supplier: c.supplierCode
      };
    });
  }

  var REASON_TEXT = {
    COVER_2D: { ar: 'المخزون يكفي يومين أو أقل', en: 'stock covers two days or less' },
    COVER_5D: { ar: 'المخزون قرب يخلص خلال أيام', en: 'stock runs low within days' },
    STOCKOUT_RISK_HIGH: { ar: 'مخاطرة النفاد عالية', en: 'stockout risk is high' },
    STOCKOUT_RISK_MED: { ar: 'مخاطرة النفاد متوسطة', en: 'stockout risk is medium' },
    SUPPLIER_STOCK_LIMIT: { ar: 'الكمية على قد المتاح عند المورد', en: 'quantity limited to supplier stock' },
    LOW_CONFIDENCE: { ar: 'لسه بنجمع بيانات، راجع الكمية', en: 'still collecting data, review the quantity' },
    STEADY_USAGE: { ar: 'استهلاك ثابت ومتوقع', en: 'steady, expected usage' }
  };
  function templateExplanation(candidate, lang) {
    var parts = (candidate.reasons || []).map(function (code) {
      var t = REASON_TEXT[code]; return t ? t[lang === 'en' ? 'en' : 'ar'] : '';
    }).filter(Boolean);
    return parts.join(lang === 'en' ? '; ' : '؛ ');
  }

  /* Validator for any LLM ranking: IDs must be a permutation subset of the
     shortlist, explanations present and capped, and no invented numbers
     (any number in text must appear in the aggregated input). */
  function validateRanking(payload, output) {
    if (!output || !Array.isArray(output.ranked)) return null;
    var allowed = {}, allowedNumbers = {};
    (payload || []).forEach(function (c) {
      allowed[c.id] = true;
      [c.score].forEach(function (n) { if (n != null) allowedNumbers[String(n)] = true; });
      (c.reasons || []).forEach(function (r) {
        (String(r).match(/\d+/g) || []).forEach(function (n) { allowedNumbers[n] = true; });
      });
      (String(c.cover_bucket).match(/\d+/g) || []).forEach(function (n) { allowedNumbers[n] = true; });
    });
    var seen = {}, ranked = [];
    for (var i = 0; i < output.ranked.length; i++) {
      var item = output.ranked[i] || {};
      if (!allowed[item.id] || seen[item.id]) return null;
      seen[item.id] = true;
      var ar = String(item.explanation_ar || '').trim().slice(0, 240);
      var en = String(item.explanation_en || '').trim().slice(0, 240);
      if (!ar || !en) return null;
      var nums = (ar + ' ' + en).match(/\d+(?:\.\d+)?/g) || [];
      for (var j = 0; j < nums.length; j++) if (!allowedNumbers[nums[j]]) return null;
      ranked.push({ id: item.id, explanation_ar: ar, explanation_en: en });
    }
    if (!ranked.length) return null;
    // Append any shortlist items the model omitted, in deterministic order.
    (payload || []).forEach(function (c) {
      if (!seen[c.id]) ranked.push({ id: c.id, explanation_ar: '', explanation_en: '' });
    });
    return ranked;
  }

  function deterministicRanking(candidates) {
    return (candidates || []).map(function (c, i) {
      return {
        id: 'C' + (i + 1),
        explanation_ar: templateExplanation(c, 'ar'),
        explanation_en: templateExplanation(c, 'en')
      };
    });
  }

  return {
    MAX_CANDIDATES: MAX_CANDIDATES, WEIGHTS: WEIGHTS,
    buildCandidates: buildCandidates, aggregatedPayload: aggregatedPayload,
    templateExplanation: templateExplanation, validateRanking: validateRanking,
    deterministicRanking: deterministicRanking, coverBucket: coverBucket, riskBand: riskBand
  };
});
