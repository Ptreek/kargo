// Reliability helpers: friendly errors, offline, busy guard presence.
const fs=require('fs'),assert=require('assert');
const ui=fs.readFileSync('ui.js','utf8'),kargo=fs.readFileSync('kargo.js','utf8');
assert(ui.includes('function kargoErr'),'kargoErr exists');
assert(ui.includes('offline-bar'),'offline banner');
assert(ui.includes('kargoBusy'),'busy guard');
assert(kargo.includes('SIGNED_OUT'),'session expiry handler');
// Evaluate kargoErr in isolation
global.L='ar';Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
const src=ui.slice(ui.indexOf('function kargoErr'),ui.indexOf('window.kargoErr'));
eval(src);
assert(kargoErr({message:'Failed to fetch'}).includes('الإنترنت'));
assert(kargoErr({code:'23505',message:'duplicate key'}).includes('موجود'));
assert(kargoErr({message:'some raw postgres blah'}).includes('حصلت مشكلة'));
assert(!kargoErr({message:'raw'}).includes('raw'),'no raw leak');
// No raw error.message toasts remain in pages
for(const p of ['caffe.html','merchant.html','admin.html']){
 const s=fs.readFileSync(p,'utf8');
 assert(!s.includes('toast(error.message'),p+' raw toast');
 assert(!s.includes('error.message:String'),p+' raw settled toast');
}
console.log('reliability tests passed');
const kargo2=fs.readFileSync('kargo.js','utf8');
assert(kargo2.includes('supabase-js failed to load'),'CDN guard');
const caffe=fs.readFileSync('caffe.html','utf8'),merch=fs.readFileSync('merchant.html','utf8');
assert(caffe.includes('orderInFlight'),'checkout in-flight guard');
assert(merch.includes(".eq('status',o.status)"),'merchant status predicate');
console.log('p1 guards ok');

// Ops center: every mutating button is double-submit guarded, invalid
// input speaks up (ar/en), and a verified OTP is consumed.
const opsUi=fs.readFileSync('ops-ui.js','utf8');
for(const id of ['op_w_add','op_otp_gen','op_otp_verify','op_tx_add',
  'op_inv_add','op_loc_save','op_sh_calc','op_sku_add','op_loc_add']){
  assert(opsUi.includes("querySelector('#"+id+"').onclick = e => guard(e.currentTarget"),
    id+' double-submit guard');
}
assert(opsUi.includes("data-clear]'); if (!b || b.disabled) return"),'clearance guard');
assert(opsUi.includes("set('otp', null)"),'OTP consumed after verify');
for(const k of ['bad_waste','bad_amt','bad_shift','bad_sku','bad_otp']){
  assert(opsUi.split(k+':').length>=3,k+' defined ar+en');
  assert(opsUi.includes("say(t('"+k+"'), true)"),k+' shown to user');
}
assert(opsUi.includes("clearFields(['op_w_qty'])"),'waste qty cleared');
assert(opsUi.includes("clearFields(['op_tx_amt', 'op_tx_ref'])"),'wallet fields cleared');
console.log('ops double-submit guards ok');
