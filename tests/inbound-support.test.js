import assert from "node:assert";
import { isLoopOrAutomated, sanitizeInbound, shouldForward, buildForward } from "../supabase/functions/_shared/inbound-support.js";
let n=0; const t=(name,fn)=>{fn();n++;console.log("ok",name)};
t("loop header blocked",()=>assert.equal(isLoopOrAutomated({"X-Kargo-Forwarded":"1"}),true));
t("auto-submitted blocked",()=>assert.equal(isLoopOrAutomated({"Auto-Submitted":"auto-replied"}),true));
t("normal mail allowed",()=>assert.equal(isLoopOrAutomated({}),false));
t("sanitize caps subject",()=>assert.ok(sanitizeInbound({subject:"x".repeat(300)}).subject.length<=200));
t("forward to dynamic admins deduped",()=>{
 const m=sanitizeInbound({from:"A@Example.com",to:"support@kargo.software",subject:"hi",text:"hello"});
 const c=shouldForward(m,["Admin@Example.com","admin@example.com"]);
 assert.equal(c.ok,true);assert.deepEqual(c.admins,["admin@example.com"]);
});
t("no admins no forward",()=>{
 const m=sanitizeInbound({from:"a@example.com",to:"support@kargo.software"});
 assert.equal(shouldForward(m,[]).ok,false);
});
t("self mail blocked",()=>{
 const m=sanitizeInbound({from:"support@kargo.software",to:"support@kargo.software"});
 assert.equal(shouldForward(m,["admin@example.com"]).ok,false);
});
t("build forward sets reply_to and loop header",()=>{
 const f=buildForward(sanitizeInbound({from:"a@example.com",to:"support@kargo.software",subject:"s",text:"b"}));
 assert.equal(f.reply_to,"a@example.com");assert.equal(f.headers["X-Kargo-Forwarded"],"1");
});
console.log(n+" passed");
