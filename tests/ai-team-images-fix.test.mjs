import fs from 'node:fs';import assert from 'node:assert';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const j=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
assert(h.includes("img-src 'self' data: blob: https://*.supabase.co"),'CSP must allow signed URLs');
assert(j.includes('createSignedUrl(el.dataset.imgPath,3600)'));
assert(j.includes('fillSignedImages()'));
assert(j.includes("e.target.id==='img-lightbox-img'"));
console.log('ai-team images fix: ok');
