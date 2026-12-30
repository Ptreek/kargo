"""Contract checks: front-end RPC/table references exist in schema.sql,
and demo rows carry the fields the dashboards render."""
import pathlib, re, unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent

class ContractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema = (ROOT / "schema.sql").read_text(encoding="utf-8")
        cls.pages = {n: (ROOT / n).read_text(encoding="utf-8")
                     for n in ("caffe.html", "merchant.html", "admin.html", "login.html", "index.html")}
        cls.demo = (ROOT / "demo.js").read_text(encoding="utf-8")

    def test_every_rpc_exists_in_schema(self):
        rpcs = set()
        for html in self.pages.values():
            rpcs |= set(re.findall(r"\.rpc\('([a-z_]+)'", html))
        self.assertTrue(rpcs)
        # Applied-live additions recorded outside the base schema
        # (cashier sync tokens) count too.
        extra = (ROOT / "supabase" / "proposed_cashier_tokens.sql").read_text(
            encoding="utf-8")
        for rpc in rpcs:
            self.assertTrue(f"function {rpc}(" in self.schema
                            or f"function public.{rpc}(" in self.schema
                            or f"function public.{rpc}(" in extra, rpc)

    def test_analysis_features_present(self):
        cafe, merch = self.pages["caffe.html"], self.pages["merchant.html"]
        for token in ("consumption_daily", "cafe_insights", "dlrep", "win",
                      "menu_items').update", "menu_items').delete",
                      "recipe_ingredients').upsert", "recipe_ingredients').update"):
            self.assertIn(token, cafe, token)
        for token in ("merchant_demand", "low_stock_cafes", "top", "unit"):
            self.assertIn(token, merch, token)
        for fn in ("cafe_insights(p_days", "consumption_daily(p_days",
                   "merchant_demand(p_days"):
            self.assertIn(fn, self.schema, fn)

    def test_demo_rows_have_analysis_fields(self):
        for field in ("avg_daily", "days_cover", "suggested_qty", "total_used",
                      "low_stock", "unit", "cafe_daily", "low_stock_cafes",
                      "trend_pct", "daily"):
            self.assertIn(field, self.demo, field)

    def test_pwa_shell_is_installable_and_safe(self):
        import json
        manifest = json.loads((ROOT / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["display"], "standalone")
        self.assertTrue(manifest["icons"])
        for icon in manifest["icons"]:
            self.assertTrue((ROOT / icon["src"]).exists(), icon["src"])
            if icon["type"] == "image/png":
                self.assertEqual((ROOT / icon["src"]).read_bytes()[:8],
                                 b"\x89PNG\r\n\x1a\n", icon["src"])
        for name, html in self.pages.items():
            self.assertIn('rel="manifest"', html, name)
        sw = (ROOT / "sw.js").read_text(encoding="utf-8")
        # API/CDN traffic must never be cached: same-origin GET only.
        self.assertIn("url.origin !== self.location.origin", sw)
        self.assertIn("request.method !== 'GET'", sw)
        self.assertIn("offline.html", sw)
        self.assertTrue((ROOT / "offline.html").exists())
        ui = (ROOT / "ui.js").read_text(encoding="utf-8")
        self.assertIn("serviceWorker.register('sw.js')", ui)

    def test_cart_draft_persistence_contract(self):
        cafe = self.pages["caffe.html"]
        # Per-account draft key, restore only after catalog load, clamp to
        # current stock, 7-day expiry, bilingual restore notice.
        for token in ("kargo_cafe_cart_'+uid", "function restoreCart()",
                      "function saveCart()", "function clampCart()",
                      "7*86400000", "cart_restored", "cart_adjusted",
                      "if(cartReady){clampCart();saveCart()}else restoreCart()"):
            self.assertIn(token, cafe, token)
        self.assertEqual(cafe.count("cart_restored:"), 2)  # ar + en

    def test_no_workflows_or_secrets(self):
        self.assertFalse((ROOT / ".github" / "workflows").exists())
        for name, html in self.pages.items():
            self.assertNotIn("service_role", html, name)

if __name__ == "__main__":
    unittest.main()

def read(n):
    return (ROOT/n).read_text(encoding="utf-8")

class NightRound1(unittest.TestCase):
    def test_admin_status_predicate(self):
        s = read("admin.html")
        self.assertIn(".eq('status',o.status).select('id')", s)
    def test_subsave_preserves_starts_at(self):
        s = read("admin.html")
        self.assertIn("if(!existing)rec.starts_at", s)
    def test_signup_links_open_signup_mode(self):
        self.assertIn("login.html?mode=signup&plan=trial&role=merchant", read("index.html"))
        self.assertIn("mode')==='signup'", read("login.html"))
    def test_single_password_eye_no_native_reveal(self):
        login = read("login.html")
        self.assertEqual(login.count('type="password"'), 1)
        self.assertEqual(login.count('class="pw-toggle"'), 1)
        self.assertIn(".pw-wrap{position:relative;display:block;direction:ltr}", login)
        self.assertIn("input::-ms-reveal", login)
        self.assertIn("input::-ms-clear{display:none}", login)
        self.assertIn(".pw-toggle{position:absolute;right:4px", login)
        self.assertIn("padding-right:52px", login)

    def test_password_length_not_on_login(self):
        self.assertIn("if(signup&&password.length<8)", read("login.html"))

class NightRound2(unittest.TestCase):
    def test_demo_never_alerts_merchant(self):
        s = read("merchant.html")
        self.assertIn("const rows=dem,out=[]", s)
        self.assertIn("$('k5').textContent=dem.reduce", s)
    def test_cairo_day_key(self):
        self.assertIn("Africa/Cairo", read("ui.js"))
        self.assertIn("kargoDayKey(o.created_at)", read("admin.html"))
    def test_add_stock_validates_qty(self):
        self.assertIn("qty<1", read("merchant.html"))

class NightRound3(unittest.TestCase):
    def test_partial_renders(self):
        self.assertIn("$('oq').addEventListener('input',renderOrders)", read("merchant.html"))
        self.assertIn("_partial", read("admin.html"))
    def test_filtered_order_csv(self):
        self.assertIn("...visibleOrders().map", read("merchant.html"))
        self.assertIn("...visibleOrders().map", read("admin.html"))
    def test_admin_auto_refresh_guarded(self):
        s = read("admin.html")
        self.assertIn("setInterval", s)
        self.assertIn("INPUT|TEXTAREA|SELECT", s)
        self.assertIn("kargoOnReturn(refreshAdmin)", s)
        self.assertIn("kargoTyping()", s)

class NightRound4(unittest.TestCase):
    def test_partial_load_failures_surface(self):
        s = read("merchant.html")
        self.assertIn("else{secErr.prod=true;toast(kargoErr(r2.error),true)}", s)
        self.assertIn("else toast(kargoErr(r.error),true)", s)
    def test_edit_does_not_clobber_stock(self):
        self.assertIn("delete patch.stock", read("merchant.html"))

class NightRound5(unittest.TestCase):
    def test_landing_numbers_from_plan(self):
        # Dynamic plan numbers render live; no dash placeholders and
        # honest no-number fallback copy until values arrive.
        s = read("index.html")
        self.assertIn("p.trialDays", s)
        self.assertIn("p.trialPrice", s)
        self.assertNotIn("مجان", s)
        self.assertIn("Cairo:wght@600;700;800;900", s)
        self.assertIn('id="trialDays">خطة بداية<', s)
        self.assertIn('id="planPrice">اشتراك شهري بسيط<', s)
        self.assertNotIn(">—<", s)
        # CSP must allow the exact Supabase host or guests never load plans.
        self.assertIn(
            "connect-src 'self' https://nsvrjmnhbwrnblzwfdlk.supabase.co", s)

class NightRound6(unittest.TestCase):
    def test_truncated_tables_disclose_counts(self):
        self.assertIn("countRow(ob,Math.min(list.length,100)", read("admin.html"))

class NightRound7(unittest.TestCase):
    def test_stock_edit_validates(self):
        s = read("caffe.html")
        self.assertIn("bad_stock", s)
        self.assertNotIn("Math.max(0,parseFloat(oh.value)||0)", s)
    def test_forecast_chart_empty_history(self):
        self.assertIn("Math.max(hist.length-1,0)", read("caffe.html"))

class NightRound8(unittest.TestCase):
    def test_cafe_partial_renders(self):
        s = read("caffe.html")
        self.assertIn("$('catq').oninput=()=>renderCatalog()", s)
        self.assertIn("delete cart[p.id];renderCatalog()", s)

class NightRound9(unittest.TestCase):
    def test_own_subscription_status_shown(self):
        self.assertIn("kargoMySub", read("ui.js"))
        self.assertIn("kargoSubLabel(mySub)", read("merchant.html"))
        self.assertIn("kargoSubLabel(window.__mySub)", read("caffe.html"))

class NightRound10(unittest.TestCase):
    def test_toast_aria_live_and_search_shortcut(self):
        self.assertIn('aria-live="polite"', read("caffe.html"))
        self.assertIn("input[type=\"search\"]", read("ui.js"))

class NightRound11(unittest.TestCase):
    def test_cafe_cancel_confirms(self):
        self.assertIn("confirm(t('cancel_q')", read("caffe.html"))

class CafeAuditFixes(unittest.TestCase):
    def test_no_false_empty_before_first_load(self):
        s = read("caffe.html")
        self.assertGreaterEqual(s.count("!loaded?t('loading')"), 6)

    def test_hidden_suggestion_not_silently_lost(self):
        s = read("caffe.html")
        self.assertIn("cat.some(p=>p.id===r.product_id)", s)
        self.assertIn("unavail_skip", s)

    def test_forecast_series_ends_today_cairo(self):
        s = read("caffe.html")
        self.assertIn("timeZone:'Africa/Cairo'", s)
        self.assertIn("today>lastRow?today:lastRow", s)

    def test_local_settings_scoped_per_account(self):
        s = read("caffe.html")
        for key in ("kargo_cafe_settings_'+uid", "kargo_cafe_min_'+uid",
                    "kargo_cafe_expiry_'+uid", "kargo_cafe_order_status_'+uid"):
            self.assertIn(key, s, key)
        self.assertNotIn("$j(MIN_KEY,", s)
        self.assertIn("loadSetup(uid)", s)
        self.assertIn("setupKey(accountId)", read("demo.js"))

    def test_params_have_upper_bounds(self):
        s = read("caffe.html")
        for token in ("clampN($('coverd').value,7,0,60)",
                      "clampN($('leadd').value,2,0,30)",
                      "clampN($('safety').value,20,0,200)"):
            self.assertIn(token, s, token)

class CssAuditFixes(unittest.TestCase):
    def test_disabled_text_not_faded_by_opacity(self):
        self.assertNotIn("opacity:.5", read("app.css"))
        self.assertNotIn("#go:disabled{opacity:.", read("login.html"))
        self.assertIn("opacity:1;background:var(--surface-2);color:var(--muted)",
                      read("app.css"))

    def test_offline_bar_does_not_cover_header(self):
        css, ui = read("shared.css"), read("ui.js")
        self.assertIn(".offline-bar{position:sticky", css)
        self.assertNotIn(".offline-bar{position:fixed", css)
        self.assertIn("document.body.prepend(bar)", ui)
        self.assertIn("body:has(.offline-bar) .top{top:var(--offline-h", css)

    def test_header_stays_sticky_full_page(self):
        # Header markup sits in #shell; without display:contents the
        # sticky header is trapped in that short wrapper and scrolls
        # away. Landing nav is sticky too.
        css, idx = read("app.css"), read("index.html")
        self.assertIn("#shell{display:contents}", css)
        self.assertIn(".top{position:sticky;top:0;z-index:20", css)
        self.assertIn("min-height:64px", css)
        self.assertIn("nav{position:sticky;top:0;z-index:20", idx)
        self.assertIn("kargo-shell-v71", read("sw.js"))

    def test_print_forces_light_tokens(self):
        css = read("shared.css")
        print_block = css[css.index("@media print{"):]
        self.assertIn(":root[data-theme]{color-scheme:light", print_block)
        self.assertIn("--text:#12212F", print_block)
        self.assertIn(".offline-bar{display:none!important}", print_block)

class CashierTokenUi(unittest.TestCase):
    """The cafe dashboard issues the real per-cafe sync token (live RPCs),
    shows it once, and never persists it in the browser."""

    def test_rotate_revoke_wired_with_guards(self):
        s = read("caffe.html")
        self.assertIn("sb.rpc('rotate_sync_token',{p_cafe:null})", s)
        self.assertIn("sb.rpc('revoke_sync_token',{p_cafe:null})", s)
        # Confirm before both destructive actions, double-submit guard,
        # and a malformed token response is never shown as a credential.
        self.assertIn("confirm(t('sync_rotate_q'))", s)
        self.assertIn("confirm(t('sync_revoke_q'))", s)
        self.assertIn("if(tokenBusy)return", s)
        self.assertIn("data.startsWith('kargo_sync_')", s)
        for key in ("sync_token_hint", "sync_rotate_q", "sync_revoke_q",
                    "sync_token_done", "sync_revoked"):
            self.assertEqual(s.count(key + ":"), 2, key)  # ar + en

    def test_token_never_persisted_locally(self):
        s = read("caffe.html")
        self.assertNotIn("synckey", s)
        self.assertNotIn("newSyncKey()", s)
        self.assertIn("saveSetup(uid,{key:''})", s)  # legacy key dropped
        self.assertNotIn("saveSetup(uid,{key:", s.replace(
            "saveSetup(uid,{key:''})", ""))

    def test_env_download_is_token_first_no_service_key(self):
        d = read("demo.js")
        self.assertIn('"KARGO_SYNC_TOKEN=" + (token ||', d)
        self.assertIn('"SUPABASE_ANON_KEY="', d)
        self.assertNotIn("SUPABASE_SERVICE_KEY=<paste", d)
        self.assertNotIn('"KARGO_SYNC_KEY="', d)
        env = read(".env.example")
        self.assertIn("KARGO_SYNC_TOKEN=", env)
        self.assertIn("SUPABASE_ANON_KEY=", env)
        self.assertNotIn("\nSUPABASE_SERVICE_KEY=", env)

class MerchantVisibilityToggle(unittest.TestCase):
    """Hide/Show must survive double clicks and stale screens: in the
    pre-schema fallback a repeat Show used to write stock=0 over the
    quantity it had just restored (the remembered value is deleted on
    success, so the second click read prev=0)."""

    def test_toggle_busy_guarded_and_predicated(self):
        s = read("merchant.html")
        self.assertIn("tg.onclick=()=>kargoBusy(tg,()=>toggleActive(p,act))", s)
        # is_active path only flips from the rendered state.
        self.assertIn(".eq('id',p.id).eq('is_active',act).select('id')", s)
        # Fallback hide zeroes only the exact remembered stock, and
        # fallback show restores only into a still-zero stock.
        self.assertIn(".eq('id',p.id).eq('stock',p.stock).select('id')", s)
        self.assertIn(".eq('id',p.id).eq('stock',0).select('id')", s)
        # The remembered quantity is forgotten only after a confirmed
        # restore, so a failed/stale Show can be retried.
        show = s[s.index("const prev=hidden[p.id]"):]
        self.assertLess(show.index("if(!upd||!upd.length)"),
                        show.index("delete hidden[p.id]"))

class LandingShareMetadata(unittest.TestCase):
    """Link previews (WhatsApp/Facebook/search) need absolute URLs:
    a relative og:image is ignored by scrapers, so shared links showed
    no image, and without canonical/og:url the official domain was
    not declared as the page's identity."""

    def test_absolute_share_and_canonical_urls(self):
        s = read("index.html")
        self.assertIn(
            '<meta property="og:image" '
            'content="https://kargo.software/logo.svg">', s)
        self.assertIn(
            '<meta name="twitter:image" '
            'content="https://kargo.software/logo.svg">', s)
        self.assertIn(
            '<meta property="og:url" content="https://kargo.software/">', s)
        self.assertIn(
            '<link rel="canonical" href="https://kargo.software/">', s)
        self.assertNotIn('content="logo.svg"', s)

class AgencyTeamRound(unittest.TestCase):
    """Multi-division audit fixes: checkout idempotency survives reload,
    checkout modal focus management, labelled qty controls, localized
    money, Arabic landing meta, no service-key setup guidance."""

    def test_checkout_key_persisted_with_fingerprint(self):
        s = read("caffe.html")
        self.assertIn("checkout_key:checkoutKey||null", s)
        self.assertIn("draft.checkout_fp===cartFingerprint()", s)
        # Key is saved before the RPC, not after a successful response.
        self.assertLess(s.index("saveCart(); // persist key"),
                        s.index("sb.rpc('place_orders'"))

    def test_modal_and_qty_accessibility(self):
        s = read("caffe.html")
        self.assertIn("reviewReturnFocus=document.activeElement", s)
        self.assertIn("e.key==='Escape'", s)
        self.assertIn("aria-label',(L==='ar'?'زود ':'Increase ')", s)
        self.assertIn("n.setAttribute('aria-live','polite')", s)

    def test_money_localized_and_landing_meta_arabic(self):
        self.assertIn("const money=n=>egp(n)+(L==='ar'?' ج.م':' EGP')",
                      read("ui.js"))
        idx = read("index.html")
        self.assertIn('<meta property="og:locale" content="ar_EG">', idx)
        self.assertNotIn("Kargo connects cafes with suppliers", idx)
        self.assertIn("<main>", idx)

    def test_no_service_key_setup_guidance(self):
        self.assertNotIn("املأ SUPABASE_SERVICE_KEY", read("caffe.html"))
        self.assertNotIn("fill in `SUPABASE_SERVICE_KEY`", read("README.md"))


class ChartVisualsContract(unittest.TestCase):
    """Chart polish: gradients, rounded bars, honest empty states,
    reduced motion, shared options for forecast chart."""

    def test_shared_chart_styling(self):
        s = read("ui.js")
        for needle in ("kargoGradient", "kargoChartOptions",
                       "prefers-reduced-motion", "borderRadius:type==='bar'",
                       "beginAtZero:true", "لا توجد بيانات لعرضها بعد",
                       "بيانات قليلة لسه"):
            self.assertIn(needle, s)

    def test_forecast_chart_uses_shared_options(self):
        s = read("caffe.html")
        self.assertIn("kargoChartOptions(tok)", s)
        self.assertIn("usePointStyle:true", s)


class LivePlansContract(unittest.TestCase):
    """Admin plan edits must reflect outside admin."""

    def test_live_plan_loader(self):
        s = read("ui.js")
        for needle in ("kargoLoadPlans", "kargoApplyPlans",
                       "subscription_plans", "kargo-plan-updated",
                       "commission_pct", "cache:'no-store'",
                       "removeItem('kargo_plan_live')", "proDays"):
            self.assertIn(needle, s)
        # No hardcoded/stale plan numbers may mask a live admin edit.
        self.assertNotIn("price:1000", s)
        self.assertNotIn("trialDays:14", s)
        self.assertNotIn("setItem('kargo_plan_live'", s)
        self.assertNotIn("getItem('kargo_plan_live'", s)
        # Pro duration must not override the trial row's trial length.
        self.assertNotIn("P.trialDays=Number(pro.trial_days)", s)
        # PostgREST rejects unknown query params (cache-bust breaks it).
        self.assertNotIn("is_active=eq.true&_=", s)
        idx = read("index.html")
        self.assertNotIn('<span id="trialDays">14</span>', idx)
        self.assertNotIn('<span id="planPrice">1,000</span>', idx)
        self.assertNotIn("14 يوم مجانًا", idx)
        self.assertNotIn("14-day trial", idx)

    def test_pages_rerender_on_plan_update(self):
        # Landing rerenders dynamic values on live plan updates and
        # keeps no-number fallback copy (never a dash placeholder).
        idx = read("index.html")
        self.assertIn("kargo-plan-updated", idx)
        self.assertIn('id="trialDays">خطة بداية<', idx)
        self.assertIn('id="planPrice">اشتراك شهري بسيط<', idx)
        self.assertNotIn(">—<", idx)
        for page in ("login.html", "caffe.html", "merchant.html"):
            self.assertIn("kargo-plan-updated", read(page), page)
        self.assertIn("kargoLoadPlans", read("admin.html"))

    def test_sidebar_navigation(self):
        js = read("sidebar.js")
        for needle in ("dashlayout", "dashside", "sidelink", "hashchange",
                       "kargoShowSection", "overview",
                       "sideicon", "sideburger", "fa-bars", "sidebackdrop",
                       "kargo_sidebar_collapsed"):
            self.assertIn(needle, js)
        css = read("app.css")
        for needle in (".dashlayout", ".dashside", ".sidelink.active",
                       ".dashpane[hidden]", "@media(max-width:900px)",
                       ".sideicon", ".dashlayout.collapsed", "100dvh",
                       "border-radius:999px", "background:var(--surface-2)",
                       ".sidebackdrop", ".dashside.open",
                       "transition:width", ".dashlayout.collapsed .dashside{width:72px}",
                       ".sideburger", "calc(100dvh - 64px)",
                       "overflow-x:clip", ".dashcontent{flex:1;min-width:0"):
            self.assertIn(needle, css)
        for page in ("caffe.html", "merchant.html", "admin.html"):
            self.assertIn("sidebar.js", read(page), page)
            self.assertIn("overview:", read(page), page)
        self.assertIn("sidebar.js", read("sw.js"))
        self.assertNotIn("sidehead", js)
        self.assertNotIn("logo.svg", js)

    def test_round3_single_dynamic_source_no_swap(self):
        # One live source on landing/terms/signup; values pending
        # (invisible, reserved) until ready: no visible text swap,
        # no hardcoded trial/price anywhere guest-facing.
        for page in ("index.html", "login.html", "terms.html"):
            s = read(page)
            self.assertIn('<script src="theme.js"></script><script src="ui.js?v=', s, page)
            for stale in ("14 يوم", "1,000 جنيه", "14 days, then", "per establishment"):
                self.assertNotIn(stale, s, page)
        idx = read("index.html")
        self.assertIn('class="price plan-pending" id="trialPrice"', idx)
        self.assertIn('class="price plan-pending" id="proPrice"', idx)
        self.assertNotIn('[data-i="start"]', idx)  # hero CTA never swaps
        terms = read("terms.html")
        self.assertIn("data-plan-sentence", terms)
        self.assertIn("kargo-plan-updated", terms)
        login = read("login.html")
        self.assertIn('id="consent"', login)
        self.assertIn("bad_consent", login)
        self.assertIn("terms.html", login)
        self.assertIn("privacy.html", login)
        self.assertIn("syncUrl", login)  # trial link survives refresh
        self.assertIn("location.pathname+location.search", login)
        self.assertIn("kargo-plan-failed", read("ui.js"))
        self.assertIn(".plan-pending{visibility:hidden}", read("shared.css"))
        self.assertIn("supplier:'merchant'", login)
        self.assertIn("basic:'trial'", login)
        self.assertIn("heroTrialNote", idx)
        # Round 3 re-review: no fin/FAQ numeric swap, trial links
        # carry plan+role, /trial redirects to signup, assets busted.
        self.assertNotIn('[data-i="fin_s"]', idx)
        self.assertNotIn('[data-i="a1"]', idx)
        self.assertIn("login.html?mode=signup&plan=trial&role=cafe", idx)
        self.assertIn("login.html?mode=signup&plan=trial&role=merchant", idx)
        self.assertNotIn('href="login.html?mode=signup"', idx)
        self.assertIn("shared.css?v=29", idx)
        trial = read("trial.html")
        self.assertIn("login.html?mode=signup&plan=trial&role=cafe", trial)
        self.assertIn("plan','trial'", login)
        # Miles PR73 claims: hero note never swaps to dynamic text,
        # role=supplier is asserted early + in apply() until manual
        # change, plan=basic shows a visibly selected trial plan
        # (not only the reaffirm note), /trial forwards role/plan.
        # PR75/PR76: hero is specific from live values fetched
        # before first paint; pending slots stay hidden, so generic
        # copy never swaps to numbers in view.
        self.assertIn("heroStart", idx)
        self.assertIn("XMLHttpRequest", read("ui.js"))
        self.assertNotIn("mock_inputs", idx)
        self.assertNotIn("basic =", login)
        self.assertIn("in_stock", idx)
        self.assertIn("in_lead", idx)
        self.assertIn("السبت 7", idx)
        self.assertIn("Current stock: 6 kg", idx)
        self.assertIn("if(_normRole)$('role').value=_normRole;\nlet signup", login)
        self.assertIn("_roleManual", login)
        self.assertIn('id="planChoice"', login)
        self.assertIn('data-plan="trial"', login)
        self.assertIn('aria-pressed="true"', login)
        self.assertIn("supplier:'merchant'", trial)
        self.assertIn("basic:'trial'", trial)
        self.assertNotIn('http-equiv="refresh"', trial)

    def test_public_plans_applied_live(self):
        s = read("supabase/proposed_public_plans.sql")
        self.assertIn("APPLIED TO LIVE", s)
        self.assertIn("plans_select_public", s)

class BreadfastStyleLanding(unittest.TestCase):
    def test_landing_structure_and_honest_claims(self):
        s = read("index.html")
        order = [s.index(f'id="{i}"') for i in
                 ("categories", "benefits", "audiences", "how", "pricing", "faq")]
        self.assertEqual(order, sorted(order))
        self.assertIn("كل احتياجات التوريد في مكان واحد", s)
        self.assertIn("All your supply needs in one place", s)
        self.assertIn("مش رسائل WhatsApp تلقائية", s)
        self.assertIn("مش بوابة دفع", s)
        self.assertIn("خطوة إعداد اختيارية", s)
        self.assertIn("kargo-shell-v71", read("sw.js"))


class BrandDNA(unittest.TestCase):
    """Brand DNA motifs are visible system-wide, not only in posts."""
    def test_octopus_mascot_asset(self):
        svg = read("octopus.svg")
        self.assertIn("#163A8A", svg)  # navy, matches logo gradient
        self.assertIn("#00AEEF", svg)  # cyan, matches logo gradient
        self.assertIn("four arms", svg)
        self.assertIn("./octopus.svg", read("sw.js"))

    def test_motifs_in_shared_and_app_css(self):
        css, app = read("shared.css"), read("app.css")
        for frag in (".brand-calm", ".nile-wave", ".dotted-route",
                     ".route-dots", ".number-card", ".octopus",
                     ".brand-strip", ".onboard-brand"):
            self.assertIn(frag, css)
        # KPI = one-number card; empty states carry the mascot.
        self.assertIn(".kpi::before", app)
        self.assertIn('url("octopus.svg")', app)
        self.assertIn(".notify-empty", app)

    def test_personality_copy_ar_en_on_surfaces(self):
        for page in ("index.html", "login.html", "caffe.html", "merchant.html"):
            s = read(page)
            self.assertIn("حاسبها بهدوء", s, page)
            self.assertIn("Calmly calculated", s, page)
            self.assertIn('src="octopus.svg"', s, page)
            self.assertIn("dotted-route", s, page)
        idx = read("index.html")
        self.assertIn("اطلب على قد استهلاكك، مش على قد خوفك", idx)
        self.assertIn("Order to your usage, not your fear", idx)
        self.assertIn("number-card", idx)
        self.assertIn("طلبات الكافيهات، مرتبة وواضحة", read("merchant.html"))
        # No fleet implication, no guaranteed prediction, no free claim
        # introduced by the brand copy.
        for bad in ("كان عارف قبلها", "حاسب وراك"):
            self.assertNotIn(bad, idx)


class RtlMirroring(unittest.TestCase):
    def test_audience_section_not_mirrored(self):
        # shared.css mirrors .flip icons in RTL; the layout class must not collide.
        s = read("index.html")
        self.assertIn('class="alt alt-reverse"', s)
        self.assertNotIn('class="alt flip"', s)
    def test_preset_chat_reaches_server_and_reopen_notifies(self):
        ui = pathlib.Path("ui.js").read_text(encoding="utf-8")
        fn = pathlib.Path("supabase/functions/support-chat/index.ts").read_text(encoding="utf-8")
        assert "sendDirect" in ui and "functions/v1/support-chat" in ui
        assert "needsNotify" in fn and 't.status==="closed"' in fn

class ChatLangSwitch(unittest.TestCase):
    def test_preset_history_rerenders_on_language_switch(self):
        ui = pathlib.Path("ui.js").read_text(encoding="utf-8")
        # preset exchanges are tagged and paint() re-renders them in the
        # new language; free-text user messages are never tagged/touched
        assert "dataset.presetMe" in ui and "dataset.presetBot" in ui
        assert "[data-preset-me]" in ui and "[data-preset-bot]" in ui
        assert "PRESETS[ar()?'ar':'en']" in ui


class PreviewLinkBilingual(unittest.TestCase):
    def test_login_preview_link_translates_and_is_tappable(self):
        s = read("login.html")
        # The preview link must go through the same data-i dictionary as
        # every other login string, in both languages (it was Arabic-only).
        self.assertIn('href="preview.html" data-i="preview_link"', s)
        self.assertIn('preview_link:"معاينة تجريبية للأدوار من غير حساب"', s)
        self.assertIn('preview_link:"Try the role preview', s)
        # 44px touch target + visible keyboard focus, no inline style.
        self.assertIn(".preview-link{display:inline-flex;align-items:center;min-height:44px", s)
        self.assertIn(".preview-link:focus-visible", s)


class MerchantLoadState(unittest.TestCase):
    def test_failed_load_never_reads_as_empty(self):
        s = read("merchant.html")
        # Same loading/error pattern the cafe page already uses: a failed
        # fetch must not render as "no orders / add your first product".
        self.assertIn("const secErr={ord:false,prod:false}", s)
        self.assertIn("!loaded?t('loading'):secErr.ord?t('loaderr'):t('noo')", s)
        self.assertIn("!loaded?t('loading'):secErr.prod?t('loaderr'):t('nop')", s)
        self.assertIn("loading:'جارٍ التحميل…'", s)
        self.assertIn("loading:'Loading…'", s)
        self.assertIn('id="refresh" type="button" data-i="refresh"', s)
        self.assertIn("$('refresh').onclick=()=>load()", s)
        # Buttons must recover after an error/offline throw, not stay dead.
        self.assertIn("b.onclick=()=>kargoBusy(b,async()=>{let q=sb.from('notifications')", s)
        self.assertIn("kargoBusy(b,async()=>{const{error}=await sb.rpc('add_stock'", s)
        self.assertIn("b.setAttribute('aria-label',t('rs')+' — '+pname(p))", s)
