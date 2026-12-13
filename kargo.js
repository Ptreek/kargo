// Shared Supabase client + auth guard. Load AFTER the supabase-js CDN script.
// Only the publishable key lives here; security comes from Row Level Security (supabase/schema.sql).
const SUPABASE_URL = "https://nsvrjmnhbwrnblzwfdlk.supabase.co";
const SUPABASE_KEY = "sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM";
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const HOME = { cafe: "caffe.html", merchant: "merchant.html", admin: "admin.html" };

// UX guard only (real protection = RLS). Resolves with the user's profile or redirects to login.
async function requireAuth(role) {
  document.documentElement.style.visibility = "hidden";
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace("login.html"); return new Promise(() => {}); }
  const { data: profile, error } = await sb.from("profiles").select("role, org_name").eq("id", session.user.id).single();   // admins can read every profile, so filter to our own row
  if (error || !profile) { await sb.auth.signOut(); location.replace("login.html"); return new Promise(() => {}); }
  if (role && profile.role !== role) { location.replace(HOME[profile.role] || "login.html"); return new Promise(() => {}); }
  document.documentElement.style.visibility = "";
  addLogoutButton();
  return profile;
}

function addLogoutButton() {
  const bar = document.querySelector(".top-actions"); if (!bar) return;
  const b = document.createElement("button");
  b.className = "btn btn-outline"; b.title = "Logout";
  b.innerHTML = '<i class="fa-solid fa-right-from-bracket"></i>';
  b.onclick = async () => { await sb.auth.signOut(); location.replace("login.html"); };
  bar.appendChild(b);
}
