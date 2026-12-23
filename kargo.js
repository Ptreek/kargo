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
async function requireAuth(role) {
  document.documentElement.style.visibility = "hidden";
  let session;
  try {
    const res = await sb.auth.getSession();
    if (res.error) throw res.error;
    session = res.data.session;
  } catch (e) { return authErrorScreen(); }
  if (!session) { location.replace("login.html"); return new Promise(() => {}); }
  let profile;
  try {
    const res = await sb.from("profiles").select("role, org_name").eq("id", session.user.id).single();   // admins can read every profile, so filter to our own row
    if (res.error && res.error.code !== "PGRST116") throw res.error;  // PGRST116 = no profile row
    profile = res.data;
  } catch (e) { return authErrorScreen(); }
  if (!profile) { await sb.auth.signOut(); location.replace("login.html"); return new Promise(() => {}); }
  if (role && profile.role !== role) { location.replace(HOME[profile.role] || "login.html"); return new Promise(() => {}); }
  document.documentElement.style.visibility = "";
  addLogoutButton();
  return profile;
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
        .filter((k) => k.startsWith("sb-") && k.includes("-auth-token"))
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
      if (typeof toast === "function" && document.getElementById("toast"))
        toast(ar ? "جلستك انتهت، هنحوّلك لتسجيل الدخول." : "Session ended — redirecting to sign in.", true);
      setTimeout(() => location.replace("login.html"), 1200);
    }
  });
}
