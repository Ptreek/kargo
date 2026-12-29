// Pure helpers for inbound support mail. No secrets, no I/O.
export function normalizeEmail(v){return String(v||"").trim().toLowerCase();}
export function isLoopOrAutomated(headers={}){
  const h={};for(const[k,v]of Object.entries(headers))h[k.toLowerCase()]=String(v||"").toLowerCase();
  if(h["x-kargo-forwarded"]==="1")return true;
  if(["bulk","junk","list"].includes(h["precedence"]))return true;
  if(h["auto-submitted"]&&h["auto-submitted"]!=="no")return true;
  if(h["x-autoreply"]||h["x-autorespond"])return true;
  return false;
}
export function sanitizeInbound(input={}){
  const from=normalizeEmail(input.from);
  const to=normalizeEmail(input.to);
  const subject=String(input.subject||"(no subject)").slice(0,200).replace(/[\r\n]+/g," ");
  const text=String(input.text||"").slice(0,20000);
  return{from,to,subject,text,messageId:String(input.messageId||"").slice(0,200)};
}
export function shouldForward(mail,adminEmails){
  if(!mail.from||!mail.from.includes("@"))return{ok:false,reason:"bad_from"};
  if(mail.to!=="support@kargo.software")return{ok:false,reason:"bad_to"};
  if(mail.from==="support@kargo.software")return{ok:false,reason:"self"};
  const admins=[...new Set((adminEmails||[]).map(normalizeEmail).filter(Boolean))];
  if(!admins.length)return{ok:false,reason:"no_admins"};
  return{ok:true,admins};
}
export function buildForward(mail){
  return{
    subject:`[support] ${mail.subject}`,
    text:`New email to support@kargo.software\nFrom: ${mail.from}\n\n${mail.text}`,
    reply_to:mail.from,
    headers:{"X-Kargo-Forwarded":"1"},
  };
}
