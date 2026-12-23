## Miles PR75 fixes (cold load, leaks, preview inputs)

- Plans fetch before first paint on landing/login (blocking head
  script, dynamic admin values, no hardcoded numbers); pending
  numeric slots stay hidden in reserved space, so generic copy
  never swaps to numbers. Fetch failure reveals no-number copy.
- Removed visible `mock_inputs` i18n-key leak and `basic =` copy;
  i18n now keeps fallback text when a key is missing.
- Preview: bar value labels (kg/day), dated axis labels in both
  languages, and structured sample inputs (current stock, last
  14 days usage, supplier lead time).

# Kargo — latest changes

## 2026-12-23 — Miles PR73 claims fixed

- Hero CTA note is stable generic copy on cold load; live dynamic
  trial/price render only in the pricing slots, so no generic-to-
  numeric text swap under the hero CTA.
- role=supplier (and distributor/vendor) is asserted on the signup
  role select immediately and re-asserted in apply() until the user
  changes it manually; /trial forwards normalized role/plan instead
  of always landing on cafe.
- plan=basic/free shows a visibly selected trial-plan choice in
  signup (aria-pressed), not only the reaffirm note; signup URL
  always carries plan=trial. Cache v18. No invented legal/contact.

## 2026-12-23 — Miles cold-load + link normalization

- Cold guest load no longer shows empty pricing/hero-note gaps:
  honest no-number fallback copy is visible immediately in reserved
  space, then live dynamic trial/price (e.g. 90/600 as saved in
  admin) replace it. Supabase preconnect speeds the plan fetch.
- Signup links normalize role=supplier/distributor/vendor to
  merchant and plan=basic/free to trial, and the URL is rewritten
  to the canonical values. Cache v17.

## 2026-12-23 — Miles round 3 re-review fixes

- Removed the remaining first-load numeric text swaps (final CTA
  and trial FAQ keep stable generic copy; live 90/600 values render
  only in pending/reserved pricing and signup-note slots).
  Cache-busted shared.css/ui.js (v16) so guests cannot pair new
  HTML with a stale stylesheet that lacks plan-pending.
- Every trial CTA now carries plan=trial plus role (cafe/merchant),
  signup URL sync preserves plan=trial, and /trial (trial.html)
  redirects to signup instead of showing the landing. Cache v16.

## 2026-12-23 — Miles round 3: one dynamic source, no text swap

- Landing, terms and signup read trial length/price from the same
  live plan source (ui.js loads in the head, so the fetch starts
  before first paint). Pricing values stay pending/invisible in
  reserved space until the live values are set, so the first
  impression never swaps text; if live values are unreachable,
  honest no-number copy is revealed instead, never a dash.
- Terms no longer hardcode 14 days / 1,000 EGP (they contradicted
  the live plans); the trial/price sentence renders from the same
  source. Removed the invented per-establishment pricing unit.
- Signup reaffirms trial duration, post-trial price and no card,
  and requires accepting the Terms and Privacy (linked) before
  creating an account. The trial direct link survives refresh:
  mode/role sync to the URL and hash cleanup preserves the query.
  Cache v15.

## 2026-12-23 — Miles round 2 landing fixes

- Guest pricing fixed at the root: the landing CSP now allows the
  exact Supabase host, so live plan values load for signed-out
  visitors instead of leaving dash placeholders. Each value renders
  independently from the admin-edited plans; until a value arrives
  the page shows honest no-number copy, never a dash.
- Restored the six feature cards with a readable honest-limits
  strip; sample preview gains an axis title, color legend and a
  supply-flow wave motif. Login recedes to a quiet link with a
  next-step line, pricing/FAQ widen, nav spacing grows, and small
  text is larger with stronger muted contrast. Cache v14.

## 2026-12-23 — Miles round 1 landing fixes

- One decisive conversion path: cafe trial is the strongest action,
  login/supplier/pro actions quieter, RTL arrow fixed, every pricing
  button says what happens next. Price/trial stay dynamic from live
  plans; no invented price, trial, testimonials or contact.
- Compressed feature cards 9 to 6, wider content, sticky nav with
  clear background, balanced hero title, less section spacing.
- Sample consumption bars now have weekday axis labels and a
  supply-flow motif (usage, stock, approved order, supplier).
- FAQ adds setup/data, outside-Maadi and plain Asset-Light answers;
  footer/privacy state role/permission visibility. Cache v13 (network-first shell preserved).

## 2026-12-23 — Taste Skill sidebar

- Simplified dashboard sidebar: flat Nile surface, one-color icons
  without chips, larger menu labels, plain group label, one collapse
  control. 248px rail, flexible content, mobile in-place menu and
  Arabic/English RTL unchanged. Shell cache v9.

