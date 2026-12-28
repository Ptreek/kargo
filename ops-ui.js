/* kargo operations UI: waste log, incoming QA + OTP handshake, Kargo Wallet
   ledger (InstaPay/wallet references only — no gateway, no money moves here),
   WhatsApp reorder links, PO draft, merchant velocity/clearance and map.
   Central-first: waste/wallet/handshake records go to Supabase tables
   (vision schema applied 2026-12-20) with per-account localStorage fallback. */
(function () {
  'use strict';
  if (!window.KargoOps) return;
  const Ops = window.KargoOps;
  const ar = () => { try { return (localStorage.getItem('kargo_lang') || 'ar') === 'ar'; } catch (e) { return true; } };
  const T = {
    ar: { ops: 'مركز العمليات', local: 'سجلات مركزية في قاعدة البيانات مع نسخة محلية احتياطية — مش بتتحرك فلوس من هنا.',
      waste: 'سجل الهدر', mat: 'الخامة', qty: 'الكمية المهدرة', cost: 'تكلفة الوحدة (ج.م)', type: 'النوع', recipe: 'هدر وصفة', accidental: 'هدر عرضي (وقع/اتكسر)', normal: 'هدر عادي أثناء الاستعمال ٪', reason: 'سبب الهدر', r_dropped: 'وقع', r_broken: 'اتكسر', r_spilled: 'انسكب', r_expired: 'انتهت صلاحيته', r_damaged: 'تلف', r_other: 'أخرى', note: 'ملحوظة (اختياري)', occurred: 'وقت الحدوث', used_qty: 'الكمية المستخدمة', waste_pct: 'نسبة الهدر ٪', add: 'ضيف', total_waste: 'إجمالي تكلفة الهدر',
      qa: 'فحص الاستلام وتأكيد التسليم OTP', qa_qty: 'الكمية مطابقة', qa_quality: 'الجودة سليمة', qa_temp: 'الحرارة/التغليف سليم', gen_otp: 'ولّد كود تسليم', otp_hint: 'ادّي الكود للمندوب وقت التسليم بس. بيتحفظ مشفر (hash) محليًا.', verify: 'تأكيد الكود', otp_ok: 'تم تأكيد التسليم ✅', otp_bad: 'الكود مش مطابق',
      wallet: 'محفظة kargo والتسويات', balance: 'الرصيد المحلي', amount: 'المبلغ (ج.م)', method: 'الطريقة', ref: 'مرجع InstaPay/المحفظة', invoice: 'فاتورة/طلب', add_tx: 'سجل حركة', add_inv: 'ضيف فاتورة مفتوحة', open_debt: 'مديونيات مفتوحة', commission: 'عمولة kargo ٪', settle: 'المستحق للمورد بعد العمولة',
      reorder: 'إعادة طلب واتساب ومسودة PO', phone: 'رقم واتساب المورد', po_lines: 'سطور الطلب: خامة,كمية,سعر في كل سطر', wa: 'افتح واتساب بالطلب', invoice_dl: 'تنزيل فاتورة نصية',
      analytics: 'حركة الأصناف والركود والتصفية', sku: 'SKU', name: 'الاسم', stock: 'المخزون', price: 'سعر البيع', sold: 'اتباع (فترة)', idle: 'أيام من غير بيع', add_sku: 'ضيف/حدّث صنف', velocity: 'الأسرع مبيعًا', slow: 'راكد — خصم تصفية مقترح', margin: 'هامش الوحدة',
      map: 'خريطة التوصيل (المعادي — Pilot)', loc_name: 'اسم المكان', lat: 'Lat', lng: 'Lng', add_loc: 'ضيف نقطة', map_fb: 'الخريطة مش متاحة دلوقتي — دي قائمة النقاط.', shift:'جرد الشيفت', opening:'أول الشيفت', received:'استلمت', expected_usage:'استهلاك متوقع (وصفات)', closing:'جرد آخر الشيفت', calc_shift:'احسب فرق الشيفت', pdf_dl:'تنزيل فاتورة PDF', apply_clear:'طبّق الخصم', applied:'اتطبق ✅', daily:'استهلاك يومي', lead:'أيام التوريد', safety:'مخزون أمان', onhand:'الموجود دلوقتي', check_reorder:'افحص نقطة إعادة الطلب', reorder_now:'اطلب دلوقتي', reorder_ok:'المخزون كفاية', my_loc:'موقع منشأتي على الخريطة', use_geo:'استخدم موقعي الحالي', save_loc:'احفظ موقعي', loc_saved:'اتحفظ الموقع ✅', loc_bad:'إحداثيات مش صحيحة', wa_note:'واتساب: لينك wa.me بتضغطه بنفسك — مفيش إرسال أوتوماتيك لحد ما حساب WhatsApp Business API يتوصل.', comm_src:'مصدر العمولة', bad_waste:'اكتب اسم الخامة وكمية أكبر من صفر وتكلفة مش سالبة، وللهدر العادي اكتب الكمية المستخدمة ونسبة بين صفر و١٠٠', bad_amt:'اكتب مبلغ أكبر من صفر', bad_shift:'اكتب اسم الخامة وجرد آخر الشيفت', bad_sku:'اكتب كود الصنف (SKU) الأول', bad_otp:'اكتب كود التسليم الأول' },
    en: { ops: 'Operations center', local: 'Central database records with a local backup — no money moves here.',
      waste: 'Waste log', mat: 'Material', qty: 'Wasted quantity', cost: 'Unit cost (EGP)', type: 'Type', recipe: 'Recipe waste', accidental: 'Accidental waste (dropped/broken)', normal: 'Normal in-use waste %', reason: 'Waste reason', r_dropped: 'Dropped', r_broken: 'Broken', r_spilled: 'Spilled', r_expired: 'Expired', r_damaged: 'Damaged', r_other: 'Other', note: 'Note (optional)', occurred: 'When it happened', used_qty: 'Quantity used', waste_pct: 'Waste %', add: 'Add', total_waste: 'Total waste cost',
      qa: 'Incoming QA & OTP delivery handshake', qa_qty: 'Quantity matches', qa_quality: 'Quality OK', qa_temp: 'Temp/packaging OK', gen_otp: 'Generate delivery code', otp_hint: 'Give the code to the courier only at delivery. Stored locally as a hash.', verify: 'Verify code', otp_ok: 'Delivery confirmed ✅', otp_bad: 'Code does not match',
      wallet: 'Kargo Wallet & settlements', balance: 'Local balance', amount: 'Amount (EGP)', method: 'Method', ref: 'InstaPay/wallet reference', invoice: 'Invoice/order', add_tx: 'Record transaction', add_inv: 'Add open invoice', open_debt: 'Open debt', commission: 'kargo commission %', settle: 'Due to supplier after commission',
      reorder: 'WhatsApp reorder & PO draft', phone: 'Supplier WhatsApp number', po_lines: 'PO lines: material,qty,price per line', wa: 'Open WhatsApp with order', invoice_dl: 'Download text invoice',
      analytics: 'SKU velocity, slow stock & clearance', sku: 'SKU', name: 'Name', stock: 'Stock', price: 'Sale price', sold: 'Sold (period)', idle: 'Days idle', add_sku: 'Add/update SKU', velocity: 'Fastest moving', slow: 'Slow — suggested clearance', margin: 'Unit margin',
      map: 'Delivery map (Maadi pilot)', loc_name: 'Place name', lat: 'Lat', lng: 'Lng', add_loc: 'Add point', map_fb: 'Map unavailable right now — point list.', shift:'Shift inventory count', opening:'Opening', received:'Received', expected_usage:'Expected usage (recipes)', closing:'Closing count', calc_shift:'Calculate shift variance', pdf_dl:'Download invoice PDF', apply_clear:'Apply discount', applied:'Applied ✅', daily:'Daily usage', lead:'Lead days', safety:'Safety stock', onhand:'On hand now', check_reorder:'Check reorder point', reorder_now:'Reorder now', reorder_ok:'Stock is enough', my_loc:'My business location', use_geo:'Use my current location', save_loc:'Save my location', loc_saved:'Location saved ✅', loc_bad:'Invalid coordinates', wa_note:'WhatsApp: a wa.me link you tap yourself — no automatic sending until a WhatsApp Business API account is connected.', comm_src:'Commission source', bad_waste:'Enter a material, a quantity above zero and a non-negative cost; for normal waste enter quantity used and a % between 0 and 100', bad_amt:'Enter an amount above zero', bad_shift:'Enter the material and the closing count', bad_sku:'Enter the SKU first', bad_otp:'Enter the delivery code first' }
  };
  const t = k => (T[ar() ? 'ar' : 'en'][k] || k);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const say = (m, bad) => { if (typeof toast === 'function') toast(m, bad); };
  // Double-submit guard for every mutating ops button: a second tap while
  // the first save is in flight must not duplicate waste/wallet/shift rows
  // (locally or in Supabase). Reuses ui.js kargoBusy when present.
  const guard = (btn, fn) => (typeof window.kargoBusy === 'function'
    ? window.kargoBusy(btn, fn)
    : (async () => { if (!btn || btn.disabled) return;
        btn.disabled = true; btn.setAttribute('aria-busy', 'true');
        try { return await fn(); }
        finally { btn.disabled = false; btn.removeAttribute('aria-busy'); } })());
  const clearFields = ids => ids.forEach(id => {
    const e = document.getElementById(id); if (e) e.value = ''; });
  const uid = () => (typeof window.uid !== 'undefined' && window.uid) || 'device';
  const key = n => 'kargo_ops_' + n + '_' + uid();
  const get = (n, d) => { try { const v = JSON.parse(localStorage.getItem(key(n)) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
  const set = (n, v) => { try { localStorage.setItem(key(n), JSON.stringify(v)); } catch (e) {} };
  const el = html => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
  const field = (id, label, type, extra) =>
    `<label><span>${esc(label)}</span><input id="${id}" type="${type || 'text'}" ${extra || ''}></label>`;
  const val = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
  const num = id => Number(val(id)) || 0;
  const db = () => (typeof sb !== 'undefined' && sb && uid() !== 'device') ? sb : null;
  async function commissionRate() {
    let admin = null, plan = null;
    try { admin = localStorage.getItem('kargo_commission_pct'); } catch (e) {}
    const c = db();
    if (c) { try { const r = await c.from('subscription_plans').select('features').eq('slug', 'pro').maybeSingle();
      if (!r.error && r.data) plan = Ops.commissionFromPlanFeatures(r.data.features); } catch (e) {} }
    return Ops.resolveCommissionRate({ admin, plan });
  }
  async function centralLoad() {
    const c = db(); if (!c) return;
    try {
      const w = await c.from('waste_logs').select('*').eq('cafe_id', uid()).order('created_at');
      if (!w.error && w.data) set('waste', w.data.map(r => ({ material: r.material, quantity: Number(r.quantity), unit_cost: Number(r.unit_cost), type: r.waste_type, reason: r.reason || null, note: r.note || null, waste_pct: r.waste_pct == null ? null : Number(r.waste_pct), base_quantity: r.base_quantity == null ? null : Number(r.base_quantity), at: r.occurred_at || r.created_at })));
      const tx = await c.from('wallet_transactions').select('*').eq('establishment_id', uid()).order('created_at');
      if (!tx.error && tx.data) set('wallet_tx', tx.data.map(r => ({ amount: Number(r.amount), method: r.method, reference: r.reference, invoice_id: r.invoice_ref, at: r.created_at })));
    } catch (e) { /* local fallback stays */ }
  }

  function cafeSection() {
    const s = el(`<section id="opscenter"><h2><i class="fa-solid fa-gears"></i><span>${t('ops')}</span></h2>
    <p class="hint">${t('local')}</p>
    <div class="cols two">
     <div class="panel"><b>${t('waste')}</b><div class="form" style="margin-top:10px">
      ${field('op_w_mat', t('mat'))}${field('op_w_qty', t('qty'), 'number', 'min="0" step="0.001"')}
      ${field('op_w_cost', t('cost'), 'number', 'min="0" step="0.01"')}
      <label><span>${t('type')}</span><select id="op_w_type"><option value="recipe">${t('recipe')}</option><option value="accidental">${t('accidental')}</option><option value="normal">${t('normal')}</option></select></label>
      <label><span>${t('reason')}</span><select id="op_w_reason"><option value="dropped">${t('r_dropped')}</option><option value="broken">${t('r_broken')}</option><option value="spilled">${t('r_spilled')}</option><option value="expired">${t('r_expired')}</option><option value="damaged">${t('r_damaged')}</option><option value="other">${t('r_other')}</option></select></label>
      ${field('op_w_note', t('note'))}
      ${field('op_w_occurred', t('occurred'), 'datetime-local')}
      ${field('op_w_used', t('used_qty'), 'number', 'min="0" step="0.001"')}
      ${field('op_w_pct', t('waste_pct'), 'number', 'min="0" max="100" step="0.1"')}
      <button class="btn btn-primary" id="op_w_add" type="button">${t('add')}</button></div>
      <div id="op_w_out" style="margin-top:10px"></div></div>
     <div class="panel"><b>${t('qa')}</b><div class="form" style="margin-top:10px">
      <label><input type="checkbox" id="op_qa_qty"> ${t('qa_qty')}</label>
      <label><input type="checkbox" id="op_qa_quality"> ${t('qa_quality')}</label>
      <label><input type="checkbox" id="op_qa_temp"> ${t('qa_temp')}</label>
      <button class="btn btn-primary" id="op_otp_gen" type="button">${t('gen_otp')}</button>
      <p class="hint">${t('otp_hint')}</p><div id="op_otp_show" dir="ltr" style="font-weight:800;font-size:20px"></div>
      ${field('op_order_id', 'Order ID', 'text', 'dir="ltr"')}
      ${field('op_otp_in', 'OTP', 'text', 'inputmode="numeric" maxlength="6" dir="ltr"')}
      <button class="btn" id="op_otp_verify" type="button">${t('verify')}</button>
      <div id="op_otp_out" style="margin-top:8px"></div></div></div>
    </div>
    <div class="cols two" style="margin-top:14px">
     <div class="panel"><b>${t('wallet')}</b><div class="form" style="margin-top:10px">
      ${field('op_tx_amt', t('amount'), 'number', 'min="0" step="0.01"')}
      <label><span>${t('method')}</span><select id="op_tx_method"><option>InstaPay</option><option>Mobile wallet</option><option>Cash</option></select></label>
      ${field('op_tx_ref', t('ref'))}${field('op_tx_inv', t('invoice'))}
      ${field('op_comm', t('commission'), 'number', 'min="0" max="100" step="0.1" value="5" readonly')}<p class="hint" id="op_comm_src"></p>
      <span class="rowbtns"><button class="btn btn-primary" id="op_tx_add" type="button">${t('add_tx')}</button>
      <button class="btn" id="op_inv_add" type="button">${t('add_inv')}</button></span></div>
      <div id="op_wallet_out" style="margin-top:10px"></div></div>
     <div class="panel"><b>${t('reorder')}</b><div class="form" style="margin-top:10px">
      ${field('op_phone', t('phone'), 'tel', 'dir="ltr" placeholder="20..."')}
      <label><span>${t('po_lines')}</span><textarea id="op_po" rows="4" dir="ltr" placeholder="Coffee beans,10,450&#10;Milk,20,35"></textarea></label>
      <span class="rowbtns"><button class="btn btn-primary" id="op_wa" type="button">${t('wa')}</button>
      <button class="btn" id="op_inv_dl" type="button">${t('invoice_dl')}</button>
      <button class="btn" id="op_pdf_dl" type="button">${t('pdf_dl')}</button></span>
      ${field('op_daily', t('daily'), 'number', 'min="0" step="0.01"')}${field('op_lead', t('lead'), 'number', 'min="0" value="2"')}
      ${field('op_safety', t('safety'), 'number', 'min="0" step="0.01"')}${field('op_onhand', t('onhand'), 'number', 'min="0" step="0.01"')}
      <button class="btn" id="op_reorder_check" type="button">${t('check_reorder')}</button><p class="hint">${t('wa_note')}</p></div>
      <div id="op_po_out" style="margin-top:10px"></div></div>
    </div>
    <div class="panel" style="margin-top:14px"><b>${t('shift')}</b><div class="form" style="margin-top:10px">
      ${field('op_sh_mat', t('mat'))}${field('op_sh_open', t('opening'), 'number', 'min="0" step="0.001"')}
      ${field('op_sh_recv', t('received'), 'number', 'min="0" step="0.001" value="0"')}
      ${field('op_sh_exp', t('expected_usage'), 'number', 'min="0" step="0.001"')}
      ${field('op_sh_close', t('closing'), 'number', 'min="0" step="0.001"')}
      ${field('op_sh_cost', t('cost'), 'number', 'min="0" step="0.01"')}
      <button class="btn btn-primary" id="op_sh_calc" type="button">${t('calc_shift')}</button></div>
      <div id="op_sh_out" style="margin-top:10px"></div></div>
    <div class="panel" style="margin-top:14px"><b>${t('my_loc')}</b><div class="form" style="margin-top:10px">
      ${field('op_my_lat', t('lat'), 'number', 'step="0.000001" dir="ltr"')}
      ${field('op_my_lng', t('lng'), 'number', 'step="0.000001" dir="ltr"')}
      <span class="rowbtns"><button class="btn" id="op_geo" type="button">${t('use_geo')}</button>
      <button class="btn btn-primary" id="op_loc_save" type="button">${t('save_loc')}</button></span></div>
      <div id="op_my_loc_out" style="margin-top:8px"></div></div></section>`);
    const renderWaste = () => {
      const logs = get('waste', []);
      const r = Ops.analyze_waste_cost(logs, []);
      document.getElementById('op_w_out').innerHTML =
        logs.slice(-5).map(l => { const when = l.at ? new Date(l.at).toLocaleString(ar() ? 'ar-EG' : 'en-GB') : '';
          const why = l.reason ? ' · ' + esc(t('r_' + l.reason)) : '';
          const pct = l.waste_pct != null ? ' · ' + esc(l.waste_pct) + '%' : '';
          return `<div>${esc(l.material)} — ${esc(l.quantity)} (${esc(t(l.type) || l.type)}${why}${pct})${when ? ' · ' + esc(when) : ''}${l.note ? ' · ' + esc(l.note) : ''}</div>`; }).join('')
        + `<p><b>${t('total_waste')}: ${r.total_waste_cost} EGP</b></p>`;
    };
    const renderWallet = () => {
      const txs = get('wallet_tx', []), invs = get('wallet_inv', []);
      const rec = Ops.reconcile_wallet_transactions(txs, invs);
      const bal = txs.reduce((a, x) => a + (Number(x.amount) || 0), 0);
      const last = invs[invs.length - 1];
      const settle = last ? Ops.calculate_commission_and_settlement(last.total, num('op_comm')) : null;
      document.getElementById('op_wallet_out').innerHTML =
        `<div>${t('balance')}: <b>${bal.toFixed(2)} EGP</b></div>
         <div>${t('open_debt')}: <b>${rec.total_open_debt} EGP</b></div>`
        + (settle ? `<div>${t('settle')}: <b>${settle.supplier_settlement} EGP</b> (kargo ${settle.kargo_commission})</div>` : '');
    };
    const po = () => {
      const lines = val('op_po').split('\n').filter(Boolean).map(line => {
        const [material, q, p] = line.split(',').map(x => x.trim());
        return { material, suggested_qty: Number(q) || 0, unit_price: Number(p) || 0,
          line_total: Math.round((Number(q) || 0) * (Number(p) || 0) * 100) / 100 };
      });
      return { cafe_id: uid(), lines, total: lines.reduce((a, l) => a + l.line_total, 0) };
    };
    s.querySelector('#op_w_add').onclick = e => guard(e.currentTarget, async () => {
      const type = val('op_w_type'), isNormal = type === 'normal';
      const pct = num('op_w_pct'), used = num('op_w_used');
      const qty = isNormal ? Ops.waste_qty_from_pct(used, pct) : num('op_w_qty');
      if (!val('op_w_mat') || qty <= 0 || num('op_w_cost') < 0
        || (isNormal && (used <= 0 || pct <= 0 || pct > 100))) return say(t('bad_waste'), true);
      const occurred = val('op_w_occurred') ? new Date(val('op_w_occurred')).toISOString() : new Date().toISOString();
      const entry = { material: val('op_w_mat'), quantity: qty, unit_cost: num('op_w_cost'), type,
        reason: isNormal ? null : val('op_w_reason'), note: val('op_w_note') || null,
        waste_pct: isNormal ? pct : null, base_quantity: isNormal ? used : null, at: occurred };
      const logs = get('waste', []);
      logs.push(entry);
      set('waste', logs); renderWaste();
      const c = db(); if (c) { try { await c.from('waste_logs').insert({ cafe_id: uid(), material: entry.material,
        quantity: entry.quantity, unit_cost: entry.unit_cost, waste_type: entry.type, reason: entry.reason,
        note: entry.note, occurred_at: occurred, waste_pct: entry.waste_pct, base_quantity: entry.base_quantity }); } catch (e) {} }
      clearFields(['op_w_qty', 'op_w_note', 'op_w_used', 'op_w_pct']);
    });
    s.querySelector('#op_otp_gen').onclick = e => guard(e.currentTarget, async () => {
      const otp = Ops.makeOtp(), salt = uid() + Date.now();
      set('otp', { hash: await Ops.hashOtp(otp, salt), salt, at: Date.now(),
        qa: { qty: document.getElementById('op_qa_qty').checked,
          quality: document.getElementById('op_qa_quality').checked,
          temp: document.getElementById('op_qa_temp').checked } });
      document.getElementById('op_otp_show').textContent = otp;
      const c = db(), oid = val('op_order_id');
      if (c && oid) { try { await c.rpc('create_delivery_handshake', { p_order_id: oid, p_otp: otp,
        p_qa_quantity: document.getElementById('op_qa_qty').checked,
        p_qa_quality: document.getElementById('op_qa_quality').checked,
        p_qa_packaging: document.getElementById('op_qa_temp').checked }); } catch (e) {} }
    });
    s.querySelector('#op_otp_verify').onclick = e => guard(e.currentTarget, async () => {
      if (!val('op_otp_in')) return say(t('bad_otp'), true);
      const saved = get('otp', null), out = document.getElementById('op_otp_out');
      let ok = saved && (await Ops.hashOtp(val('op_otp_in'), saved.salt)) === saved.hash;
      const c = db(), oid = val('op_order_id');
      if (c && oid) { try { const r = await c.rpc('confirm_delivery', { p_order_id: oid, p_otp: val('op_otp_in') }); if (!r.error) ok = r.data === true; } catch (e) {} }
      out.textContent = ok ? t('otp_ok') : t('otp_bad');
      if (ok) { const log = get('deliveries', []); log.push({ at: new Date().toISOString(), qa: saved && saved.qa }); set('deliveries', log);
        set('otp', null); clearFields(['op_otp_in']);
        document.getElementById('op_otp_show').textContent = ''; }
    });
    s.querySelector('#op_tx_add').onclick = e => guard(e.currentTarget, async () => {
      if (num('op_tx_amt') <= 0) return say(t('bad_amt'), true);
      const txs = get('wallet_tx', []);
      txs.push({ amount: num('op_tx_amt'), method: val('op_tx_method'), reference: val('op_tx_ref'),
        invoice_id: val('op_tx_inv') || null, at: new Date().toISOString() });
      set('wallet_tx', txs); renderWallet();
      const c = db(); if (c) { const m = { 'InstaPay': 'instapay', 'Mobile wallet': 'mobile_wallet', 'Cash': 'cash' }[val('op_tx_method')] || 'cash';
        try { await c.from('wallet_transactions').insert({ establishment_id: uid(), amount: num('op_tx_amt'), method: m, reference: val('op_tx_ref') || null, invoice_ref: val('op_tx_inv') || null }); } catch (e) {} }
      clearFields(['op_tx_amt', 'op_tx_ref']);
    });
    s.querySelector('#op_inv_add').onclick = e => guard(e.currentTarget, async () => {
      if (num('op_tx_amt') <= 0) return say(t('bad_amt'), true);
      const invs = get('wallet_inv', []);
      invs.push({ id: val('op_tx_inv') || ('INV-' + (invs.length + 1)), total: num('op_tx_amt'),
        reference: val('op_tx_ref') || null });
      set('wallet_inv', invs); renderWallet(); clearFields(['op_tx_amt']);
    });
    s.querySelector('#op_comm').oninput = renderWallet;
    s.querySelector('#op_wa').onclick = () => {
      const p = po();
      document.getElementById('op_po_out').textContent = 'PO total: ' + p.total + ' EGP';
      const a = Ops.whatsappAlert(val('op_phone'), p, ar() ? 'ar' : 'en'); window.open(a.url, '_blank', 'noopener');
    };
    s.querySelector('#op_inv_dl').onclick = () => {
      const blob = new Blob([Ops.invoiceText(po())], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = 'kargo-invoice.txt'; a.click(); URL.revokeObjectURL(a.href);
    };
    s.querySelector('#op_pdf_dl').onclick = () => {
      const blob = new Blob([Ops.generate_invoice_pdf(po())], { type: 'application/pdf' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = 'kargo-invoice.pdf'; a.click(); URL.revokeObjectURL(a.href);
    };
    s.querySelector('#op_reorder_check').onclick = () => {
      const r = Ops.reorder_alert(num('op_daily'), num('op_lead'), num('op_safety'), num('op_onhand'));
      document.getElementById('op_po_out').textContent =
        (r.should_reorder ? t('reorder_now') : t('reorder_ok'))
        + ' · ROP ' + r.reorder_point + (r.days_left != null ? ' · ' + r.days_left + 'd' : '');
    };
    s.querySelector('#op_geo').onclick = () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(pos => {
        document.getElementById('op_my_lat').value = pos.coords.latitude.toFixed(6);
        document.getElementById('op_my_lng').value = pos.coords.longitude.toFixed(6);
      }, () => {});
    };
    s.querySelector('#op_loc_save').onclick = e => guard(e.currentTarget, async () => {
      const v = Ops.validateCoordinates(val('op_my_lat'), val('op_my_lng'));
      const out = document.getElementById('op_my_loc_out');
      if (!v.ok) { out.textContent = t('loc_bad'); return; }
      set('my_location', { lat: v.lat, lng: v.lng });
      const c = db();
      if (c) { try { await c.from('profiles').update({ lat: v.lat, lng: v.lng }).eq('id', uid()); } catch (e) {} }
      out.textContent = t('loc_saved') + ' ' + v.lat + ', ' + v.lng;
    });
    s.querySelector('#op_sh_calc').onclick = e => guard(e.currentTarget, async () => {
      if (!val('op_sh_mat') || val('op_sh_close') === '') return say(t('bad_shift'), true);
      const r = Ops.shift_variance(num('op_sh_open'), num('op_sh_recv'),
        num('op_sh_exp'), num('op_sh_close'), num('op_sh_cost'));
      const log = get('shifts', []);
      log.push({ material: val('op_sh_mat'), ...r, at: new Date().toISOString() });
      set('shifts', log);
      const c = db();
      if (c) { try { await c.from('shift_counts').insert(Ops.shiftCountPayload(
        uid(), val('op_sh_mat'), num('op_sh_open'), num('op_sh_recv'),
        num('op_sh_exp'), num('op_sh_close'), num('op_sh_cost'))); }
        catch (e) { /* table pending approval: local log stays */ } }
      document.getElementById('op_sh_out').innerHTML =
        log.slice(-5).map(l => `<div>${esc(l.material)} — ${esc(l.status)} ${esc(l.variance_qty)} (${esc(l.variance_cost)} EGP)</div>`).join('');
      clearFields(['op_sh_close']);
    });
    setTimeout(async () => { await centralLoad();
      const cr = await commissionRate();
      const cf = document.getElementById('op_comm'); if (cf) cf.value = cr.commission_pct;
      const cs = document.getElementById('op_comm_src');
      if (cs) cs.textContent = t('comm_src') + ': ' + cr.source;
      const mine = get('my_location', null);
      if (mine) { document.getElementById('op_my_lat').value = mine.lat;
        document.getElementById('op_my_lng').value = mine.lng; }
      renderWaste(); renderWallet(); }, 0);
    return s;
  }

  function merchantSection() {
    const s = el(`<section id="opscenter"><h2><i class="fa-solid fa-chart-column"></i><span>${t('analytics')}</span></h2>
    <p class="hint">${t('local')}</p>
    <div class="cols two">
     <div class="panel"><div class="form">
      ${field('op_sku', t('sku'), 'text', 'dir="ltr"')}${field('op_sname', t('name'))}
      ${field('op_sstock', t('stock'), 'number', 'min="0"')}${field('op_scost', t('cost'), 'number', 'min="0" step="0.01"')}
      ${field('op_sprice', t('price'), 'number', 'min="0" step="0.01"')}${field('op_ssold', t('sold'), 'number', 'min="0"')}
      ${field('op_sidle', t('idle'), 'number', 'min="0"')}
      <button class="btn btn-primary" id="op_sku_add" type="button">${t('add_sku')}</button></div>
      <div id="op_vel_out" style="margin-top:10px"></div></div>
     <div class="panel"><b>${t('map')}</b>
      <div id="op_map" style="height:280px;border-radius:12px;overflow:hidden;margin-top:10px;background:var(--surface-2)"></div>
      <div class="form" style="margin-top:10px">${field('op_loc', t('loc_name'))}
      ${field('op_lat', t('lat'), 'number', 'step="0.000001" dir="ltr"')}${field('op_lng', t('lng'), 'number', 'step="0.000001" dir="ltr"')}
      <span class="rowbtns"><button class="btn" id="op_geo_m" type="button">${t('use_geo')}</button>
      <button class="btn" id="op_loc_add" type="button">${t('add_loc')}</button></span></div>
      <div id="op_loc_out" style="margin-top:8px"></div></div>
    </div></section>`);
    const render = () => {
      const items = get('sku_analytics', []);
      const catalog = items.map(i => ({ sku: i.sku, name: i.name, stock: i.stock, cost: i.cost, price: i.price }));
      const orders = items.filter(i => i.sold > 0).map(i => ({ sku: i.sku, name: i.name, quantity: i.sold,
        date: new Date(Date.now() - i.idle * 86400000).toISOString() }));
      const vel = Ops.compute_sku_velocity(orders, catalog);
      const slow = Ops.detect_slow_moving_skus(orders, 30, catalog);
      document.getElementById('op_vel_out').innerHTML =
        `<b>${t('velocity')}</b>` + vel.map(v =>
          `<div>${esc(v.name)} (${esc(v.sku)}) — ${v.qty} · ${t('margin')} ${v.unit_margin} EGP</div>`).join('')
        + `<b style="display:block;margin-top:10px">${t('slow')}</b>` + (slow.map(v => {
          const d = Ops.suggest_clearance_discount(v.stock, v.days_idle ?? 999, v.cost, v.price);
          return `<div>${esc(v.name)} — ${d.discount_pct}% → ${d.clearance_price} EGP `
          + (d.discount_pct > 0 ? `<button class="btn sm" type="button" data-clear="${esc(v.sku)}" data-pct="${d.discount_pct}">${t('apply_clear')}</button>` : '')
          + `</div>`;
        }).join('') || '<div>—</div>');
      const locs = get('locations', [{ name: 'Maadi pilot', lat: 29.9602, lng: 31.2569 }]);
      document.getElementById('op_loc_out').innerHTML =
        locs.map(l => `<div>${esc(l.name)} — ${esc(l.lat)}, ${esc(l.lng)}</div>`).join('');
      loadMap(locs);
    };
    let mapObj = null;
    function loadMap(locs) {
      const box = document.getElementById('op_map');
      const draw = () => {
        if (!window.L) { box.innerHTML = `<p class="hint" style="padding:12px">${t('map_fb')}</p>`; return; }
        if (mapObj) { mapObj.remove(); mapObj = null; }
        mapObj = window.L.map(box).setView([locs[0].lat, locs[0].lng], 12);
        window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          { attribution: '© OpenStreetMap contributors' }).addTo(mapObj);
        locs.forEach(l => window.L.marker([l.lat, l.lng]).addTo(mapObj).bindPopup(esc(l.name)));
      };
      if (window.L) return draw();
      const css = document.createElement('link'); css.rel = 'stylesheet';
      css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
      js.onload = draw; js.onerror = draw;
      document.head.appendChild(js);
    }
    s.querySelector('#op_vel_out').onclick = (e) => {
      const b = e.target.closest('[data-clear]'); if (!b || b.disabled) return;
      // kargoBusy restores disabled=false when done, so re-disable after
      // it settles if the discount was applied.
      Promise.resolve(guard(b, async () => {
      const c = db();
      if (c) { const r = await c.from('products')
        .update({ clearance_discount_pct: Number(b.dataset.pct) })
        .eq('merchant_id', uid()).eq('sku', b.dataset.clear);
        if (!r.error) { b.textContent = t('applied'); b.disabled = true; return; } }
      b.textContent = t('applied') + ' (local)'; b.disabled = true;
      })).then(() => { b.disabled = true; });
    };
    s.querySelector('#op_sku_add').onclick = e => guard(e.currentTarget, async () => {
      if (!val('op_sku')) return say(t('bad_sku'), true);
      const items = get('sku_analytics', []).filter(i => i.sku !== val('op_sku'));
      items.push({ sku: val('op_sku'), name: val('op_sname') || val('op_sku'), stock: num('op_sstock'),
        cost: num('op_scost'), price: num('op_sprice'), sold: num('op_ssold'), idle: num('op_sidle') });
      set('sku_analytics', items); render();
    });
    s.querySelector('#op_geo_m').onclick = () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(pos => {
        document.getElementById('op_lat').value = pos.coords.latitude.toFixed(6);
        document.getElementById('op_lng').value = pos.coords.longitude.toFixed(6);
      }, () => {});
    };
    s.querySelector('#op_loc_add').onclick = e => guard(e.currentTarget, async () => {
      const v = Ops.validateCoordinates(val('op_lat'), val('op_lng'));
      if (!val('op_loc') || !v.ok) { document.getElementById('op_loc_out').textContent = t('loc_bad'); return; }
      const locs = get('locations', [{ name: 'Maadi pilot', lat: 29.9602, lng: 31.2569 }]);
      locs.push({ name: val('op_loc'), lat: v.lat, lng: v.lng }); set('my_location', { lat: v.lat, lng: v.lng });
      set('locations', locs); render();
      const c = db(); if (c) { try { await c.from('profiles').update({ lat: v.lat, lng: v.lng }).eq('id', uid()); } catch (e) {} }
      clearFields(['op_loc']);
    });
    setTimeout(render, 0);
    return s;
  }

  function mount() {
    const main = document.querySelector('main');
    if (!main || document.getElementById('opscenter')) return;
    const isMerchant = /merchant/.test(location.pathname);
    const section = isMerchant ? merchantSection() : cafeSection();
    const plan = document.getElementById('plan');
    if (plan && plan.parentNode === main) main.insertBefore(section, plan);
    else main.appendChild(section);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
