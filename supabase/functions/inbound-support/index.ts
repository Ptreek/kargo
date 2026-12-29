import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { isLoopOrAutomated, sanitizeInbound, shouldForward, buildForward } from "../_shared/inbound-support.js";
// Inbound support@ mail -> every CURRENT admin (profiles role=admin), dynamic.
// Called only by the Cloudflare Email Worker with shared secret header
// x-kargo-inbound-secret == INBOUND_SUPPORT_SECRET (secret name only).
const json=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{"Content-Type":"application/json"}});
async function adminEmails(sb){
 const {data:admins}=await sb.from("profiles").select("id").eq("role","admin");
 const ids=new Set((admins||[]).map(a=>a.id));const to=[];let page=1;
 while(true){const {data:list,error}=await sb.auth.admin.listUsers({page,perPage:200});
  if(error)break;
  for(const u of (list?.users||[]))if(ids.has(u.id)&&u.email&&!to.includes(u.email))to.push(u.email);
  if(!list?.users||list.users.length<200)break;page++;}
 return to;}
Deno.serve(async(req)=>{
 if(req.method!=="POST")return json({error:"method"},405);
 const secret=Deno.env.get("INBOUND_SUPPORT_SECRET");
 if(!secret||req.headers.get("x-kargo-inbound-secret")!==secret)return json({error:"unauthorized"},401);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const key=Deno.env.get("RESEND_API_KEY"),from=Deno.env.get("KARGO_EMAIL_FROM");
 if(!url||!service||!key||!from)return json({error:"server_config"},500);
 let body;try{body=await req.json()}catch{return json({error:"bad_json"},400)}
 if(isLoopOrAutomated(body.headers||{}))return json({sent:0,reason:"automated_or_loop"});
 const mail=sanitizeInbound(body);
 const sb=createClient(url,service);
 const check=shouldForward(mail,await adminEmails(sb));
 if(!check.ok)return json({sent:0,reason:check.reason});
 const fwd=buildForward(mail);
 const r=await fetch("https://api.resend.com/emails",{method:"POST",
  headers:{"Content-Type":"application/json","Authorization":`Bearer ${key}`},
  body:JSON.stringify({from,to:check.admins,subject:fwd.subject,text:fwd.text,reply_to:fwd.reply_to,headers:fwd.headers})});
 return json({sent:r.ok?check.admins.length:0},r.ok?200:502);
});
