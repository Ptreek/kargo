const fs=require('fs'),assert=require('assert'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','caffe.html'),'utf8');
const m=html.match(/\/\* menu-updates:start[\s\S]*?\/\* menu-updates:end \*\//);
assert(m,'menu-updates block present');
eval(m[0]);
// gram conversion: stored as kg, displayed back as gram under 1kg
assert.deepStrictEqual(recipeQtyToStore(18,'g'),{quantity:0.018,unit:'kg'});
assert.deepStrictEqual(recipeQtyToStore(2,'kg'),{quantity:2,unit:'kg'});
assert.deepStrictEqual(recipeQtyDisplay(0.018,'kg'),{quantity:18,unit:'g'});
assert.deepStrictEqual(recipeQtyDisplay(1.5,'kg'),{quantity:1.5,unit:'kg'});
assert(html.includes('<option value="g">'),'gram option in menu unit select');
// integer coverage
assert.strictEqual(coverDays(2.6),3);assert.strictEqual(coverDays(2.4),2);
assert.strictEqual(coverDays(null),null);assert.strictEqual(coverText(12.2),'12d');
assert(!/days_cover\+'d'/.test(html),'no raw decimal coverage display');
// expiry date removed from cafe UI copy
assert(!html.includes('تاريخ الانتهاء')&&!html.includes('Expiry date'),'no expiry date copy');
assert(!html.includes('expI'),'no expiry input');
// slow item: unique-ingredient estimate, guards
const now=Date.parse('2026-12-31T12:00:00Z'),old='2026-11-01T00:00:00Z';
const menu=[
 {id:'a',item_name:'Espresso',created_at:old,recipe_ingredients:[{material_id:'beans',quantity:0.018,unit:'kg'}]},
 {id:'b',item_name:'Mint tea',created_at:old,recipe_ingredients:[{material_id:'mint',quantity:0.005,unit:'kg'}]},
 {id:'c',item_name:'Hot chocolate',created_at:old,recipe_ingredients:[{material_id:'cocoa',quantity:0.02,unit:'kg'}]},
 {id:'d',item_name:'New item',created_at:'2026-12-30T00:00:00Z',recipe_ingredients:[{material_id:'newmat',quantity:1,unit:'piece'}]}];
const daily=[];for(let i=0;i<20;i++){const d=new Date(now-i*86400000).toISOString().slice(0,10);
 daily.push({log_date:d,product_id:'beans',consumed:0.9});   // 50/day -> 1000
 daily.push({log_date:d,product_id:'mint',consumed:0.01});   // 2/day -> 40
 daily.push({log_date:d,product_id:'cocoa',consumed:0.2});}  // 10/day -> 200
const s=slowItemSuggestion(menu,daily,now);
assert(s&&s.name==='Mint tea'&&s.units===40,'slowest is mint tea: '+JSON.stringify(s));
assert.strictEqual(slowItemSuggestion(menu,daily.slice(0,10),now),null,'not enough data days -> null');
const shared=menu.map(x=>({...x,recipe_ingredients:[{material_id:'beans',quantity:0.018}]}));
assert.strictEqual(slowItemSuggestion(shared,daily,now),null,'shared-only ingredients -> no false claim');
// miles mobile preview fixes: ingredient name gets free width, table fits
assert(html.includes("el('span','ing-name'"),'ingredient name wrapped in flexible span');
assert(html.includes('.rc .chip .ing-name{flex:1 1 auto;min-width:0'),'ingredient name flexes, not squeezed');
assert(html.includes('.panel.tw th,.panel.tw td{padding:8px 5px;white-space:normal'),'inventory headers wrap on mobile, not clipped');
assert(html.includes('.cols>*{min-width:0}'),'grid children shrink to phone width');
console.log('menu updates: ok');
