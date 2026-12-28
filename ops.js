/* kargo operations core: forecasting helpers, merchant analytics, waste,
   wallet/settlement math, invoice text. Pure functions, no network.
   Browser: window.KargoOps. Node: module.exports (tests). */
(function (root) {
  'use strict';
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const round2 = v => Math.round(num(v) * 100) / 100;
  const rows = x => Array.isArray(x) ? x : [];

  /* sales: [{material|name|sku, quantity|qty|usage, date?}] or {name:[daily...]} */
  function dailyUsage(sales) {
    const by = {};
    if (sales && !Array.isArray(sales) && typeof sales === 'object') {
      Object.entries(sales).forEach(([k, v]) => {
        const arr = rows(v).map(num).filter(n => n >= 0);
        by[k] = { total: arr.reduce((a, b) => a + b, 0), days: arr.length };
      });
      return by;
    }
    const dates = {};
    rows(sales).forEach(r => {
      const k = r.material || r.name || r.sku || r.item_name; if (!k) return;
      by[k] = by[k] || { total: 0, days: 0 };
      by[k].total += Math.max(0, num(r.quantity ?? r.qty ?? r.usage ?? r.quantity_sold));
      const d = r.date || r.day;
      if (d) { dates[k] = dates[k] || new Set(); dates[k].add(String(d).slice(0, 10)); }
      else by[k].days += 1;
    });
    Object.keys(by).forEach(k => { if (dates[k]) by[k].days = dates[k].size; });
    return by;
  }

  function predict_stockout_days(sales_df, current_stock) {
    const usage = dailyUsage(sales_df), out = {};
    const stock = (current_stock && typeof current_stock === 'object' && !Array.isArray(current_stock))
      ? current_stock : null;
    Object.entries(usage).forEach(([k, v]) => {
      const avg = v.days > 0 ? v.total / v.days : 0;
      const onHand = stock ? num(stock[k]) : num(current_stock);
      out[k] = { avg_daily_usage: round2(avg), current_stock: onHand,
        days_left: avg > 0 ? round2(onHand / avg) : null,
        stockout_risk: avg <= 0 ? 'unknown' : (onHand / avg <= 2 ? 'high' : onHand / avg <= 5 ? 'medium' : 'low') };
    });
    return out;
  }

  function calculate_reorder_point(avg_daily_usage, lead_time_days, safety_stock) {
    const avg = Math.max(0, num(avg_daily_usage)), lead = Math.max(0, num(lead_time_days));
    const safety = Math.max(0, num(safety_stock));
    /* safety_stock > 1 treated as absolute units, <=1 as fraction of lead demand */
    const safetyUnits = safety <= 1 ? avg * lead * safety : safety;
    return { reorder_point: round2(avg * lead + safetyUnits),
      lead_demand: round2(avg * lead), safety_stock_units: round2(safetyUnits) };
  }

  function generate_purchase_order(cafe_id, sales_df, current_stock, opts) {
    const o = opts || {}, cover = num(o.cover_days ?? 7), lead = num(o.lead_time_days ?? 2);
    const safety = num(o.safety_pct ?? 20) / 100, prices = o.prices || {};
    const pred = predict_stockout_days(sales_df, current_stock);
    const lines = Object.entries(pred).map(([name, p]) => {
      const target = p.avg_daily_usage * (cover + lead) * (1 + safety);
      const qty = Math.max(0, Math.ceil(target - p.current_stock));
      return { material: name, suggested_qty: qty, avg_daily_usage: p.avg_daily_usage,
        current_stock: p.current_stock, days_left: p.days_left,
        unit_price: num(prices[name]), line_total: round2(qty * num(prices[name])),
        reorder_point: calculate_reorder_point(p.avg_daily_usage, lead, safety).reorder_point,
        needs_reorder: p.current_stock <= calculate_reorder_point(p.avg_daily_usage, lead, safety).reorder_point };
    }).filter(l => l.suggested_qty > 0);
    return { cafe_id: cafe_id || null, status: 'draft', generated_at: new Date().toISOString(),
      cover_days: cover, lead_time_days: lead, lines,
      total: round2(lines.reduce((a, l) => a + l.line_total, 0)) };
  }

  function skuKey(r) { return r.sku || r.product_id || r.name || r.material; }
  function orderDate(r) { const d = new Date(r.date || r.created_at || r.ordered_at); return isNaN(d) ? null : d; }

  function compute_sku_velocity(orders_df, catalog) {
    const cat = {}; rows(catalog).forEach(p => { cat[skuKey(p)] = p; });
    const by = {};
    rows(orders_df).forEach(r => {
      const items = rows(r.items).length ? r.items : [r];
      items.forEach(it => {
        const k = skuKey(it); if (!k) return;
        by[k] = by[k] || { sku: k, name: it.name || (cat[k] && cat[k].name) || k, qty: 0, revenue: 0, orders: 0, last_sold_at: null };
        const q = Math.max(0, num(it.quantity ?? it.qty)), price = num(it.price ?? it.unit_price ?? (cat[k] && cat[k].price));
        by[k].qty += q; by[k].revenue += q * price; by[k].orders += 1;
        const d = orderDate(r);
        if (d && (!by[k].last_sold_at || d > new Date(by[k].last_sold_at))) by[k].last_sold_at = d.toISOString();
      });
    });
    rows(catalog).forEach(p => { const k = skuKey(p);
      if (!by[k]) by[k] = { sku: k, name: p.name || k, qty: 0, revenue: 0, orders: 0, last_sold_at: null }; });
    return Object.values(by).map(v => {
      const p = cat[v.sku] || {}, cost = num(p.cost), price = num(p.price);
      return { ...v, revenue: round2(v.revenue), stock: num(p.stock), cost, price,
        unit_margin: round2(price - cost),
        margin_pct: price > 0 ? round2((price - cost) / price * 100) : null,
        velocity: v.qty };
    }).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
  }

  function detect_slow_moving_skus(orders_df, days_threshold, catalog, now) {
    const threshold = num(days_threshold ?? 30) || 30, ref = now ? new Date(now) : new Date();
    return compute_sku_velocity(orders_df, catalog).map(v => {
      const idle = v.last_sold_at ? Math.floor((ref - new Date(v.last_sold_at)) / 86400000) : null;
      return { ...v, days_idle: idle, slow: v.stock > 0 && (idle === null || idle >= threshold) };
    }).filter(v => v.slow).sort((a, b) => (b.days_idle ?? 9999) - (a.days_idle ?? 9999));
  }

  function suggest_clearance_discount(sku_stock, days_idle, cost, price) {
    const stock = Math.max(0, num(sku_stock)), idle = Math.max(0, num(days_idle));
    const c = num(cost), p = num(price);
    if (p <= 0 || stock <= 0) return { discount_pct: 0, clearance_price: round2(p), reason: 'no_stock_or_price' };
    let want = idle >= 90 ? 40 : idle >= 60 ? 30 : idle >= 30 ? 15 : idle >= 14 ? 10 : 0;
    const maxByCost = c > 0 ? Math.max(0, (p - c) / p * 100) : want;
    const pct = Math.min(want, Math.floor(maxByCost));
    return { discount_pct: pct, clearance_price: round2(p * (1 - pct / 100)),
      floor_price: round2(c), capped_by_cost: pct < want,
      reason: pct === 0 ? 'not_idle_enough_or_at_cost' : 'idle_stock_clearance' };
  }

  /* waste_logs: [{material, quantity, type:'recipe'|'accidental'|'normal', unit_cost?, reason?, waste_pct?, base_quantity?}]
     recipe: [{material, expected_quantity|expected, unit_cost?}] */
  function analyze_waste_cost(waste_logs_df, recipe_df) {
    const expected = {}, costs = {};
    rows(recipe_df).forEach(r => { const k = r.material || r.name; if (!k) return;
      expected[k] = (expected[k] || 0) + num(r.expected_quantity ?? r.expected);
      if (r.unit_cost != null) costs[k] = num(r.unit_cost); });
    const by = {}; let recipeCost = 0, accidentalCost = 0, normalCost = 0;
    rows(waste_logs_df).forEach(r => {
      const k = r.material || r.name; if (!k) return;
      const q = Math.max(0, num(r.quantity ?? r.qty));
      const unit = num(r.unit_cost ?? costs[k]);
      by[k] = by[k] || { material: k, recipe_qty: 0, accidental_qty: 0, normal_qty: 0, unit_cost: unit };
      if (r.type === 'accidental') { by[k].accidental_qty += q; accidentalCost += q * unit; }
      else if (r.type === 'normal') { by[k].normal_qty += q; normalCost += q * unit; }
      else { by[k].recipe_qty += q; recipeCost += q * unit; }
    });
    const lines = Object.values(by).map(v => ({ ...v,
      expected_qty: round2(expected[v.material] || 0),
      variance_qty: round2(v.recipe_qty - (expected[v.material] || 0)),
      waste_cost: round2((v.recipe_qty + v.accidental_qty + v.normal_qty) * v.unit_cost) }));
    return { lines, recipe_waste_cost: round2(recipeCost),
      accidental_waste_cost: round2(accidentalCost),
      normal_waste_cost: round2(normalCost),
      total_waste_cost: round2(recipeCost + accidentalCost + normalCost) };
  }

  /* Normal in-use waste: quantity wasted = quantity used x waste_pct%. */
  function waste_qty_from_pct(base_quantity, waste_pct) {
    const base = Math.max(0, num(base_quantity));
    const pct = Math.min(100, Math.max(0, num(waste_pct)));
    return Math.round(base * pct / 100 * 1000) / 1000;
  }

  function calculate_commission_and_settlement(po_total, rate) {
    const total = Math.max(0, num(po_total));
    let r = num(rate ?? 0); if (r > 1) r = r / 100;
    r = Math.min(1, Math.max(0, r));
    const commission = round2(total * r);
    return { po_total: round2(total), commission_rate: r, kargo_commission: commission,
      supplier_settlement: round2(total - commission) };
  }

  /* ledger: [{reference, amount, method, invoice_id?}] invoices: [{id,total,reference?}] */
  function reconcile_wallet_transactions(ledger_df, invoices) {
    const open = rows(invoices).map(i => ({ id: i.id, total: round2(i.total ?? i.amount),
      reference: i.reference || null, paid: 0 }));
    const matched = [], unmatched = [];
    rows(ledger_df).forEach(tx => {
      const amt = round2(tx.amount);
      let inv = open.find(i => i.reference && tx.reference && i.reference === tx.reference && i.paid < i.total)
        || open.find(i => tx.invoice_id && i.id === tx.invoice_id && i.paid < i.total)
        || open.find(i => i.paid < i.total && round2(i.total - i.paid) === amt);
      if (inv) { inv.paid = round2(inv.paid + amt); matched.push({ ...tx, invoice_id: inv.id }); }
      else unmatched.push(tx);
    });
    const balances = open.map(i => ({ ...i, remaining: round2(i.total - i.paid),
      status: i.paid >= i.total ? 'settled' : i.paid > 0 ? 'partial' : 'open' }));
    return { matched, unmatched, invoices: balances,
      total_open_debt: round2(balances.reduce((a, i) => a + i.remaining, 0)) };
  }

  function whatsappReorderLink(phone, po, lang) {
    const digits = String(phone || '').replace(/\D/g, '');
    const lines = rows(po && po.lines).map(l =>
      `- ${l.material}: ${l.suggested_qty ?? l.quantity ?? l.qty}`);
    const text = (lang === 'en' ? 'Hello, reorder request from kargo:\n' : 'أهلًا، طلب إعادة توريد من kargo:\n')
      + lines.join('\n') + (po && po.total ? `\nTotal: ${po.total} EGP` : '');
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text);
  }

  const DEFAULT_COMMISSION_PCT = 5;
  /* Commission source order: admin setting > plan feature > local > default.
     Values are percent (5 = 5%); invalid/out-of-range fall through. */
  function resolveCommissionRate(sources) {
    const o = sources || {};
    for (const [name, v] of [['admin', o.admin], ['plan', o.plan], ['local', o.local]]) {
      const n = Number(v);
      if (v != null && v !== '' && Number.isFinite(n) && n >= 0 && n <= 100)
        return { commission_pct: n, source: name };
    }
    return { commission_pct: DEFAULT_COMMISSION_PCT, source: 'default' };
  }
  function commissionFromPlanFeatures(features) {
    for (const f of rows(features)) {
      const m = String(f).match(/commission_pct\s*[:=]\s*([0-9.]+)/i);
      if (m) return Number(m[1]);
    }
    return null;
  }
  /* WhatsApp alert abstraction. Without a Business API account configured
     server-side this NEVER sends: it returns a wa.me link the user taps.
     business_api_ready only reports intent; sending needs credentials that
     must never live in the browser. */
  function whatsappAlert(phone, po, lang, opts) {
    const o = opts || {};
    return { channel: 'wa.me', sent: false, requires_user_tap: true,
      business_api_ready: !!o.business_api_configured,
      url: whatsappReorderLink(phone, po, lang) };
  }
  function validateCoordinates(lat, lng) {
    const la = Number(lat), ln = Number(lng);
    const ok = Number.isFinite(la) && Number.isFinite(ln)
      && la >= -90 && la <= 90 && ln >= -180 && ln <= 180 && !(la === 0 && ln === 0);
    return { ok, lat: ok ? la : null, lng: ok ? ln : null };
  }
  function shiftCountPayload(cafe_id, material, opening, received, expected_usage, closing, unit_cost) {
    const v = shift_variance(opening, received, expected_usage, closing, unit_cost);
    return { cafe_id, material, opening: num(opening), received: num(received),
      expected_usage: num(expected_usage), closing: num(closing),
      expected_closing: v.expected_closing, variance: v.variance_qty,
      unit_cost: num(unit_cost), variance_cost: v.variance_cost, status: v.status };
  }
  function makeOtp() {
    const a = new Uint32Array(1);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(a);
    else a[0] = Math.floor(Math.random() * 1e9);
    return String(100000 + (a[0] % 900000));
  }
  async function hashOtp(otp, salt) {
    const s = String(salt || '') + ':' + String(otp);
    if (root.crypto && root.crypto.subtle && root.TextEncoder) {
      const buf = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return 'fallback-' + h.toString(16);
  }

  function invoiceText(po) {
    const lines = rows(po && po.lines).map(l =>
      `${l.material || l.name}\t${l.suggested_qty ?? l.quantity ?? l.qty}\t${l.unit_price ?? l.price ?? ''}\t${l.line_total ?? ''}`);
    return ['kargo invoice / فاتورة كارجو', 'PO: ' + (po.id || 'draft'),
      'Cafe: ' + (po.cafe_id || ''), 'Date: ' + new Date().toISOString().slice(0, 10),
      'Item\tQty\tUnit\tTotal', ...lines, 'Total: ' + (po.total || 0) + ' EGP'].join('\n');
  }

  /* Shift inventory: expected closing = opening + received - expected usage.
     Positive variance_qty = unexplained loss (waste/shrinkage) to investigate. */
  function shift_variance(opening, received, expected_usage, closing_count, unit_cost) {
    const expected = round2(num(opening) + num(received) - num(expected_usage));
    const variance = round2(expected - num(closing_count));
    return { expected_closing: expected, closing_count: round2(num(closing_count)),
      variance_qty: variance, variance_cost: round2(variance * num(unit_cost)),
      status: variance > 0 ? 'loss' : variance < 0 ? 'surplus' : 'balanced' };
  }

  function reorder_alert(avg_daily_usage, lead_time_days, safety_stock, on_hand) {
    const rp = calculate_reorder_point(avg_daily_usage, lead_time_days, safety_stock);
    const stock = num(on_hand);
    return { ...rp, on_hand: stock, should_reorder: stock <= rp.reorder_point,
      days_left: num(avg_daily_usage) > 0 ? round2(stock / num(avg_daily_usage)) : null };
  }

  /* Minimal dependency-free invoice PDF (ASCII lines; Arabic names stay in
     the WhatsApp/text version). Returns Uint8Array starting with %PDF. */
  function generate_invoice_pdf(po) {
    const escPdf = s => String(s ?? '').replace(/[^\x20-\x7E]/g, '?')
      .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    const lines = invoiceText(po || {}).split('\n').map(escPdf);
    const content = 'BT /F1 12 Tf 50 800 Td 16 TL '
      + lines.map(l => `(${l}) Tj T*`).join(' ') + ' ET';
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let pdf = '%PDF-1.4\n'; const offsets = [];
    objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
      + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
      + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new TextEncoder().encode(pdf);
  }

  const api = { predict_stockout_days, calculate_reorder_point, generate_purchase_order,
    shift_variance, reorder_alert, generate_invoice_pdf,
    detect_slow_moving_skus, compute_sku_velocity, suggest_clearance_discount,
    analyze_waste_cost, waste_qty_from_pct, calculate_commission_and_settlement, reconcile_wallet_transactions,
    whatsappReorderLink, whatsappAlert, resolveCommissionRate,
    commissionFromPlanFeatures, validateCoordinates, shiftCountPayload,
    DEFAULT_COMMISSION_PCT, makeOtp, hashOtp, invoiceText, dailyUsage };
  root.KargoOps = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