## 2026-12-23 — Taste Skill landing hero

- Recomposed the landing opening: offer text and the labelled sample
  suggested-order card sit side by side on desktop and stack on
  mobile, one primary trial action plus how-it-works, plain pilot
  line instead of a pill badge, shorter Arabic/English subcopy.
  Nile Signal identity, dynamic plan values and dashboards unchanged.
- Shell cache bumped to v8.

## 2026-12-20 — Live plans truly variable outside admin

- Root cause of stale 1000 EGP / 14-day trial outside: static
  fallback numbers in KARGO_PLAN + landing HTML/i18n showed until
  (or unless) the live fetch landed, a localStorage copy could mask
  edits, and the pro row's duration (30) overrode the trial row's
  trial length (90).
- Fix: no hardcoded price/trial anywhere (null + neutral "—"
  placeholders until live rows arrive), localStorage plan cache
  removed, every load reads active subscription_plans fresh via
  anon REST with no-store (no cache-bust param: PostgREST rejects unknown query params) (one retry), trial row owns
  trialDays and pro row owns price/name/features/proDays. Any admin
  edit now reflects for logged-out visitors on next load.
- Shell cache bumped to v6.

## 2026-12-20 — Sidebar layout dimensions fixed

- Replaced the fancy sidebar layout with a simple robust one after
  dimensions broke: fixed 248px rail (220px under 1100px, 72px
  collapsed) + fluid minmax(0,1fr) content, no horizontal scroll,
  content/panels/KPIs min-width:0, mobile nav expands in flow
  instead of a fixed drawer (no backdrop/scroll-lock), sticky rail
  height tied to viewport. Shell cache bumped to v5.

## 2026-12-20 — Sidebar redesign (professional SaaS)

- Cafe/merchant/admin sidebar rebuilt: brand header with logo and
  workspace caption, grouped main menu with icon chips and clear
  active state (accent bar + gradient chip), full-height sticky rail,
  desktop collapse to an icon rail (persisted in localStorage,
  tooltips via title), and a mobile drawer with backdrop, current-
  section bar, Escape/backdrop close. Section switching, hash
  deep-links, RTL, Arabic/English and Nile Signal light/dark kept.
  Service-worker shell cache bumped to v4 so the new look loads.

## 2026-12-20 — Real sidebar navigation for dashboards

- Cafe/merchant/admin dashboards now split into a side sidebar
  (sidebar.js + app.css): Overview plus one entry per section, only
  the chosen section pane is visible, hash deep-links (#catalog,
  #ordersec, ...) select their pane, collapsible toggle on mobile,
  RTL-aware, Nile Signal navy sidebar. All existing sections and
  functionality preserved; charts resize when their pane opens.

## 2026-12-20 — Public active-plan reading applied live

- Migration kargo_public_plans_read (20261220010851) applied to live
  Supabase at Youssef's explicit approval: grant select on
  subscription_plans to anon + policy plans_select_public (is_active
  only). Signed-out landing visitors now see admin plan edits.
  Verified: anon reads active plans only, anon update and profiles
  read denied, row counts preserved, rollback dry-run passed.

## 2026-12-20 — Dashboard look + live plans reflect outside admin

- Dashboards (cafe/merchant/admin) restyled with reference patterns
  only (bold KPI cards with accent gradient, pill section nav, soft
  rounded panels, pill gradient buttons, zebra tables) in the Nile
  Signal palette, light/dark preserved.
- Bug fix: admin subscription-plan edits now reflect outside admin.
  ui.js loads live subscription_plans (authenticated client; anon REST
  attempt on public pages), merges price/name/trial/features/commission
  into KARGO_PLAN, caches the last live copy, and fires
  kargo-plan-updated; landing, login, cafe, and merchant re-render.
  Admin save refreshes live plans immediately.
- Signed-out landing still cannot read plans until anon select is
  approved: proposal in docs/public-plans-schema-plan.md +
  supabase/proposed_public_plans.sql (NOT applied).

## 2026-12-20 — Central shift counts applied live

- Migration kargo_shift_counts_central (20261220003111) applied to live
  Supabase at Youssef's explicit approval: shift_counts with RLS
  (cafe own select/insert, admin read), generated expected_closing and
  variance, no authenticated update/delete. Row counts preserved,
  functional rollback test passed.

## 2026-12-20 — Remaining vision pass

- Commission rate now comes from admin settings (default 5%, saved in
  pro plan features as commission_pct); cafe settlement field is
  read-only and shows its source.
- Cafe and merchant can set their own map coordinates (geolocation or
  manual, validated) saved to profiles.
- WhatsApp reorder is an explicit wa.me fallback abstraction: it never
  auto-sends; automatic alerts need a Business API account server-side.
- R2 upload wiring documented in .env.example with names-only
  r2_config_status(); no credentials in code or browser.
- Legal/pricing placeholders unified in KARGO_LEGAL (ui.js).
- Shift counts: central-first UI with local fallback; exact migration
  in supabase/proposed_shift_counts.sql (applied live later that day,
  see above).

## 2026-12-20 — Vision completion pass

- Cafe shift inventory count: opening + received - expected recipe usage
  vs closing count, variance quantity/cost/status (shift_variance in
  ops.js + ops.py), saved per account.
- Reorder-point checker (reorder_alert) beside WhatsApp reorder/PO draft.
- Invoice PDF download directly in the cafe UI (generate_invoice_pdf in
  ops.js, dependency-free), alongside the text invoice for WhatsApp.
- Merchant slow-stock clearance can now be applied: writes
  clearance_discount_pct to the merchant's own product (DB trigger still
  blocks below-cost pricing), local note if central write is unavailable.
