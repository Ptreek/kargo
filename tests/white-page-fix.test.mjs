import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../ui.js',import.meta.url),'utf8');
const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const idx=readFileSync(new URL('../index.html',import.meta.url),'utf8');
if(/XMLHttpRequest/.test(ui)) throw new Error('sync XHR still present');
if(!/kargoLoadPlans\(\)/.test(ui)) throw new Error('async plan load missing');
if(!sw.includes('kargo-shell-v133')) throw new Error('cache not bumped');
if(!idx.includes('ui.js?v=34')) throw new Error('index ui version not bumped');
console.log('white page fix: ok');
