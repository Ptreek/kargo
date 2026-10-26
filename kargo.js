// اتصال مباشر بـ Supabase من المتصفح
const SUPABASE_URL = "https://nsvrjmnhbwrnblzwfdlk.supabase.co"
const SUPABASE_KEY = "sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM"
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

// 1. دالة لجلب الكافيهات والموردين وعرضهم في الموقع
async function fetchMerchants() {
    const { data, error } = await supabaseClient.from('merchants').select('*')
    
    if (error) {
        console.error("خطأ في جلب البيانات:", error.message)
        return
    }
    
    console.log("البيانات اللي رجعت من الداتابيز:", data)
    // هنا تقدر تاخد الdata دي وتعرضها في جدول أو كروت في الصفحة عندك
}

// 2. دالة لإضافة كافيه أو مورد جديد (لو عندك فورم تسجيل)
async function addNewMerchant(name, role, phone, lat, lng) {
    const { data, error } = await supabaseClient
        .from('merchants')
        .insert([
            { name: name, role: role, phone_number: phone, latitude: lat, longitude: lng }
        ])
        
    if (error) {
        console.error("خطأ في الإضافة:", error.message)
        alert("فشل الإضافة!")
    } else {
        console.log("تمت الإضافة بنجاح:", data)
        alert("تمت الإضافة يا بطل!")
        fetchMerchants(); // تحديث القائمة
    }
}

// أول ما الصفحة تفتح، جلب البيانات تلقائياً
fetchMerchants();