- Landing: shift/waste/OTP, InstaPay/wallet settlement, and Maadi
  asset-light pilot feature cards (Arabic/English).
- No live schema/keys/data/RLS touched.

## 2026-12-20 — Vision operations implemented (client/Python)

- New ops.js + ops.py with every named function: predict_stockout_days,
  calculate_reorder_point, generate_purchase_order, detect_slow_moving_skus,
  compute_sku_velocity, suggest_clearance_discount (never below cost),
  analyze_waste_cost, calculate_commission_and_settlement,
  reconcile_wallet_transactions, upload_to_r2 (boto3, env credentials only),
  generate_invoice_pdf (dependency-free).
- Cafe operations center: waste log with cost, incoming QA checklist +
  OTP delivery handshake (hash stored locally), Kargo Wallet ledger with
  InstaPay/wallet references and commission settlement (no gateway, no
  money moves), WhatsApp reorder wa.me links, PO draft + text invoice.
- Merchant: SKU velocity/fast-slow analytics, clearance discount
  suggestions, Leaflet delivery map (Maadi pilot) with list fallback.
- Records are local per account until docs/vision-schema-plan.md
  migrations are approved; no live schema/keys/data/RLS touched.

## 2026-12-20 — Layout tidy pass

- One spacing rhythm across dashboards: wider content column,
  consistent section gaps, accent-bar section headings, equal-height
  KPI/product cards, aligned panel titles and table padding,
  tidier toolbar/secnav, and a cleaner 2-column KPI grid on mobile.
  Landing sections get separators and equal-height cards.
  Nile Signal light/dark preserved.

## 2026-12-20 — Security schema fixes applied live

- Cashier token writes capped: 31-day date window, 500 lines,
  10,000 per material/day, 120 sync calls/hour/cafe.
- Consumption corrections track actually-deducted applied_delta, so
  a downward correction cannot invent stock never deducted.
- Admin cafe-stock edits use optimistic locking on updated_at;
  stale screens are rejected with a refresh message.
- Migrations: kargo_secfix_cashier_token_caps,
  kargo_secfix_consumption_applied_delta,
  kargo_secfix_admin_stock_optimistic_lock. Row counts preserved.

## 2026-12-20 — Agency-team audit round (engineering, security, UX, marketing)

- Checkout idempotency now survives reload: the checkout key is saved
  with the cart draft before the RPC and restored only for the exact
  same cart fingerprint, so a lost response + retry returns the
  original order instead of duplicating it.
- Cashier watch mode no longer gives up on transient failures
  (partial sync awaiting a recipe fix, network/database outage,
  rotated token): it retries forever with capped cycle backoff.
  Permanent file errors still stop after 5 tries.
- Setup guidance no longer tells anyone to put the project service
  key on the cashier machine (dashboard fallback text and README now
  match the per-cafe token flow).
- Checkout modal manages focus (in on open, Tab trapped, restored on
  close, quantity edits refocus); catalog +/− buttons are labelled per
  product with a live count and keep keyboard focus; charts carry a
  text summary; error toasts stay 8s as alerts; money renders EGP in
  English mode; logout is localized; login inputs are 16px/44px.
- Cafe dashboard gains a sticky section nav (catalog, orders,
  inventory, recipes, cashier sync) so the core task is one tap away
  on mobile. Landing gains a sample-labelled suggested-order visual,
  Arabic meta description + og:locale, a <main> landmark, and
  no-card/email-confirmation microcopy under the trial CTA.
