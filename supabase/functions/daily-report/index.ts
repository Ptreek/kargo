import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
// Daily client report by email (Resend, already verified for kargo.software).
// Trigger: Supabase Cron / pg_cron / any scheduler POST with header x-cron-secret = CRON_SECRET.
// WhatsApp automatic sending needs WhatsApp Business Cloud API (utility template
// ~$0.0036/msg Egypt + opt-in + approved template); until then clients share
// the same report themselves via the wa.me button in the cafe dashboard.
Deno.serve(async(req)=>{
 if(req.method!=="POST")return new Response("method",{status:405});
 const secret=Deno.env.get("CRON_SECRET");
 if(!secret||req.headers.get("x-cron-secret")!==secret)return new Response("unauthorized",{status:401});
 const key=Deno.env.get("RESEND_API_KEY"),from=Deno.env.get("KARGO_EMAIL_FROM");
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!key||!from||!url||!service)return Response.json({error:"server_config"},{status:500});
 const sb=createClient(url,service);
 const since=new Date(Date.now()-86400000).toISOString();
 const {data:profiles}=await sb.from("profiles").select("id,role,org_name").in("role",["cafe","merchant"]);
 const {data:list}=await sb.auth.admin.listUsers({perPage:500});
 const emailById=new Map((list?.users||[]).map(u=>[u.id,u.email]));
 let sent=0;
 for(const p of profiles||[]){
  const to=emailById.get(p.id);if(!to)continue;
  const col=p.role==="cafe"?"cafe_id":"merchant_id";
  const {data:orders}=await sb.from("orders").select("status,value").eq(col,p.id).gte("created_at",since);
  const n=orders?.length||0,total=(orders||[]).reduce((a,o)=>a+Number(o.value||0),0);
  const text=`تقرير kargo اليومي — ${new Date().toISOString().slice(0,10)}\n${p.org_name||""}\nطلبات آخر ٢٤ ساعة: ${n}\nإجمالي القيمة: ${total} ج.م\n\nالتفاصيل: https://kargo.software/${p.role==="cafe"?"caffe":"merchant"}.html\nلمشاركته واتساب افتح التقرير في الداشبورد ودوس مشاركة التقرير واتساب.`;
  const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${key}`},body:JSON.stringify({from,to,subject:"تقرير kargo اليومي",text})});
  if(r.ok)sent++;
 }
 return Response.json({sent});
});
