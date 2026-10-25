import pandas as pd
from supabase import create_client
import os
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

def calculate_daily_consumption(cafe_id: str, sales_csv_path: str, log_date: str):
    """
    تقرأ شيت المبيعات (CSV) وتقوم بحساب استهلاك المواد الخام بناءً على الوصفات في الداتابيز
    """
    try:
        # 1. قراءة شيت المبيعات (يجب أن يحتوي على أعمدة: item_name, quantity_sold)
        sales_df = pd.read_csv(sales_csv_path)
        
        # 2. جلب الوصفات والمكونات من الداتابيز
        recipes_res = supabase.table("recipe_ingredients")\
            .select("menu_items(item_name), raw_materials(id, name), quantity")\
            .execute()
        
        if not recipes_res.data:
            print("No recipes found in database.")
            return

        consumption_dict = {}
        
        # 3. حساب إجمالي الاستهلاك لكل مادة خام
        for index, row in sales_df.iterrows():
            item_name = row['item_name']
            sold_qty = row['quantity_sold']
            
            item_recipes = [r for r in recipes_res.data if r['menu_items'] and r['menu_items']['item_name'] == item_name]
            
            for rec in item_recipes:
                material_id = rec['raw_materials']['id']
                unit_qty = rec['quantity'] 
                total_consumed = unit_qty * sold_qty
                
                if material_id in consumption_dict:
                    consumption_dict[material_id] += total_consumed
                else:
                    consumption_dict[material_id] = total_consumed
                    
        # 4. حفظ الاستهلاك في جدول inventory_logs في Supabase
        for mat_id, consumed_qty in consumption_dict.items():
            log_data = {
                "cafe_id": cafe_id,
                "material_id": mat_id,
                "log_date": log_date,
                "consumed_quantity": consumed_qty,
                "predicted_quantity": consumed_qty * 1.15  # تنبؤ بزيادة 15% احتياطي للأيام القادمة
            }
            supabase.table("inventory_logs").upsert(log_data).execute()
            
        print("✅ Inventory consumption calculated and logged successfully via Data Science module!")

    except Exception as e:
        print(f"❌ Error processing consumption: {e}")

# مثال للتجربة المحلية:
# calculate_daily_consumption("b0000000-0000-0000-0000-000000000001", "maadi_cafe_sales.csv", "2026-06-06")
