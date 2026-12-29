// Node tests for user chat history helpers + wiring contract.
// Run: node tests/chat-history.test.js
'use strict';
const assert=require('node:assert'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..');
// ui.js expects browser globals at load for other helpers; stub minimal.
global.window=global; global.document=undefined; global.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{},length:0,key:()=>null};
global.L='ar';
const src=fs.readFileSync(path.join(ROOT,'ui.js'),'utf8');
// Extract pure helpers only (avoid running the whole widget in node).
const m=src.match(/function kargoChatDate[\s\S]*?window\.kargoChatListItem=kargoChatListItem;/);
assert(m,'helpers present');
const mod={exports:{}}; new Function('module','window',m[0])(mod,global);
const {kargoChatDate,kargoChatListItem}=mod.exports;
let n=0; const check=(name,fn)=>{fn();n++;console.log('ok -',name)};
check('date formatted Cairo, invalid empty',()=>{
  assert(kargoChatDate('2026-12-29T10:00:00Z','en').includes('2026'));
  assert.strictEqual(kargoChatDate('nope','ar'),'');});
check('list item ar closed with preview trimmed',()=>{
  const it=kargoChatListItem({id:'t1',ticket_seq:7,status:'closed',updated_at:'2026-12-29T10:00:00Z'},'x'.repeat(120),'ar');
  assert.strictEqual(it.title,'تيكت #7'); assert.strictEqual(it.state,'مقفول');
  assert.strictEqual(it.preview.length,90); assert(it.date);});
check('list item en open defaults',()=>{
  const it=kargoChatListItem({id:'t2',status:'open',created_at:'2026-12-28T10:00:00Z'},'','en');
  assert.strictEqual(it.state,'Open'); assert.strictEqual(it.ticket,null);});
check('wiring: own threads list, open, new chat, guest note',()=>{
  for(const s of ['شاتاتي القديمة','My old chats','شات جديد','support_threads?select=id,ticket_seq,status,created_at,updated_at&order=updated_at.desc',
    'support_messages?select=sender,body,created_at&thread_id=eq.','kargo_support_thread','Sign in to see your old chats'])
    assert(src.includes(s),s);});
check('no schema/RLS widening in feature',()=>{
  assert(!/create policy|alter table/i.test(src.split('My old chats')[1]||''));});
console.log(n+' passed');
