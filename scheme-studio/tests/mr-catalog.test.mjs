import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMrCatalog, applyMrRequest } from '../mr-catalog.mjs';
import { normalizeRows } from '../scripts/build-mr-catalog.mjs';
import { MR_MARKER, GTEX_MARKER, GEO_MARKER } from '../mr-fields.js';
import { paramCellsOf, datasetCellGroup, datasetSurveyBlock, gateState, planSurveyFill } from '../app.js';
import { generateDocx, parseZip } from '../generate.mjs';
import { docxXmlToEditorHtml } from '../editor.js';
const catalog=createMrCatalog();
const manifest=JSON.parse(fs.readFileSync(new URL('../../assets/scheme/manifest.json',import.meta.url),'utf8'));
const template=manifest.find(t=>t.id==='孟德尔+转录组/7+ 转录组MR');
const paragraphText=buf=>parseZip(buf).find(e=>e.name==='word/document.xml').data.toString().replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');

test('normalizer distinguishes UKB sex strata, removes invalid IDs and exact duplicate rows',()=>{
 const row={'Phenotype Code':'age','Phenotype Description':'Age','Sex':'female','File':'age.female'};
 const result=normalizeRows('ukb',[row,row,{...row,Sex:'male',File:'age.male'},{'Phenotype Code':'N/A'},{}]);
 assert.equal(result.report.validRecords,2);assert.equal(result.report.exactDuplicates,1);assert.equal(result.report.invalidId,2);assert.equal(result.report.duplicateIdGroups,1);
 assert.notEqual(result.records[0].key,result.records[1].key);assert.equal(result.records[0].population,'');
});
test('Excel serial date becomes actual publication year, not a Unix millisecond year',()=>{
 const {records}=normalizeRows('ebi',[{accessionId:'TEST',reportedTrait:'Trait',publicationDate:43791}]);assert.equal(records[0].year,2019);
});
test('all three real public snapshots contain the probed valid counts and bounded pages',()=>{
 const expected={ebi:96245,ukb:11912,finngen:2469};
 for(const [source,total] of Object.entries(expected)){const page=catalog.search({source,page:2,pageSize:10});assert.equal(page.total,total);assert.equal(page.results.length,10);assert.equal(page.page,2);assert.ok(page.results.every(r=>r.source===source&&r.id&&r.sourceRow>=2));}
});
test('case-insensitive ID/trait search and empty results are explicit',()=>{
 const e=catalog.search({source:'ebi',query:'gcst009373'});assert.equal(e.total,1);assert.equal(e.results[0].id,'GCST009373');
 assert.ok(catalog.search({source:'ukb',query:'Age at recruitment'}).total>=3);
 const empty=catalog.search({source:'finngen',query:'THIS_CANNOT_MATCH_ANY_PUBLIC_RECORD_999'});assert.equal(empty.total,0);assert.deepEqual(empty.results,[]);
});
test('lookup is the anti-hallucination gate: real keys resolve, fabricated keys return null',()=>{
 const real=catalog.search({source:'ebi',query:'GCST009373'}).results[0];
 assert.equal(catalog.lookup(real.key),real);
 assert.equal(catalog.lookup('ebi:FAKE_KEY::'),null);
 assert.equal(catalog.lookup('alien:SOURCE::'),null);
 assert.equal(catalog.lookup(''),null);
 assert.equal(catalog.lookup(null),null);
 assert.equal(catalog.lookup(123),null);
 assert.equal(catalog.lookup('x'.repeat(1501)),null);
});
test('GTEx contains exactly 48 unique bilingual details including 13 brain subdivisions',()=>{
 const list=catalog.tissues();assert.equal(list.length,48);assert.equal(new Set(list.map(t=>t.id)).size,48);assert.equal(list.filter(t=>t.en.startsWith('Brain - ')).length,13);assert.equal(list.filter(t=>t.id==='Whole Blood').length,1);assert.ok(list.every(t=>t.en&&t.zh&&t.sourceRow>=2));
});
test('target field semantics stay separate; other five family entries retain original semantics',()=>{
 const cells=paramCellsOf(template);for(const param of [MR_MARKER,GTEX_MARKER,GEO_MARKER])assert.ok(cells.some(c=>c.param===param&&!c.aiDraft));
 assert.equal(datasetCellGroup(MR_MARKER),null);assert.equal(datasetSurveyBlock(MR_MARKER),null);assert.equal(datasetCellGroup(GTEX_MARKER),null);assert.equal(datasetCellGroup(GEO_MARKER),GEO_MARKER);
 assert.equal(cells.find(c=>c.param===MR_MARKER).groupKey,'mr');assert.equal(cells.find(c=>c.param===GEO_MARKER).groupKey,'transcriptome');
 const family=manifest.filter(t=>t.level1==='孟德尔+转录组');assert.equal(family.length,6);assert.equal(family.filter(t=>t.userMarkers.includes(MR_MARKER)).length,1);
});
test('gate rejects a single outcome and whole-blood-only, while ordinary GEO stays unchanged',()=>{
 const cells=[{param:MR_MARKER,name:'MR'},{param:GTEX_MARKER,name:'GTEx'}];
 assert.equal(gateState(cells,['one','全血']).canGenerate,false);
 assert.equal(gateState(cells,['one；two','全血+脑']).canGenerate,true);
 assert.equal(gateState([{param:'[数据集]',name:'数据集'}],['GSE999（human）']).canGenerate,true);
});
test('canonical selected values override tampered MR/GTEx display strings, not GEO or ordinary tissue',()=>{
 const e=catalog.search({source:'ebi',query:'GCST009373'}).results[0],f=catalog.search({source:'finngen',query:'AB1TUBERCU_MILIARY'}).results[0];
 const values={[MR_MARKER]:'GSE999 should not appear',[GTEX_MARKER]:'Imaginary tissue',[GEO_MARKER]:'GSE999（合成人类，肺，病例/对照，bulk RNA-seq）','[组织]':'普通组织'};
 applyMrRequest(template,{mrSelections:[e.key,f.key],gtexTissues:['Whole Blood','Brain - Cortex','Brain - Hippocampus','Whole Blood']},values,catalog);
 assert.match(values[MR_MARKER],/GCST009373/);assert.match(values[GTEX_MARKER],/Brain - Cortex/);assert.equal(values['[组织]'],'普通组织');assert.match(values[GEO_MARKER],/^GSE999/);assert.equal(values[GTEX_MARKER].split('Whole Blood').length-1,1);
 assert.throws(()=>applyMrRequest(template,{mrSelections:[e.key,e.key],gtexTissues:['Liver']},{},catalog),/重复/);
 assert.throws(()=>applyMrRequest(template,{mrSelections:[e.key,f.key],gtexTissues:['Alien']},{},catalog),/目录/);
});
test('real target Word and editor HTML contain independent MR/GEO/GTEx values, no placeholders or pQTL changes',()=>{
 const picks=[catalog.search({source:'ebi',query:'GCST009373'}).results[0],catalog.search({source:'finngen',query:'AB1TUBERCU_MILIARY'}).results[0]];
 const geo='GSE999（合成人类，肺，合成病例/对照，bulk RNA-seq）';
 const values={疾病:'合成疾病',表型:'合成表型','[疾病英文名]':'Synthetic disease','[表型英文名]':'Synthetic phenotype',[GEO_MARKER]:geo};
 applyMrRequest(template,{mrSelections:picks.map(p=>p.key),gtexTissues:['Brain - Cortex','Brain - Hippocampus']},values,catalog);
 const bytes=generateDocx(fs.readFileSync(new URL('../../assets/scheme/templates/'+template.relativePath,import.meta.url)),template,values,null,{[GEO_MARKER]:[geo]});
 const xml=parseZip(bytes).find(e=>e.name==='word/document.xml').data.toString(),text=paragraphText(bytes),html=docxXmlToEditorHtml(xml);
 for(const value of ['GCST009373','AB1TUBERCU_MILIARY','GSE999','Brain - Cortex','Brain - Hippocampus','decode冰岛队列']){assert.ok(text.includes(value),value);assert.ok(html.includes(value),value);}
 assert.match(text,/MR_id：EBI GWAS Catalog，GCST009373，Parkinson's disease in GBA mutation carriers，European；FinnGen R12，AB1TUBERCU_MILIARY，Miliary tuberculosis，European/);assert.match(text,/GEO数据集：GSE999/);assert.equal(text.split('Whole Blood').length-1,1);assert.doesNotMatch(text,/\[MR结局数据集\]|\[GTEx组织\]|\[转录组数据集\]|\[某一组织\]/);assert.doesNotMatch(text,/（female）|（male）/);
});
test('modifying/removing choices replaces values without residual tissue, outcome or GEO rows',()=>{
 const picks=[catalog.search({source:'ebi',query:'GCST009374'}).results[0],catalog.search({source:'finngen',query:'AB1_ACTINOMYCOSIS'}).results[0]];
 const geo='GSE888（合成人类，肝，合成分组，芯片）',values={疾病:'合成疾病',表型:'合成表型','[疾病英文名]':'Synthetic disease','[表型英文名]':'Synthetic phenotype',[GEO_MARKER]:geo};
 applyMrRequest(template,{mrSelections:picks.map(p=>p.key),gtexTissues:['Liver']},values,catalog);
 const text=paragraphText(generateDocx(fs.readFileSync(new URL('../../assets/scheme/templates/'+template.relativePath,import.meta.url)),template,values,null,{[GEO_MARKER]:[geo]}));
 assert.match(text,/GCST009374/);assert.match(text,/AB1_ACTINOMYCOSIS/);assert.match(text,/GSE888/);assert.match(text,/Liver/);assert.doesNotMatch(text,/GCST009373|AB1TUBERCU_MILIARY|GSE999|Brain - Cortex|Brain - Hippocampus/);
});
test('ordinary GEO survey still plans only its independent target',()=>{
 const out=planSurveyFill([{gse:'GSE999',pick:GEO_MARKER,species:'human',tissue:'lung',groups:'synthetic',seqType:'bulk'}],{targets:[{key:GEO_MARKER}]});assert.ok(out[GEO_MARKER]);assert.equal(out[MR_MARKER],undefined);assert.equal(out[GTEX_MARKER],undefined);
});
