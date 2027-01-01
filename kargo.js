// Shared Supabase client + auth guard. Load AFTER the supabase-js CDN script.
// Only the publishable key lives here; security comes from Row Level Security (root schema.sql).
const SUPABASE_URL = "https://nsvrjmnhbwrnblzwfdlk.supabase.co";
const SUPABASE_KEY = "sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM";
if (typeof supabase === "undefined") {
  // CDN failed (offline reload): show a clear retry screen instead of
  // a rendered-but-dead dashboard.
  document.addEventListener("DOMContentLoaded", () => authErrorScreen());
  throw new Error("supabase-js failed to load");
}
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const HOME = { cafe: "caffe.html", merchant: "merchant.html", admin: "admin.html" };

// Egyptian mobile numbers only. Stored canonically as +201xxxxxxxxx.
// Accepts 01..., +201..., 00201..., spaces/dashes and Arabic-Indic digits.
function normalizeEgyptianPhone(value) {
  let v = String(value || "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[\s().-]/g, "");
  if (v.startsWith("0020")) v = "+20" + v.slice(4);
  else if (/^01[0125]\d{8}$/.test(v)) v = "+20" + v.slice(1);
  else if (/^201[0125]\d{8}$/.test(v)) v = "+" + v;
  return /^\+201[0125]\d{8}$/.test(v) ? v : null;
}
window.normalizeEgyptianPhone = normalizeEgyptianPhone;

function kargoLangAr() {
  try { return (localStorage.getItem("kargo_lang") || "ar") === "ar"; }
  catch (e) { return true; }
}

// Blocking completion for existing accounts, and the same dialog for later
// edits. The number is saved only through set_my_phone(), which updates the
// signed-in user's own profile row; it is never rendered for other users.
function phoneDialog(profile, required) {
  return new Promise((resolve) => {
    const ar = kargoLangAr();
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.style.cssText = "position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:18px;background:rgba(4,18,32,.62)";
    const box = document.createElement("form");
    box.style.cssText = "width:min(430px,100%);background:var(--surface,#fff);color:var(--text,#10233b);border-radius:18px;padding:26px;box-shadow:0 24px 70px rgba(0,0,0,.28);font-family:Cairo,system-ui,sans-serif";
    const title = document.createElement("h2");
    title.textContent = required
      ? (ar ? "كمّل رقم تليفونك" : "Add your phone number")
      : (ar ? "رقم التليفون" : "Phone number");
    const hint = document.createElement("p");
    hint.textContent = ar
      ? "هنستخدم الرقم للتواصل بخصوص الحساب والتشغيل والدعم. الرقم بيظهر للإدارة بس، ومش بيظهر للعامة أو الكافيهات أو المورّدين."
      : "We use this number for account, operations and support contact. It is visible to admins only, not to the public, cafes or suppliers.";
    const label = document.createElement("label");
    label.textContent = ar ? "رقم موبايل مصري" : "Egyptian mobile number";
    label.style.cssText = "display:grid;gap:8px;font-weight:700";
    const input = document.createElement("input");
    input.type = "tel"; input.name = "phone"; input.required = true;
    input.autocomplete = "tel"; input.inputMode = "tel"; input.dir = "ltr";
    input.placeholder = "01xxxxxxxxx"; input.value = profile.phone || "";
    input.style.cssText = "width:100%;box-sizing:border-box;padding:12px;border:1px solid #b8c6d4;border-radius:10px;font:inherit";
    label.appendChild(input);
    const err = document.createElement("p");
    err.setAttribute("role", "alert"); err.style.cssText = "color:#b42318;min-height:1.4em";
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;margin-top:8px";
    const save = document.createElement("button");
    save.type = "submit"; save.className = "btn btn-primary";
    save.textContent = ar ? "حفظ الرقم" : "Save number";
    actions.appendChild(save);
    let secondary;
    if (required) {
      secondary = document.createElement("button");
      secondary.type = "button"; secondary.className = "btn btn-outline";
      secondary.textContent = ar ? "تسجيل الخروج" : "Log out";
      secondary.onclick = () => kargoLogout(secondary);
    } else {
      secondary = document.createElement("button");
      secondary.type = "button"; secondary.className = "btn btn-outline";
      secondary.textContent = ar ? "إلغاء" : "Cancel";
      secondary.onclick = () => { overlay.remove(); resolve(profile); };
    }
    actions.appendChild(secondary);
    box.append(title, hint, label, err, actions);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    document.documentElement.style.visibility = "";
    input.focus();
    box.onsubmit = async (event) => {
      event.preventDefault();
      const phone = normalizeEgyptianPhone(input.value);
      if (!phone) {
        err.textContent = ar ? "اكتب رقم موبايل مصري صحيح يبدأ بـ010 أو011 أو012 أو015." : "Enter a valid Egyptian mobile starting 010, 011, 012 or 015.";
        input.focus(); return;
      }
      save.disabled = true; secondary.disabled = true; err.textContent = "";
      const { data, error } = await sb.rpc("set_my_phone", { p_phone: phone });
      if (error) {
        save.disabled = false; secondary.disabled = false;
        err.textContent = ar ? "تعذر حفظ الرقم، حاول تاني." : "Could not save the number. Try again.";
        return;
      }
      profile.phone = data || phone;
      overlay.remove(); resolve(profile);
    };
  });
}


// Network/session failure must not leave a blank hidden page forever:
// unhide and offer a retry instead of hanging.
function authErrorScreen() {
  document.documentElement.style.visibility = "";
  let ar = true;
  try { ar = (localStorage.getItem("kargo_lang") || "ar") === "ar"; } catch (e) {}
  const box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText = "max-width:420px;margin:18vh auto;padding:28px;text-align:center;font-family:Cairo,system-ui,sans-serif";
  const msg = document.createElement("p");
  msg.textContent = ar
    ? "حصلت مشكلة في الاتصال أثناء التحقق من تسجيل الدخول. راجع الإنترنت وحاول تاني."
    : "A connection problem interrupted the sign-in check. Check your internet and try again.";
  const btn = document.createElement("button");
  btn.className = "btn btn-primary";
  btn.type = "button";
  btn.textContent = ar ? "حاول تاني" : "Retry";
  btn.onclick = () => location.reload();
  box.append(msg, btn);
  document.body.replaceChildren(box);
  return new Promise(() => {});
}

// UX guard only (real protection = RLS). Resolves with the user's profile or redirects to login.
function authTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("auth check timed out")), ms || 8000))]);
}
async function requireAuth(role) {
  document.documentElement.style.visibility = "hidden";
  let session;
  try {
    const res = await authTimeout(sb.auth.getSession());
    if (res.error) throw res.error;
    session = res.data.session;
  } catch (e) { return authErrorScreen(); }
  if (!session) {
    // A refresh can race another tab refreshing/rotating the token and
    // momentarily read no session. Re-check once before kicking the user out.
    await new Promise((r) => setTimeout(r, 800));
    try { session = (await authTimeout(sb.auth.getSession())).data.session; } catch (e) {}
  }
  if (!session) { location.replace("login.html"); return new Promise(() => {}); }
  let profile;
  try {
    let res = await authTimeout(sb.from("profiles").select("role, org_name, phone").eq("id", session.user.id).single());   // admins can read every profile, so filter to our own row
    if (res.error && /phone|schema cache|column/i.test(res.error.message || "")) {
      // Safe rollout before the phone migration is applied: keep the old
      // dashboard working and do not gate on a column that does not exist.
      res = await authTimeout(sb.from("profiles").select("role, org_name").eq("id", session.user.id).single());
      if (!res.error && res.data) res.data.phoneMigrationPending = true;
    }
    if (res.error && res.error.code !== "PGRST116") throw res.error;  // PGRST116 = no profile row
    profile = res.data;
  } catch (e) { return authErrorScreen(); }
  if (!profile) {
    // Never signOut here: a transient profile/RLS read must not destroy a
    // live session (global sign-out revokes the refresh token server-side,
    // so the next refresh lands logged out). Retry once, then show retry.
    try {
      const retry = await authTimeout(sb.from("profiles").select("role, org_name, phone").eq("id", session.user.id).single());
      if (!retry.error) profile = retry.data;
    } catch (e) {}
    if (!profile) return authErrorScreen();
  }
  if (role && profile.role !== role) { location.replace(HOME[profile.role] || "login.html"); return new Promise(() => {}); }
  if (!profile.phoneMigrationPending && !normalizeEgyptianPhone(profile.phone)) {
    document.documentElement.style.visibility = ""; // dialog must be visible, never a blank hidden page
    profile = await phoneDialog(profile, true);
  }
  document.documentElement.style.visibility = "";
  addPhoneButton(profile);
  addLogoutButton();
  return profile;
}

