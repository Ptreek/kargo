import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://kargo.software","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...cors,"Content-Type":"application/json"}});
// Emails EVERY current admin (profiles role=admin) in English. Recipients are
// always dynamic from the system; no hardcoded list.
async function adminEmails(sb){
 const {data:admins}=await sb.from("profiles").select("id").eq("role","admin");
 const ids=new Set((admins||[]).map(a=>a.id));const to=[];let page=1;
 while(true){const {data:list,error}=await sb.auth.admin.listUsers({page,perPage:200});
  if(error)break;
  for(const u of (list?.users||[]))if(ids.has(u.id)&&u.email&&!to.includes(u.email))to.push(u.email);
  if(!list?.users||list.users.length<200)break;page++;}
 return to;}
async function send(sb,subject,text){
 const key=Deno.env.get("RESEND_API_KEY"),from=Deno.env.get("KARGO_EMAIL_FROM");
 if(!key||!from)return false;
 const to=await adminEmails(sb);if(!to.length)return false;
 const r=await fetch("https://api.resend.com/emails",{method:"POST",
  headers:{"Content-Type":"application/json","Authorization":`Bearer ${key}`},
  body:JSON.stringify({from,to,subject,text})});
 return r.ok;}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"method"},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return json({error:"server_config"},500);
 const sb=createClient(url,service);
 let body;try{body=await req.json()}catch{return json({error:"bad_json"},400)}
 const auth=req.headers.get("Authorization")||"";
 let user=null;
 if(auth.startsWith("Bearer ")){const {data}=await sb.auth.getUser(auth.slice(7));user=data?.user||null;}
 if(body.type==="order"){
  if(!user)return json({error:"login_required"},401);
  const ids=Array.isArray(body.order_ids)?body.order_ids.slice(0,20):[];
  if(!ids.length)return json({error:"no_orders"},400);
  const {data:orders}=await sb.from("orders").select("*").in("id",ids).eq("cafe_id",user.id);
  let sent=0;
  for(const o of orders||[]){
   if(o.admin_notified_at)continue;
   const {data:cafe}=await sb.from("profiles").select("org_name").eq("id",o.cafe_id).maybeSingle();
   const {data:merch}=await sb.from("profiles").select("org_name").eq("id",o.merchant_id).maybeSingle();
   const link=`https://kargo.software/admin.html?order=${o.code_no}#orders`;
   const ok=await send(sb,`kargo: New order PO-${o.code_no}`,
    `A new order was created on kargo.\n\nOrder: PO-${o.code_no}\nCafe: ${cafe?.org_name||o.client_name||"-"}\nSupplier: ${merch?.org_name||"-"}\nItems: ${o.items||"-"}\nValue: ${o.value} EGP\nStatus: ${o.status}\nCreated: ${o.created_at}\n\nView the order: ${link}`);
   if(ok){sent++;await sb.from("orders").update({admin_notified_at:new Date().toISOString()}).eq("id",o.id).then(()=>{},()=>{});}}
  return json({sent});}
 if(body.type==="signup"){
  const email=String(body.email||user?.email||"").trim().toLowerCase();
  if(!email)return json({error:"no_email"},400);
  // Find the just-created user; only notify for accounts created in the last
  // 15 minutes so this cannot be replayed for old accounts.
  let found=null,page=1;
  while(!found){const {data:list,error}=await sb.auth.admin.listUsers({page,perPage:200});
   if(error)break;
   found=(list?.users||[]).find(u=>(u.email||"").toLowerCase()===email)||null;
   if(!list?.users||list.users.length<200)break;page++;}
  if(!found)return json({sent:0});
  if(Date.now()-new Date(found.created_at).getTime()>15*60000)return json({sent:0,reason:"not_new"});
  const {data:prof}=await sb.from("profiles").select("*").eq("id",found.id).maybeSingle();
  if(prof?.admin_notified_at)return json({sent:0,reason:"already"});
  const ok=await send(sb,"kargo: New signup",
   `A new account signed up on kargo.\n\nEmail: ${found.email}\nRole: ${prof?.role||found.user_metadata?.role||"-"}\nOrganization: ${prof?.org_name||found.user_metadata?.org_name||"-"}\nCreated: ${found.created_at}\n\nView accounts: https://kargo.software/admin.html#accounts`);
  if(ok&&prof)await sb.from("profiles").update({admin_notified_at:new Date().toISOString()}).eq("id",found.id).then(()=>{},()=>{});
  return json({sent:ok?1:0});}
 return json({error:"unknown_type"},400);});
