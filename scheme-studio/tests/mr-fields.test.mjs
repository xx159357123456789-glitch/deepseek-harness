import test from 'node:test';
import assert from 'node:assert/strict';
import { createMrSelection, validateMrPicks, formatMrPicks, populationOf, normalizeGtexSelection, formatGtexSelection, MR_MARKER, GTEX_MARKER } from '../mr-fields.js';
const a={key:'ebi:A::',source:'ebi',id:'A',trait:'Trait A',sex:'',population:'9172 European'};
const b={key:'ukb:B:female:b',source:'ukb',id:'B',trait:'Trait B',sex:'female'};
const tissues=[{id:'Whole Blood',en:'Whole Blood',zh:'全血'},{id:'Brain - Cortex',en:'Brain - Cortex',zh:'大脑 - 皮层'},{id:'Brain - Hippocampus',en:'Brain - Hippocampus',zh:'大脑 - 海马'}];
test('two distinct outcomes are required; duplicate strata cannot make the count',()=>{
 assert.throws(()=>validateMrPicks([a]),/两个/);
 assert.throws(()=>validateMrPicks([a,a]),/重复/);
 assert.throws(()=>validateMrPicks([a,b,{...b,key:'ukb:B:male:b',sex:'male'}]),/两个/);
 assert.throws(()=>validateMrPicks([b,{...b,key:'ukb:B:male:b',sex:'male'}]),/不同结局/);
 assert.deepEqual(validateMrPicks([a,b]),[a,b]);
});
test('draft changes cancel without altering confirmed picks, including first-time cancellation',()=>{
 const s=createMrSelection();s.open();s.toggle(a);s.cancel();assert.deepEqual(s.confirmed,[]);
 s.open();s.toggle(a);s.toggle(b);s.confirm();assert.deepEqual(s.confirmed,[a,b]);
 s.open();s.toggle(a);s.cancel();assert.deepEqual(s.confirmed,[a,b]);
 assert.deepEqual(s.open(),[a,b]);
});
test('selection survives source/search/page result replacement and has an explicit two-item limit',()=>{
 const s=createMrSelection();s.open();s.toggle(a);s.toggle(b);
 assert.deepEqual(s.draft,[a,b]);
 assert.throws(()=>s.toggle({...a,key:'finngen:C::',source:'finngen',id:'C'}),/两个/);
 s.toggle(a);assert.deepEqual(s.draft,[b]);assert.throws(()=>s.confirm(),/两个/);
 s.toggle(a);assert.deepEqual(s.confirm(),[b,a]);
});
test('MR text is the approved four-segment format: source, id, original trait, population; sex suffix only when non-both',()=>{
 assert.equal(formatMrPicks([a]),'EBI GWAS Catalog，A，Trait A，European');
 assert.equal(formatMrPicks([a,b]),'EBI GWAS Catalog，A，Trait A，European；UK Biobank，B，Trait B，European（female）');
 const both={...b,key:'ukb:B:both_sexes:b',sex:'both_sexes'};
 assert.equal(formatMrPicks([both]),'UK Biobank，B，Trait B，European');
 const ebiMulti={...a,population:'473513 European,153478 East Asian'};
 assert.equal(formatMrPicks([ebiMulti]),'EBI GWAS Catalog，A，Trait A，European,153478 East Asian');
 const noPop={...a,population:''};
 assert.equal(formatMrPicks([noPop]),'EBI GWAS Catalog，A，Trait A，未提供');
 const noTrait={...a,trait:''};
 assert.equal(formatMrPicks([noTrait]),'EBI GWAS Catalog，A，未提供，European');
 assert.doesNotMatch(formatMrPicks([a,b]),/GSE|测序|物种/);assert.notEqual(MR_MARKER,GTEX_MARKER);
});
test('population resolution keeps EBI original text, marks missing honestly, and labels FinnGen/UKB as owner-set default',()=>{
 assert.equal(populationOf(a),'European');
 assert.equal(populationOf({source:'ebi',population:'473513 European,153478 East Asian'}),'European,153478 East Asian');
 assert.equal(populationOf({source:'ebi',population:''}),'未提供');
 assert.equal(populationOf({source:'ebi',population:undefined}),'未提供');
 assert.equal(populationOf(b),'European');
 assert.equal(populationOf({source:'finngen',population:''}),'European');
});
test('GTEx is catalogue-bound, retains whole blood once and keeps brain details separate',()=>{
 const ids=normalizeGtexSelection(['Whole Blood','Brain - Cortex','Brain - Cortex','Brain - Hippocampus'],tissues);
 assert.deepEqual(ids,['Whole Blood','Brain - Cortex','Brain - Hippocampus']);
 const text=formatGtexSelection(ids,tissues);assert.equal(text.split('Whole Blood').length-1,1);
 assert.match(text,/Brain - Cortex/);assert.match(text,/Brain - Hippocampus/);
 assert.throws(()=>normalizeGtexSelection(['Imaginary Tissue'],tissues),/目录/);
 assert.throws(()=>normalizeGtexSelection([],tissues),/至少/);
});
