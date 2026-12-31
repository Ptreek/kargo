const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = fs.readFileSync(path.join(__dirname, '..', 'caffe.html'), 'utf8');
const block = page.match(/\/\* fuzzy-search:start[\s\S]*?\/\* fuzzy-search:end \*\//);
assert.ok(block, 'fuzzy-search block present in caffe.html');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(block[0] + '\nthis.api={normSearch,editDist,tokenScore,catalogSearchScore};', ctx);
const { normSearch, catalogSearchScore: score } = ctx.api;

const coffee = { name_ar: 'قهوة أبو عوف', name_en: 'Abu Auf Coffee', supplier: 'مورّد القاهرة', unit: 'كجم' };
const tea = { name_ar: 'شاي فتلة', name_en: 'Tea Bags', supplier: 'Nile Supplies', unit: 'علبة' };
const milk = { name_ar: 'لبن كامل الدسم ١ لتر', name_en: 'Whole Milk 1L', supplier: 'Dairy Co', unit: 'لتر' };
const syrup = { name_ar: 'سيرب كراميل', name_en: 'Caramel Syrup', supplier: 'Café Roasters', unit: 'زجاجة' };

// Normalisation: hamza/taa-marbuta/alef-maqsura, harakat, tatweel, accents, digits
assert.equal(normSearch('إسبريسو'), 'اسبريسو'); // إ→ا
assert.equal(normSearch('قهوة'), 'قهوه');
assert.equal(normSearch('فتلى'), 'فتلي');
assert.equal(normSearch('قَهْوَة'), 'قهوه');
assert.equal(normSearch('قهـــوة'), 'قهوه');
assert.equal(normSearch('Café'), 'cafe');
assert.equal(normSearch('١٢٣'), '123');
assert.equal(normSearch('  Whole   Milk! '), 'whole milk');

// Arabic: exact, ة/ه + hamza variants, joined words, typo, transposition, prefix
assert.ok(score(coffee, 'قهوة') > 0);
assert.ok(score(coffee, 'قهوه ابو عوف') > 0);
assert.ok(score(coffee, 'ابوعوف') > 0, 'joined multi-word name');
assert.ok(score(coffee, 'قهو') > 0, 'prefix');
assert.ok(score(coffee, 'قهوةة') > 0, 'one extra letter typo');
assert.ok(score(coffee, 'قهوؤ') > 0, 'ؤ→و then one-edit typo');
assert.ok(score(tea, 'شاي فتله') > 0);
assert.ok(score(milk, 'لبن 1 لتر') > 0, 'western digit matches Arabic-Indic');
assert.ok(score(milk, 'لبن كامل الدسم') > 0);
assert.equal(score(coffee, 'شاي'), 0, 'unrelated Arabic term excluded');
assert.equal(score(coffee, 'قهوة شاي'), 0, 'every query token must match');

// English: case, accent, typo, transposition, subsequence, multi-token
assert.ok(score(coffee, 'COFFEE') > 0);
assert.ok(score(coffee, 'cofee') > 0, 'missing letter');
assert.ok(score(coffee, 'coffeee') > 0, 'extra letter');
assert.ok(score(syrup, 'carmel syrup') > 0, 'missing letter in long token');
assert.ok(score(syrup, 'cafe roasters') > 0, 'accent-insensitive supplier');
assert.ok(score(coffee, 'abu coffee') > 0, 'tokens across fields');
assert.ok(score(milk, 'whole milk') > 0);
assert.equal(score(tea, 'coffee'), 0);
assert.equal(score(coffee, 'xyzqq'), 0, 'gibberish excluded');
assert.ok(score(coffee, 'co') > 0, 'short prefix still matches');

// Ranking: exact beats typo beats subsequence; name beats supplier-only
assert.ok(score(coffee, 'قهوة') > score(coffee, 'قهوةة'), 'exact > typo');
assert.ok(score(coffee, 'coffee') > score(coffee, 'cofee'), 'exact > typo (en)');
const supplierOnly = { name_ar: 'سكر', name_en: 'Sugar', supplier: 'Coffee House', unit: 'كجم' };
assert.ok(score(coffee, 'coffee') > score(supplierOnly, 'coffee'), 'name match > supplier match');
assert.ok(score(coffee, '') > 0, 'empty query keeps everything');

// Wiring guards: catalogView uses the scorer, supplier filter + sorts intact
assert.match(page, /catalogSearchScore\(p,q\)/);
assert.match(page, /!sup\|\|p\.supplier===sup/);
assert.match(page, /price_asc/);
assert.match(page, /stock_desc/);
assert.doesNotMatch(page, /name_ar\+' '\+p\.name_en\+' '\+p\.supplier\)\.toLowerCase\(\)\.includes\(q\)/);

console.log('catalog fuzzy search: ok');
