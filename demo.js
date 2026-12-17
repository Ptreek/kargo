// Kargo demo/sample data + cashier-sync setup helpers.
// Demo rows are CLIENT-SIDE ONLY: they are never written to Supabase, so a
// fresh cafe sees a living dashboard before the cashier is connected, and no
// fake rows pollute live data. Real rows (cafe_insights / merchant_demand)
// always replace the demo rows as soon as they exist.
(function () {
  const DEMO_KEY = "kargo_demo";       // "1" show demo when no real data, "0" hide
  const SYNC_KEY = "kargo_sync_setup"; // local setup form (no secrets in here)

  // Same shape as the cafe_insights() RPC.
  const cafeInsights = [
    { product_id: "demo-coffee", name_ar: "بن إسبريسو (تجريبي)", name_en: "Espresso beans (demo)", supplier: "مورد تجريبي", supplier_stock: 120, on_hand: 6,  avg_daily: 2.4, trend_pct: 12.5, days_cover: 2.5, suggested_qty: 15, unit: "kg", total_used: 33.6, low_stock: true },
    { product_id: "demo-milk",   name_ar: "لبن كامل الدسم (تجريبي)", name_en: "Whole milk (demo)",   supplier: "مورد تجريبي", supplier_stock: 300, on_hand: 38, avg_daily: 9.6, trend_pct: 4.2,  days_cover: 4.0, suggested_qty: 43, unit: "liter", total_used: 134.4, low_stock: false },
    { product_id: "demo-sugar",  name_ar: "سكر (تجريبي)",          name_en: "Sugar (demo)",        supplier: "مورد تجريبي", supplier_stock: 200, on_hand: 22, avg_daily: 1.8, trend_pct: -3.1, days_cover: 12.2, suggested_qty: 0, unit: "kg", total_used: 25.2, low_stock: false },
    { product_id: "demo-cups",   name_ar: "أكواب ورقية (تجريبي)",   name_en: "Paper cups (demo)",   supplier: "مورد تجريبي", supplier_stock: 500, on_hand: 140, avg_daily: 46, trend_pct: 8.0, days_cover: 3.0, suggested_qty: 247, unit: "piece", total_used: 644, low_stock: true },
    { product_id: "demo-syrup",  name_ar: "سيرب فانيليا (تجريبي)",  name_en: "Vanilla syrup (demo)", supplier: "مورد تجريبي", supplier_stock: 60, on_hand: 9,  avg_daily: 0.7, trend_pct: 0,    days_cover: 12.9, suggested_qty: 0, unit: "liter", total_used: 9.8, low_stock: false },
  ];

  // Same shape as the merchant_demand() RPC.
  const merchantDemand = [
    { product_id: "demo-coffee", name_ar: "بن إسبريسو (تجريبي)", name_en: "Espresso beans (demo)", stock: 120, cafes: 7, cafe_daily: 16.8, days_left: 7.1, ordered_30d: 340, restock_qty: 116, unit: "kg", trend_pct: 12.5, low_stock_cafes: 3 },
    { product_id: "demo-milk",   name_ar: "لبن كامل الدسم (تجريبي)", name_en: "Whole milk (demo)",   stock: 300, cafes: 9, cafe_daily: 86.4, days_left: 3.5, ordered_30d: 1900, restock_qty: 910, unit: "liter", trend_pct: 4.2, low_stock_cafes: 5 },
    { product_id: "demo-cups",   name_ar: "أكواب ورقية (تجريبي)",   name_en: "Paper cups (demo)",   stock: 500, cafes: 5, cafe_daily: 230,  days_left: 2.2, ordered_30d: 5200, restock_qty: 2720, unit: "piece", trend_pct: 8.0, low_stock_cafes: 2 },
  ];

  // Demo menu + recipes, shown only when the cafe has none yet.
  const menu = [
    { item_name: "Latte (تجريبي)", recipe: [["بن إسبريسو", "0.018"], ["لبن كامل الدسم", "0.22"]] },
    { item_name: "Cappuccino (تجريبي)", recipe: [["بن إسبريسو", "0.018"], ["لبن كامل الدسم", "0.15"]] },
  ];

  // Demo daily series (same shape as consumption_daily RPC), 14 days.
  const daily = [];
  for (let d = 13; d >= 0; d--) {
    const day = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    daily.push({ log_date: day, product_id: "demo-coffee", name_ar: "بن إسبريسو (تجريبي)", name_en: "Espresso beans (demo)", unit: "kg", consumed: +(2.1 + ((d * 7) % 5) * 0.15).toFixed(2) });
    daily.push({ log_date: day, product_id: "demo-milk", name_ar: "لبن كامل الدسم (تجريبي)", name_en: "Whole milk (demo)", unit: "liter", consumed: +(8.8 + ((d * 5) % 4) * 0.4).toFixed(2) });
    daily.push({ log_date: day, product_id: "demo-cups", name_ar: "أكواب ورقية (تجريبي)", name_en: "Paper cups (demo)", unit: "piece", consumed: 40 + ((d * 3) % 9) });
  }

  function demoOn() { try { return localStorage.getItem(DEMO_KEY) !== "0"; } catch (e) { return true; } }
  function setDemo(on) { try { localStorage.setItem(DEMO_KEY, on ? "1" : "0"); } catch (e) {} }

  function loadSetup() {
    try { return JSON.parse(localStorage.getItem(SYNC_KEY) || "{}"); } catch (e) { return {}; }
  }
  function saveSetup(patch) {
    const next = Object.assign(loadSetup(), patch);
    try { localStorage.setItem(SYNC_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  // A local pairing identifier for the cafe's own sync machine. This is NOT a
  // Supabase credential and grants no access by itself; the real secret
  // (SUPABASE_SERVICE_KEY) stays in the .env on the sync machine only.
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

  // Config the cafe saves next to cashier_sync.py. No secret values: the
  // service key placeholder must be filled in on that machine only.
  function syncEnv(cafeId, setup) {
    return [
      "# Kargo cashier sync config - keep this file on the sync machine only, never commit it.",
      "# Cafe: " + (setup.cashier || "my cafe"),
      "# cashier_sync.py reads KARGO_CAFE_ID from here (a CLI cafe_id overrides it).",
      "KARGO_CAFE_ID=" + (cafeId || "<cafe uuid>"),
      "# Local pairing identifier only - NOT a credential, grants no access.",
      "KARGO_SYNC_KEY=" + (setup.key || "<generate one in the dashboard>"),
      "KARGO_EXPORT_FOLDER=" + (setup.folder || "./exports"),
      "SUPABASE_URL=" + (typeof SUPABASE_URL !== "undefined" ? SUPABASE_URL : "https://<project>.supabase.co"),
      "# Supabase Dashboard > Project Settings > API Keys > service_role / secret key.",
      "# Server-side ONLY: never paste this key into the web app or share it.",
      "SUPABASE_SERVICE_KEY=<paste service key here>",
      "",
    ].join("\n");
  }

  window.KARGO_DEMO = { cafeInsights, merchantDemand, menu, daily, demoOn, setDemo, loadSetup, saveSetup, newSyncKey, download, sampleSalesCsv, syncEnv };
})();
