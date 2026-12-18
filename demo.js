// Kargo demo/sample data + cashier-sync setup helpers.
// Demo rows are CLIENT-SIDE ONLY: they are never written to Supabase, so a
// fresh cafe sees a living dashboard before the cashier is connected, and no
// fake rows pollute live data. Real rows (cafe_insights / merchant_demand)
// always replace the demo rows as soon as they exist.
(function () {
  const DEMO_KEY = "kargo_demo";       // "1" show demo when no real data, "0" hide
  const SYNC_KEY = "kargo_sync_setup"; // local setup form (no secrets in here)

  // Same shape as the cafe_insights() RPC. avg_daily / trend_pct below are
  // approximate matches for the 42-day demo series generated further down
  // (last-14-day average and its change vs the previous 14 days), so the
  // insights table, the daily chart and the forecast engine all tell the
  // same story. They are sample numbers, not measurements.
  const cafeInsights = [
    { product_id: "demo-coffee", name_ar: "بن إسبريسو (تجريبي)", name_en: "Espresso beans (demo)", supplier: "مورد تجريبي", supplier_stock: 120, on_hand: 6,  avg_daily: 2.3, trend_pct: 7.0,  days_cover: 2.6, suggested_qty: 15, unit: "kg", total_used: 32.2, low_stock: true },
    { product_id: "demo-milk",   name_ar: "لبن كامل الدسم (تجريبي)", name_en: "Whole milk (demo)",   supplier: "مورد تجريبي", supplier_stock: 300, on_hand: 38, avg_daily: 9.6, trend_pct: 1.5,  days_cover: 4.0, suggested_qty: 43, unit: "liter", total_used: 134.4, low_stock: false },
    { product_id: "demo-sugar",  name_ar: "سكر (تجريبي)",          name_en: "Sugar (demo)",        supplier: "مورد تجريبي", supplier_stock: 200, on_hand: 22, avg_daily: 1.8, trend_pct: -2.0, days_cover: 12.2, suggested_qty: 0, unit: "kg", total_used: 25.2, low_stock: false },
    { product_id: "demo-cups",   name_ar: "أكواب ورقية (تجريبي)",   name_en: "Paper cups (demo)",   supplier: "مورد تجريبي", supplier_stock: 500, on_hand: 140, avg_daily: 46, trend_pct: 5.0, days_cover: 3.0, suggested_qty: 247, unit: "piece", total_used: 644, low_stock: true },
    { product_id: "demo-syrup",  name_ar: "سيرب فانيليا (تجريبي)",  name_en: "Vanilla syrup (demo)", supplier: "مورد تجريبي", supplier_stock: 60, on_hand: 9,  avg_daily: 0.7, trend_pct: 0,    days_cover: 12.9, suggested_qty: 0, unit: "liter", total_used: 9.8, low_stock: false },
  ];

  // Same shape as the merchant_demand() RPC. cafe_daily ~= cafe avg_daily
  // (above) x number of cafes, trend_pct matches the demo series.
  const merchantDemand = [
    { product_id: "demo-coffee", name_ar: "بن إسبريسو (تجريبي)", name_en: "Espresso beans (demo)", stock: 120, cafes: 7, cafe_daily: 16.1, days_left: 7.5, ordered_30d: 340, restock_qty: 116, unit: "kg", trend_pct: 7.0, low_stock_cafes: 3 },
    { product_id: "demo-milk",   name_ar: "لبن كامل الدسم (تجريبي)", name_en: "Whole milk (demo)",   stock: 300, cafes: 9, cafe_daily: 86.4, days_left: 3.5, ordered_30d: 1900, restock_qty: 910, unit: "liter", trend_pct: 1.5, low_stock_cafes: 5 },
    { product_id: "demo-cups",   name_ar: "أكواب ورقية (تجريبي)",   name_en: "Paper cups (demo)",   stock: 500, cafes: 5, cafe_daily: 230,  days_left: 2.2, ordered_30d: 5200, restock_qty: 2720, unit: "piece", trend_pct: 5.0, low_stock_cafes: 2 },
  ];

  // Demo menu + recipes, shown only when the cafe has none yet.
  const menu = [
    { item_name: "Latte (تجريبي)", recipe: [["بن إسبريسو", "0.018"], ["لبن كامل الدسم", "0.22"]] },
    { item_name: "Cappuccino (تجريبي)", recipe: [["بن إسبريسو", "0.018"], ["لبن كامل الدسم", "0.15"]] },
  ];

  // Demo daily series (same shape as the consumption_daily RPC): 42 days
  // for all five materials, oldest first, ending today. This is SAMPLE
  // data generated in the browser — never written to Supabase — shaped to
  // look like a real cafe so the analysis/forecast views have something
  // honest to chew on before the cashier is connected:
  //   value = base x (1 + trend x dayIndex) x weekdayFactor x (1 + noise)
  // with a Friday/Saturday weekend peak, deterministic pseudo-noise (same
  // shape every load; only the calendar alignment shifts), and ONE clear
  // spike in coffee ~32 days ago so anomaly detection has a real example
  // to surface. Bases are tuned so each material's last-14-day average
  // roughly matches cafeInsights.avg_daily above.
  const DEMO_DAYS = 42;
  // Index 0 = Sunday .. 6 = Saturday (Date.getUTCDay). Egypt weekend:
  // Friday highest, Saturday close behind, early week quietest.
  const WEEKDAY_FACTOR = [0.95, 0.92, 0.94, 0.98, 1.05, 1.28, 1.22];
  const DEMO_MATERIALS = [
    { product_id: "demo-coffee", name_ar: "بن إسبريسو (تجريبي)", name_en: "Espresso beans (demo)", unit: "kg",    base: 1.95, trend: 0.0035, noise: 0.09, decimals: 2, spikeDaysAgo: 32, spikeFactor: 2.6 },
    { product_id: "demo-milk",   name_ar: "لبن كامل الدسم (تجريبي)", name_en: "Whole milk (demo)",   unit: "liter", base: 8.7,  trend: 0.0015, noise: 0.07, decimals: 1 },
    { product_id: "demo-sugar",  name_ar: "سكر (تجريبي)",          name_en: "Sugar (demo)",        unit: "kg",    base: 1.79, trend: -0.001, noise: 0.08, decimals: 2 },
    { product_id: "demo-cups",   name_ar: "أكواب ورقية (تجريبي)",   name_en: "Paper cups (demo)",   unit: "piece", base: 40.5, trend: 0.0025, noise: 0.08, decimals: 0 },
    { product_id: "demo-syrup",  name_ar: "سيرب فانيليا (تجريبي)",  name_en: "Vanilla syrup (demo)", unit: "liter", base: 0.66, trend: 0.0005, noise: 0.10, decimals: 2 },
  ];
  // Deterministic hash noise in [0,1): stable across loads for a given
  // (material, dayIndex) pair, no Math.random involved.
  function demoNoise(materialIndex, dayIndex) {
    const x = Math.sin((dayIndex + 1) * 12.9898 + materialIndex * 78.233) * 43758.5453;
    return x - Math.floor(x);
  }
  const daily = [];
  for (let i = 0; i < DEMO_DAYS; i++) {
    const daysAgo = DEMO_DAYS - 1 - i;
    const date = new Date(Date.now() - daysAgo * 86400000);
    const day = date.toISOString().slice(0, 10);
    const weekday = date.getUTCDay();
    DEMO_MATERIALS.forEach((m, mi) => {
      let consumed = m.base * (1 + m.trend * i) * WEEKDAY_FACTOR[weekday] *
        (1 + (demoNoise(mi, i) - 0.5) * 2 * m.noise);
      if (m.spikeDaysAgo === daysAgo) consumed *= m.spikeFactor;
      daily.push({
        log_date: day, product_id: m.product_id, name_ar: m.name_ar,
        name_en: m.name_en, unit: m.unit,
        consumed: +consumed.toFixed(m.decimals),
      });
    });
  }

  function demoOn() { try { return localStorage.getItem(DEMO_KEY) !== "0"; } catch (e) { return true; } }
  function setDemo(on) { try { localStorage.setItem(DEMO_KEY, on ? "1" : "0"); } catch (e) {} }

  // Sync setup (cashier name/folder) is per account: cafes
  // sharing one device must not see or overwrite each other's setup.
  function setupKey(accountId) { return SYNC_KEY + "_" + (accountId || "anon"); }
  function loadSetup(accountId) {
    try { return JSON.parse(localStorage.getItem(setupKey(accountId)) || "{}"); } catch (e) { return {}; }
  }
  function saveSetup(accountId, patch) {
    const next = Object.assign(loadSetup(accountId), patch);
    try { localStorage.setItem(setupKey(accountId), JSON.stringify(next)); } catch (e) {}
    return next;
  }
  // Legacy local pairing identifier, kept only for backward compatibility.
  // The dashboard now issues a real per-cafe token server-side
  // (rotate_sync_token); that token is shown once and never stored here.
  function newSyncKey() {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return "kargo_" + Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  }

  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain;charset=utf-8" }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // 14 days of sample cashier sales ending today, so cafe_insights' 14-day
  // window picks them up when synced for real.
  function sampleSalesCsv() {
    const rows = ["date,item_name,quantity_sold"];
    for (let d = 13; d >= 0; d--) {
      const day = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
      const wobble = (d * 7) % 11;
      rows.push(day + ",Latte," + (42 + wobble));
      rows.push(day + ",Cappuccino," + (26 + ((d * 5) % 9)));
    }
    return rows.join("\n") + "\n";
  }

  // Config the cafe saves next to cashier_sync.py. When the cafe just
  // generated its token, the file is ready to use: the per-cafe token is
  // the credential (checked server-side, scoped to this cafe) and the
  // publishable key below is the same public key the web app ships.
  // No project service key belongs on a cashier machine any more.
  function syncEnv(cafeId, setup, token) {
    return [
      "# Kargo cashier sync config - keep this file on the sync machine only, never commit it.",
      "# Cafe: " + (setup.cashier || "my cafe"),
      "# cashier_sync.py reads KARGO_CAFE_ID from here (a CLI cafe_id overrides it).",
      "KARGO_CAFE_ID=" + (cafeId || "<cafe uuid>"),
      "# Per-cafe sync token from the dashboard (shown once there).",
      "# Rotating or revoking it in the dashboard cuts this machine off.",
      "KARGO_SYNC_TOKEN=" + (token || "<generate a token in the dashboard, then re-download>"),
      "KARGO_EXPORT_FOLDER=" + (setup.folder || "./exports"),
      "SUPABASE_URL=" + (typeof SUPABASE_URL !== "undefined" ? SUPABASE_URL : "https://<project>.supabase.co"),
      "# Public publishable key (same one the web app uses) - not a secret.",
      "SUPABASE_ANON_KEY=" + (typeof SUPABASE_KEY !== "undefined" ? SUPABASE_KEY : "<publishable key>"),
      "# Do NOT add SUPABASE_SERVICE_KEY here; remove it if an old .env has one.",
      "",
    ].join("\n");
  }

  window.KARGO_DEMO = { cafeInsights, merchantDemand, menu, daily, demoOn, setDemo, loadSetup, saveSetup, newSyncKey, download, sampleSalesCsv, syncEnv };
})();
