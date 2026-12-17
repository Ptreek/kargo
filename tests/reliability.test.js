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
