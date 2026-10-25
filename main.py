from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from supabase import create_client, Client
import os
from dotenv import load_dotenv
import random

load_dotenv()

app = FastAPI(title="Kargo System API", version="1.0")

# الاتصال بـ Supabase
url: str = os.getenv("SUPABASE_URL")
key: str = os.getenv("SUPABASE_KEY")
supabase: Client = create_client(url, key)

# نموذج بيانات إنشاء طلب جديد
class OrderCreate(BaseModel):
    cafe_id: str
    supplier_id: str
    total_amount: float
    driver_phone: str

@app.get("/")
def home():
    return {"status": "Kargo Core Engine is Running 🚀"}

# 1. جلب قائمة الكافيهات والموردين
@app.get("/api/merchants")
def get_merchants():
    response = supabase.table("merchants").select("*").execute()
    return {"data": response.data}

# 2. جلب الخامات المتاحة للمورد
@app.get("/api/materials/{supplier_id}")
def get_materials(supplier_id: str):
    response = supabase.table("raw_materials").select("*").eq("supplier_id", supplier_id).execute()
    return {"data": response.data}

# 3. إنتاج طلب جديد مع توليد كود الـ OTP تلقائياً
@app.post("/api/orders")
def create_order(order: OrderCreate):
    otp_code = str(random.randint(1000, 9999)) # توليد OTP من 4 أرقام
    
    order_data = {
        "cafe_id": order.cafe_id,
        "supplier_id": order.supplier_id,
        "status": "PENDING",
        "delivery_pin": otp_code,
        "total_amount": order.total_amount,
        "driver_phone": order.driver_phone
    }
    
    response = supabase.table("orders").insert(order_data).execute()
    return {
        "message": "Order created successfully & OTP generated",
        "otp": otp_code, # هيتبعت للواتساب مستقبلاً
        "order_details": response.data
    }

# 4. تأكيد الاستلام بكود الـ OTP
@app.post("/api/orders/verify/{order_id}")
def verify_order(order_id: str, entered_pin: str):
    # جلب الطلب للتأكد من الـ OTP
    order = supabase.table("orders").select("delivery_pin, status").eq("id", order_id).execute()
    
    if not order.data:
        raise HTTPException(status_code=404, detail="Order not found")
        
    actual_pin = order.data[0]["delivery_pin"]
    
    if actual_pin == entered_pin:
        # تحديث حالة الطلب إلى تسليم ناجح
        update_res = supabase.table("orders").update({"status": "DELIVERED"}).eq("id", order_id).execute()
        return {"status": "Success", "message": "OTP Verified, Order Delivered & Inventory Updated"}
    else:
        raise HTTPException(status_code=400, detail="Invalid OTP PIN")
