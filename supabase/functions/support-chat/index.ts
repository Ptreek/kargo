import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://kargo.software","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...cors,"Content-Type":"application/json"}});
function fallback(q,ar){const s=q.toLowerCase();const has=(...w)=>w.some(x=>s.includes(x));
 if(has("سعر","اشتراك","باقة","price","plan"))return ar?"الأسعار الحالية في صفحة الأسعار من خطط الأدمن مباشرة، والتحصيل خارجي باتفاق مباشر.":"Current prices are on the pricing page from admin plans; collection is off-system by direct agreement.";
 if(has("هدر","waste"))return ar?"من داشبورد الكافيه سجل الهدر بالسبب والوقت، وحط نسبة هدر عادي لكل مادة خام في المخزون وهتتخصم تلقائيًا مع كل أوردر.":"Log waste with reason/time in the cafe dashboard, and set a normal-waste % per raw material in stock for automatic deduction per order.";
 if(has("طلب","أوردر","اوردر","order"))return ar?"راجع الطلب المقترح، عدّل الكميات، وبعدين ابعته للمورّد.":"Review the suggested order, adjust quantities, then send it to the supplier.";
 if(has("مخزون","stock"))return ar?"راجع أيام التغطية في لوحة الكافيه؛ التنبيه بيظهر قبل ما المادة تخلص.":"Check days of cover in the cafe dashboard; alerts appear before stock runs out.";
 if(has("كاشير","cashier","csv","excel"))return ar?"اربط الكاشير من إعدادات الكافيه أو استورد تقرير Excel/CSV. التوكن بيظهر مرة واحدة.":"Connect the cashier from cafe settings or import an Excel/CSV report. The token is shown once.";
 return ar?"وصلت رسالتك واتسجلت عند دعم kargo. اكتب تفاصيل أكتر أو جرّب تسأل عن الطلبات والمخزون والهدر والكاشير، وهنراجعها.":"Your message was saved for kargo support. Add more detail or ask about orders, stock, waste or the cashier.";}
async function aiReply(q,ar){const key=Deno.env.get("GEMINI_API_KEY");if(!key)return null;
 const prompt=`You are spidy, kargo support assistant. Reply briefly in ${ar?"Egyptian Arabic":"English"}. kargo links cafes/supermarkets to suppliers, tracks stock/consumption/waste, starter plan pricing is dynamic from admin plans, collection is off-system, no payment gateway. Do not invent prices, legal terms, commissions or delivery promises. User: ${q}`;
 try{const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":key},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:300,temperature:0.4}})});
 if(!r.ok)return null;const d=await r.json();return d?.candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("").trim()||null;}catch{return null;}}
Deno.serve(async(req)=>{if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"method"},405);
 const auth=req.headers.get("Authorization")||"";if(!auth.startsWith("Bearer "))return json({error:"login_required"},401);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!url||!service)return json({error:"server_config"},500);
 const sb=createClient(url,service);const {data:{user},error:ue}=await sb.auth.getUser(auth.slice(7));if(ue||!user)return json({error:"login_required"},401);
 let body;try{body=await req.json()}catch{return json({error:"bad_json"},400)}
 const q=String(body.message||"").trim().slice(0,2000);if(!q)return json({error:"empty"},400);const ar=body.lang!=="en";
 let threadId=body.thread_id||null;
 if(threadId){const {data:t}=await sb.from("support_threads").select("id").eq("id",threadId).eq("user_id",user.id).maybeSingle();if(!t)threadId=null;}
 if(!threadId){const {data:t,error}=await sb.from("support_threads").insert({user_id:user.id}).select("id").single();if(error)return json({error:"thread"},500);threadId=t.id;}
 const since=new Date(Date.now()-60000).toISOString();const {count}=await sb.from("support_messages").select("id",{count:"exact",head:true}).eq("thread_id",threadId).eq("sender","user").gte("created_at",since);if((count||0)>=10)return json({error:"rate_limited"},429);
 await sb.from("support_messages").insert({thread_id:threadId,sender:"user",body:q});
 const reply=(await aiReply(q,ar))||fallback(q,ar);
 await sb.from("support_messages").insert({thread_id:threadId,sender:"support",body:reply});
 await sb.from("support_threads").update({updated_at:new Date().toISOString()}).eq("id",threadId);
 return json({thread_id:threadId,reply,ai:!!Deno.env.get("GEMINI_API_KEY")});});