- Tests: 89 Python + 16 forecast + 6 notifications + reliability.

## 2026-12-20 — Landing link previews declare the official domain

- The landing page's `og:image` was a relative `logo.svg`, which link
  scrapers (WhatsApp/Facebook/search) ignore, so shared links showed
  no preview image. It is now the absolute
  `https://kargo.software/logo.svg`, mirrored as `twitter:image`, and
  the page declares `og:url` plus a canonical link to
  `https://kargo.software/` so the official domain is the page's
  identity everywhere it is shared or indexed.
- Tests: 84 Python + 16 forecast + 6 notifications + reliability.

## 2026-12-19 — Merchant hide/show survives double clicks and stale screens

- The product Hide/Show button now runs under the shared busy guard, so a
  double click cannot fire two visibility writes.
- Both paths are predicated on the rendered state: the is_active update
  only flips from the state on screen, the pre-schema fallback only
  zeroes the exact stock it remembered, and Show only restores into a
  still-zero stock. A repeat Show after success used to write stock=0
  over the quantity it had just restored; now it reports the data
  changed elsewhere and refreshes. The remembered quantity is forgotten
  only after a confirmed restore.
- Tests: 83 Python + 16 forecast + 6 notifications + reliability.

## 2026-12-18 — Cashier token management in the cafe dashboard

- The cafe dashboard now issues the real per-cafe cashier sync token:
  generate/rotate and revoke call the live rotate_sync_token /
  revoke_sync_token RPCs with confirmations and a double-submit guard.
  The token is shown once, kept only in page memory (never
  localStorage), and the legacy local pairing key is dropped.
- The downloaded .env is ready to use (KARGO_SYNC_TOKEN + public
  publishable key as SUPABASE_ANON_KEY) — no project service key on
  cashier machines; setup copy and .env.example say to remove any old
  SUPABASE_SERVICE_KEY after the first successful sync.
- cashier_sync.py config errors in token mode now name
  SUPABASE_ANON_KEY instead of the service key.
- Tests: 82 Python + 16 forecast + 6 notifications + reliability.

## 2026-12-17 late night — Cashier sync tokens applied live

- Per-cafe cashier sync tokens applied to live Supabase (migration
  kargo_cashier_sync_tokens) after Youssef's approval:
  cafe_sync_tokens + rotate/revoke/sync_menu/apply_consumption_token
  RPCs. Repo record supabase/proposed_cashier_tokens.sql now matches
  live exactly (pgcrypto calls qualified as extensions.*).
- Cashiers can now drop the project-wide service key once each cafe
  rotates a token and sets KARGO_SYNC_TOKEN + SUPABASE_ANON_KEY.

## 2026-12-17 late night — Audit backlog cleared (PRs #31–#34)

- Forecast: MAPE capped (zero-consumption days cannot explode it),
  zero demand means zero stockout risk, NaN/Infinity options sanitized,
  corrupt values no longer count as samples or raise confidence.
- Cafe: no false empty states before first load; hidden suggested
  products show unavailable instead of vanishing; forecast series runs
  to today (Africa/Cairo); settings/minimums/expiries/order memory and
  sync setup are per-account on shared devices; params clamped.
- Cashier: deterministic pagination order; watch processes oldest
  first and skips stale files that would overwrite a correction.
  Proposed per-cafe sync token in supabase/proposed_cashier_tokens.sql
  (NOT applied live; needs explicit approval) so cashier machines can
  drop the project-wide service key.
- CSS: disabled text readable (no opacity fade), offline bar no longer
  covers the header, printing from dark mode forces light tokens.
- Tests: 78 Python + 16 forecast + 6 notifications + reliability.
  Live at https://kargo.software

## 2026-12-17 night — Reliability audit rounds (PRs #16–#29)

- Admin can no longer resurrect a cancelled order from a stale screen
  (status predicate + affected-row check); subscription edits preserve
  the original start date; admin CSV/plan buttons guard pre-load clicks.
- Landing signup CTAs open login in signup mode with the role
  preselected; password-length rule no longer blocks login; a session
  without a profile signs out instead of dead-ending; unconfirmed-email
  login offers resend. Trial/price numbers render from KARGO_PLAN.
- Merchant alerts/KPI use real demand only (demo never alerts); day
  boundaries use Africa/Cairo instead of UTC; add-stock validates
  quantity; hide/show verifies rows and never loses hidden quantity;
  partial load failures surface; product edits never clobber a restock.
- Search typing and quantity taps re-render only their section in
  cafe/merchant/admin; order CSV exports the filtered view; admin
  auto-refreshes every 60s guarded against typing; truncated admin
  tables disclose "showing X of Y"; chart CDN failure shows a fallback.
