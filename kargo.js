// Supabase client for the browser. Only the *publishable* key belongs here.
// SECURITY: enable Row Level Security on every table (see README) - without it
// anyone can read/write your data using this key.
// Include with:  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script> then <script src="kargo.js"></script>
const SUPABASE_URL = "https://nsvrjmnhbwrnblzwfdlk.supabase.co";
const SUPABASE_KEY = "sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM";
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

async function fetchMerchants() {
  const { data, error } = await supabaseClient
    .from("merchants").select("id, name, role, latitude, longitude").limit(200);
  if (error) { console.error("Fetch failed:", error.message); return []; }
  return data;
}

async function addNewMerchant({ name, role, phone, lat, lng }) {
  name = String(name || "").trim().slice(0, 100);
  if (!name) return { ok: false, error: "Name is required" };
  if (!["cafe", "supplier"].includes(role)) return { ok: false, error: "Invalid role" };
  if (!/^\+?[0-9]{8,15}$/.test(String(phone || ""))) return { ok: false, error: "Invalid phone" };
  lat = Number(lat); lng = Number(lng);
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) return { ok: false, error: "Invalid location" };
  const { error } = await supabaseClient.from("merchants")
    .insert([{ name, role, phone_number: phone, latitude: lat, longitude: lng }]);
  return error ? { ok: false, error: error.message } : { ok: true };
}