function addPhoneButton(profile) {
  const bar = document.querySelector(".top-actions"); if (!bar || profile.phoneMigrationPending) return;
  const b = document.createElement("button");
  b.className = "btn btn-outline"; b.type = "button";
  const ar = kargoLangAr();
  b.title = ar ? "رقم التليفون" : "Phone number"; b.setAttribute("aria-label", b.title);
  b.innerHTML = '<i class="fa-solid fa-phone" aria-hidden="true"></i>';
  b.onclick = () => phoneDialog(profile, false);
  bar.appendChild(b);
}

function addLogoutButton() {
  const bar = document.querySelector(".top-actions"); if (!bar) return;
  const b = document.createElement("button");
  b.className = "btn btn-outline";
  let ar = true; try { ar = (localStorage.getItem("kargo_lang") || "ar") === "ar"; } catch (e) {}
  b.title = ar ? "تسجيل الخروج" : "Logout"; b.setAttribute("aria-label", b.title);
  b.innerHTML = '<i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i>';
  b.onclick = () => kargoLogout(b);
  bar.appendChild(b);
}

// Robust logout: a failed/slow server sign-out must never leave a live
// local session behind (login.html would auto-redirect straight back in).
async function kargoLogout(btn) {
  if (btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
  try {
    await Promise.race([
      sb.auth.signOut(),
      new Promise((r) => setTimeout(r, 3000)),
    ]);
  } catch (e) {}
  try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
  try {
    for (const store of [localStorage, sessionStorage]) {
      Object.keys(store)
        .filter((k) => (k.startsWith("sb-") && k.includes("-auth-token")) || k === "kargo_support_thread")
        .forEach((k) => store.removeItem(k));
    }
  } catch (e) {}
  location.replace("login.html?logged_out=1");
}

// If the session dies mid-work (expired/revoked), say so clearly
// instead of letting every button fail silently.
if (typeof sb !== "undefined" && sb.auth && sb.auth.onAuthStateChange) {
  sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !/(^|\/)login(\.html)?$/.test(location.pathname)) {
      let ar = true;
      try { ar = (localStorage.getItem("kargo_lang") || "ar") === "ar"; } catch (e) {}
      // Re-check before leaving: a token rotation in another tab can emit
      // SIGNED_OUT here while a fresh session already exists in storage.
      setTimeout(async () => {
        let alive = null;
        try { alive = (await sb.auth.getSession()).data.session; } catch (e) {}
        if (alive) return;
        if (typeof toast === "function" && document.getElementById("toast"))
          toast(ar ? "جلستك انتهت، هنحوّلك لتسجيل الدخول." : "Session ended — redirecting to sign in.", true);
        location.replace("login.html");
      }, 1200);
    }
  });
}