- Cafe forecast chart no longer crashes on empty history; invalid
  stock edits validate instead of silently zeroing stock.
- Cashier sync raises PartialSync when some items match no recipe, so
  watch mode retries after the recipe is fixed instead of marking the
  file seen forever (re-running is delta-safe).
- Cafe and merchant dashboards show their own subscription status and
  expiry. Tests grew 46 -> 66 Python plus forecast/notifications/
  reliability suites, all passing.

## 2026-12-17 — Cafe cart draft survives reloads

- An unsent cafe cart is now saved on the device (per account, so a
  shared device never mixes two cafes' carts) and restored on the next
  visit with a bilingual notice, instead of vanishing on reload or tab
  close. Restore happens only after the catalog loads and clamps
  quantities to current supplier stock, dropping unavailable items;
  drafts older than 7 days are discarded, a failed catalog load leaves
  the draft untouched, and sending or clearing the cart clears it.
  Local only — no schema, data, key, or RLS change.
- Also fixed a latent bug in the PWA contract test (undefined variable
  on the PNG-icon branch) and added a cart-draft contract test.

## 2026-12-17 — Installable PWA with offline fallback

- `manifest.webmanifest` (Kargo name/logo, standalone display, Nile
  Signal colors) linked from all five pages, so cafes/suppliers can
  install kargo on their phone home screen like an app.
- `sw.js` service worker caches only the same-origin static shell
  (pages/CSS/JS/logo); navigations are network-first with the cached
  shell or bilingual `offline.html` as fallback. Supabase/API/CDN
  traffic is never intercepted or cached, so live data, auth and
  orders always come from the network. No schema/data change.
- Icons are the K logo SVG (any) + favicon tile (maskable); PNG icon
  files could not be pushed through the text-only GitHub connector.
- Registered from shared `ui.js`; contract test covers manifest,
  registration, and the same-origin/GET-only safety rules.

## 2026-12-17 — Fix: admin messages now reach cafe/merchant bells

- Root cause was receiving-side only (rows were stored correctly with
  title/body in `meta`): the cafe page never queried the
  `notifications` table, and the merchant page rendered every
  non-`new_order` row through the order-status template, so
  `admin_message` showed as an empty order update.
- Shared `kargoNotifItem()` in `ui.js` renders `admin_message` verbatim
  (exact title/body, tagged "From kargo admin" / «من إدارة kargo»,
  textContent-safe); the bell dropdown shows title + body.
- Cafe dashboard now loads its notifications (unread first in the
  decision queue + bell count, mark-all-read), merchant uses the same
  helper, and both pages poll notifications every 60s so new admin
  messages appear without a reload. No schema change.
- Tests: `node tests/notifications.test.js` (6 checks).

## 2026-12-17 — Admin control center (PR9 schema pending live approval)

- **Admin dashboard is now a control center:** accounts with email
  (search/filter, edit organisation name and role with confirmation,
  self-demotion and last-admin guards), every supplier's products
  (edit price/stock/alert threshold, hide/show, soft-archive — no hard
  delete), all orders (details, next status, cancel through
  `cancel_order()` only), a cafe inspector (stock, menu/recipes,
  aggregated consumption, on-hand editing), subscription controls
  (activate/stop/expire/extend +30 days/end-date editing, expiry
  indicators, search/filter), admin notifications (one account, all
  cafes, all suppliers, or all businesses) with a notification log, an
  audit-log view, and CSV export for accounts, products, orders,
  subscriptions, notifications, audit log, cafe stock, and stock risks.
  Arabic/English throughout; Nile Signal light/dark unchanged.
- **Works immediately** with current live permissions: metrics, charts,
  forecast, alerts/health, orders, account/catalog/cafe read views,
  plans and all subscription controls, notification log.
- **`schema.sql` PR9 section (file only, NOT applied live):** append-only
  `audit_log` (admin-select RLS, no client write path), admin-only
  security-definer RPCs `admin_list_profiles`, `admin_set_profile`
  (self/last-admin guards, advisory-lock serialization, profiles +
  auth metadata sync), `admin_update_product`,
  `admin_archive_product`, `admin_set_cafe_stock`,
  `admin_send_notification` (`admin_message` kind), audit triggers for
  direct admin writes to orders/plans/subscriptions, and a central
  restock trigger on New/Preparing -> Cancelled that closes the
  direct-status-update restock bypass (`cancel_order` no longer
  restocks manually, so cancellation restocks exactly once on every
  path). No existing policy or grant is widened.
- Until Youssef separately approves applying the PR9 section to live
  Supabase as one migration, the new write controls stay disabled in
  the UI with an explanatory note; nothing claims success before then.
- Tests: 44/44 Python (27 new admin-control contract/security checks),
  11/11 forecast, JS syntax checks, pages served locally HTTP 200.
  No local Postgres was available, so SQL was not executed locally;
  a live smoke test follows schema application.

## 2026-12-17 — Complete platform: forecasting ML/DL, alerts, plans

- **Forecasting engine (`forecast.js`, no libraries):** five honest models
  per material — 7-day moving average, Holt exponential smoothing, linear
  trend, weekday seasonality + trend, and a real MLP neural network
  (8-12-1, lags + weekday features, z-score normalization, Adam training
  in the browser, 3 fixed-seed networks averaged). A temporal backtest
  (MAE/MAPE) picks the best model per series; results carry an ~80%
  interval, confidence, anomaly detection (spike/drop vs same-weekday
  median), stockout risk, and a reorder quantity. Under 10 days of data
  it falls back to a plain average and says so. Demo data now spans
  42 days x 5 materials with trend, weekend seasonality, and one clear
  spike, so forecasting is visible immediately (still client-side only).
- **Cafe:** "needs your decision" alerts + header bell, per-material
  forecast table and chart wired into the suggested order with reasons,
  catalog search/filter/sort, cart review modal before checkout, order
  filter/search/details/print/CSV/reorder, inventory section with local
  minimums and expiry dates, wider report exports, saved settings, and
  an onboarding checklist.
- **Supplier/distributor:** full product edit, hide/show, per-product
  low-stock threshold, search/filter/sort, CSV; incoming orders with
  search/filter, per-status totals, details, print, confirmed cancel;
  expected-demand forecast with its data source labelled honestly;
  performance KPIs and onboarding checklist. Order/product queries now
  also filter by the signed-in merchant explicitly, on top of RLS.
- **Admin:** period KPIs (GMV excluding cancelled, orders today/week,
  active cafes/suppliers, average order value, cancellation rate),
  7/30/90-day filter with explicit sample limits, search/filter for
  orders/accounts/catalog, CSV exports, system health, operational
  alerts, 14-day order forecast, and subscription plan management
  (14-day trial + 1,000 EGP/month professional plan; no payment gateway).
- **Landing/login:** pricing section and FAQ driven by the shared
  `KARGO_PLAN` contract in `ui.js` (also `kargoCsv`, `kargoPrint`,
  `kargoNotify`); login fixes for silent network errors, expired
  confirm/recovery links, required business name, loading states,
  show/hide password, and resend-confirmation.
- **schema.sql additions:** `products.min_stock` / `products.is_active`
  (catalog excludes hidden products; ordering a hidden product by id is
  rejected), `subscription_plans` + `subscriptions`, and `notifications`
  written by order triggers. All with narrow RLS. Applied to the live
  database on 2026-12-17 as migration
  `kargo_pr8_plans_notifications_visibility` after the owner's explicit
  approval.
- Tests: 17/17 Python, 11/11 forecast (`node tests/forecast.test.js`).

## 2026-12-17 — Kargo K logo

- The wavy dark-blue K mark (from Youssef's logo image, cropped cleanly
  from its sky background) is now `logo.svg` (2.2 KB, transparent) in every
  header/sidebar next to the Kargo wordmark, on a sky glass tile so it
  reads in light, dark, and on navy. `favicon.svg` is the same K on a sky
  rounded tile, linked from all five pages. Replaces the placeholder cube
  icon.

## 2026-12-17 — Aurora background + frosted glass

- Subtle static aurora glows (cyan/blue with a hint of green, Nile Signal
  palette) behind every page in both light and dark modes; no animation.
- Selected windows are now frosted glass with backdrop blur: KPI cards,
  dashboard header, cart bar and toast, landing cards/badge, and the login
  box. Dense surfaces (tables, forms, product cards) stay solid for
  readability. Falls back to solid surfaces without `backdrop-filter`
  support and under `prefers-reduced-transparency`. No logic changed.

## 2026-12-17 — Nile Signal light/dark theme

- New `theme.js` + token system in `shared.css`: every page (landing,
  login, cafe, merchant, admin) now has an eye-comfortable light and dark
  mode (navy/cyan Nile Signal palette, IBM Plex Sans Arabic, tabular
  numbers). The toggle in each header persists in `localStorage`
  (`kargo_theme`), respects `prefers-color-scheme` on first visit, applies
  before first paint, and stays in sync across pages/tabs.
- Dashboard components (`app.css`), status pills, tables, inputs, toast,
  cart bar and Chart.js charts all read the same tokens; charts redraw
  with the new palette when the theme changes. No business logic, schema
  or Supabase settings changed.
- Interface copy polished to plain, credible Egyptian Arabic (suggested
  order with its reason, no "smart"/real-time/one-tap promises), with
  matching English strings.

## 2026-12-17 — Recipes, consumption analysis, reports & suggested orders

Connected end to end: recipes (menu items x ingredients) -> cashier sales
sync -> consumption logs -> analysis/reports -> suggested orders -> merchant
demand forecast. Both dashboards read the same data; demo rows stay
client-side and labelled when no real consumption exists yet.

### Recipes (cafe dashboard)
- Menu items can now be renamed and deleted (not just added); ingredient
  quantities can be edited in place, ingredients removed, and re-adding an
  existing ingredient updates it instead of duplicating (upsert).
- Ingredients and products carry a unit (kg / liter / piece / box / pack);
  the recipe form defaults to the selected product's unit. Duplicate menu
  names and invalid quantities are rejected in the UI and by DB constraints.
- Stored in `menu_items` / `recipe_ingredients` with the existing cafe-only
  RLS; demo recipes remain read-only sample data.

### Consumption analysis & reports (cafe dashboard)
- Analysis window selector (7 / 14 / 30 days) plus cover days, lead time
  and safety-stock % inputs; suggestions recalculate from
  `cafe_insights(p_days, p_cover_days, p_lead_days, p_safety_pct)`.
- Each suggestion shows its reasoning: daily average, on hand, days of cover.
  Suggested qty = avg/day x (cover + lead) x (1 + safety%) - on hand.
- New reports section: materials tracked, low-stock alerts, total consumed,
  top-consumed table with period total / daily average / days of cover /
  status, a daily-consumption chart (`consumption_daily(p_days)` RPC), and
  one-click CSV export (summary + daily series).

### Merchant dashboard
- Demand forecast takes the same 7 / 14 / 30-day window
  (`merchant_demand(p_days)`), and now shows trend %, units, and how many
  cafes are running low per product (count only - cafes stay anonymous),
  plus a top-demanded list and a running-low KPI.
- Products get a unit selector when created.

### Schema
- `products.unit`, `recipe_ingredients.unit` + quantity sanity check.
- `cafe_insights` / `merchant_demand` replaced with parameterised versions
  (defaults keep old no-arg calls working); new `consumption_daily` RPC.
  All security-definer with role checks; merchant sees aggregates for own
  products only, cafe sees only its own logs. Re-running `schema.sql` is
  required for the new RPCs/units (back up first).

### Tests
- 17 Python tests pass (13 sync + 4 front-end/schema contract), JS syntax
  checks pass on all pages, all pages serve HTTP 200 locally.

## 2026-12-17 — Sample data + cashier-sync setup from the UI

Problem: a fresh cafe opening the platform saw
«لا توجد بيانات استهلاك بعد — اربط الكاشير بـ cashier_sync.py» and an empty
dashboard, with no in-app way to set the cashier link up.

### Sample (demo) data
- New `demo.js` holds built-in sample data in the exact shape of the
  `cafe_insights()` / `merchant_demand()` RPCs (espresso beans, milk, sugar,
  paper cups, vanilla syrup), plus a demo menu (Latte/Cappuccino recipes).
- Cafe dashboard (`caffe.html`): when there is no real consumption data yet,
  the smart-suggestions table and coverage chart show the sample rows,
  clearly labelled «بيانات تجريبية» in a banner. Demo rows are read-only:
  on-hand editing and add-to-cart are disabled, and "add all suggestions"
  still only uses real rows.
- Supplier dashboard (`merchant.html`): same idea for the demand forecast
  when no cafe has real usage yet.
- Demo data is **client-side only** — it is never written to Supabase, so no
  fake rows pollute live data, and it works before the new `schema.sql` is
  applied. Real data replaces it automatically; it can also be hidden with
  the banner button (choice remembered in `localStorage`).

### Cashier-sync setup in the UI
- New **ربط الكاشير (kargo sync)** section on the cafe dashboard:
  - Connection status (connected / not connected yet) and last sync date
    (latest `inventory_logs.log_date`).
  - Cafe ID shown with a copy button (this is the `<cafe_uuid>` argument
    for `cashier_sync.py`).
  - Cashier/branch name and sales export folder fields, saved locally.
  - Generate a sync key (local pairing identifier — not a Supabase
    credential; it grants no access by itself).
  - One-click downloads: a ready `.env` config (with a placeholder for
    `SUPABASE_SERVICE_KEY`, to be filled in on the sync machine only) and a
    14-day `sample_sales.csv` ending today, so it lands inside the
    insights window when synced for real.
  - The exact commands to run, filled in with the cafe's ID and folder.
  - CSV preview: pick a cashier sales file to validate its columns and see
    per-item totals before connecting (file is not uploaded or saved).
  - "عرض البيانات التجريبية" button to turn the sample data back on.

### Docs
- `README.md`: full local-run instructions — prerequisites (browser,
  Python 3.10+, Git; no Node/build step), serving the front-end with
  `python -m http.server 8000`, installing connector deps
  (`supabase`, `python-dotenv` from `requirements.txt`), `.env` setup,
  sample/continuous sync commands, and how to run the tests.

### Still manual (unchanged)
- Rotate the Supabase service key (exposed in git history on 2026-12-10).
- Back up the live project and apply the root `schema.sql`, then smoke-test
  cafe/supplier accounts — real sync data needs `apply_consumption`,
  `cafe_insights`, `inventory_logs`, etc. from that schema.
- `SUPABASE_SERVICE_KEY` must be pasted into the downloaded `.env` on the
  cashier machine only; it is never entered in the web UI.

## 2026-12-17 — Audit fixes (functions, Python sync, UI edge cases)

Full-project audit after the sample-data merge. Schema/front-end references
were consistent; these were the real gaps, now fixed:

### Database (`schema.sql` — re-run it in Supabase SQL Editor to apply)
- `place_orders`: entries for the same merchant are merged before ordering.
  Before, a duplicate merchant entry reused the idempotency key, returned
  the first order, and silently dropped its items.
- Menu item names are unique per cafe (case/space-insensitive unique index);
  existing duplicates are merged first, recipes moved to the kept item and
  summed, so cashier name-matching cannot hit the wrong recipe.
- `apply_consumption` aggregates duplicate materials in the payload instead
  of the last line overwriting earlier ones (under-logging/under-deducting),
  and validates every raw line first.
- Products can no longer be deleted through the API (policy + grant): a
  delete cascaded into recipes, inventory logs and cafe stock. Delist by
  setting stock to 0; hard deletes are a service-role task.

### Cashier sync (`cashier_sync.py`)
- `KARGO_CAFE_ID` / `KARGO_EXPORT_FOLDER` from the downloaded `.env` are now
  actually used (`python cashier_sync.py sales.csv` is enough; a CLI cafe_id
  overrides). `KARGO_SYNC_KEY` is documented everywhere as a local pairing
  identifier, not a credential.
- Exit code is non-zero when nothing synced (no menu items, empty recipes,
  no matching sales) instead of a silent "success".
- Database calls retry with exponential backoff; `--watch` gives up on an
  unchanged failing file after 5 attempts instead of retrying forever, and
  Ctrl+C stops cleanly without a traceback.
- CSV headers with spaces/case are normalised; future dates and absurd
  quantities are rejected; recipe queries are chunked; new `--dry-run`.
- Tests expanded 5 → 13 (spaced headers, future/huge rows, nothing-synced,
  dry-run, RPC retries, watch cap, env args).

### Front-end
- Password recovery works: the reset link now opens a new-password form
  (`PASSWORD_RECOVERY` handling in `login.html`) instead of landing on the
  login form with no way to set a password.
- `requireAuth` no longer leaves a blank hidden page on network failure —
  it shows a retry screen; a missing profile still signs out to login.
- Cafe "total spend" KPI excludes cancelled orders; admin KPIs use exact
  count queries, order value excludes cancelled, and a note discloses that
  value/top-products come from the latest 200 orders / 2000 item lines.
- Demo mode: "add all suggestions" is disabled instead of silently doing
  nothing. CSV preview parses quoted commas and rejects negative/absurd
  quantities. `index.html` language read is guarded and no longer promises
  a supplier map that does not exist.

### Still manual (unchanged)
- Rotate the Supabase service key (exposed in git history on 2026-12-10)
  and purge it from history.
- Back up, re-run the root `schema.sql` on the live project (needed for
  the database fixes above), then smoke-test cafe/supplier accounts.
- Add `.github/workflows/ci.yml` yourself if CI is wanted (the Muse
  GitHub App cannot push workflow files).

## Agency follow-through (PR #42)
- Privacy/terms pages (bilingual, placeholder entity/contact marked for edit), footer links.
- Trial/subscription ended state shown in UI when ends_at passes (UI only, no schema).
- Cafe invite-supplier link copy button; local-only funnel counters (never sent).
- docs/security-schema-fixes-plan.md: ready-to-approve plan, not applied.
