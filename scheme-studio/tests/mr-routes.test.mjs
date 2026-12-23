import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../serve.mjs';
import { createMrCatalog } from '../mr-catalog.mjs';
import { MR_MARKER, GTEX_MARKER, GEO_MARKER, formatMrPicks, formatGtexSelection } from '../mr-fields.js';
import { parseZip } from '../generate.mjs';
const evidence=process.env.MR_EVIDENCE_DIR || fileURLToPath(new URL('./mr-fixtures/output/',import.meta.url));
fs.mkdirSync(evidence,{recursive:true});
const catalog=createMrCatalog();
const templateId='孟德尔+转录组/7+ 转录组MR';
const first=[catalog.search({source:'ebi',query:'GCST009373'}).results[0],catalog.search({source:'finngen',query:'AB1TUBERCU_MILIARY'}).results[0]];
const second=[catalog.search({source:'ebi',query:'GCST009374'}).results[0],catalog.search({source:'finngen',query:'AB1_ACTINOMYCOSIS'}).results[0]];
const body=(picks=first,ids=['Brain - Cortex','Brain - Hippocampus'],geo='GSE999（合成人类，肺，合成病例/对照，bulk RNA-seq）')=>({templateId,values:{疾病:'合成疾病',表型:'合成表型','[疾病英文名]':'Synthetic disease','[表型英文名]':'Synthetic phenotype',[MR_MARKER]:'tampered text',[GTEX_MARKER]:'tampered tissue',[GEO_MARKER]:[geo]},datasets:{[GEO_MARKER]:[geo]},mrSelections:picks.map(p=>p.key),gtexTissues:ids,datasetSelections:[]});
async function withApp(t,options={}){
 const out=path.join(evidence,'server-output');fs.mkdirSync(out,{recursive:true});
 const app=createApp({outputDir:out,admissionStrict:false,companionMap:{},geoLibraryPath:fileURLToPath(new URL('./fixtures/geo-mini.jsonl',import.meta.url)),curatedLibraryPath:fileURLToPath(new URL('./fixtures/curated-mini.jsonl',import.meta.url)),llmFactory:()=>{throw Error('Offline synthetic verification: model calls disabled');},...options});
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>app.close(resolve)));
 const base=`http://127.0.0.1:${app.address().port}`;
 return {base,get:url=>fetch(base+url),post:payload=>fetch(base+'/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})};
}
test('MR and GTEx routes page locally, preserve strata and expose explicit empty/error responses',async t=>{
 const {get}=await withApp(t);
 for(const source of ['ebi','ukb','finngen']){const res=await get('/api/mr-catalog?source='+source+'&page=2&pageSize=10');assert.equal(res.status,200);const d=await res.json();assert.equal(d.results.length,10);assert.equal(d.page,2);assert.ok(d.total>1000);}
 const empty=await (await get('/api/mr-catalog?source=ebi&query=nonexistent_999_zz')).json();assert.equal(empty.total,0);
 const strata=await (await get('/api/mr-catalog?source=ukb&query=Age%20at%20recruitment')).json();assert.equal(new Set(strata.results.filter(r=>r.id==='age').map(r=>r.sex)).size,3);
 assert.equal((await get('/api/mr-catalog?source=alien')).status,400);assert.equal((await get('/api/mr-catalog?pageSize=101')).status,400);assert.equal((await get('/api/mr-catalog?page=-1')).status,400);
 const gtex=await (await get('/api/gtex-tissues')).json();assert.equal(gtex.tissues.length,48);
});
test('missing catalogue snapshots return 503 and never start the old workbench',async t=>{
 const {get,post}=await withApp(t,{mrCatalogDir:path.join(evidence,'missing-catalog')});
 for(const endpoint of ['/api/mr-catalog','/api/gtex-tissues']){const res=await get(endpoint);assert.equal(res.status,503);assert.match((await res.json()).error,/目录读取失败/);}
 assert.equal((await post(body())).status,503);
});
test('generation refuses insufficient/excess/duplicate/unknown MR choices and invalid GTEx',async t=>{
 const {post}=await withApp(t);
 const invalid=[{mrSelections:[]},{mrSelections:[first[0].key]},{mrSelections:[...first.map(p=>p.key),second[0].key]},{mrSelections:[first[0].key,first[0].key]},{mrSelections:['ebi:FAKE::',first[0].key]},{gtexTissues:[]},{gtexTissues:['Whole Blood']},{gtexTissues:['Alien']}];
 for(const patch of invalid){const res=await post({...body(),...patch});assert.equal(res.status,400,JSON.stringify(patch));assert.equal((await res.json()).ok,false);}
 const strata=catalog.search({source:'ukb',query:'Age at recruitment'}).results.filter(r=>r.id==='age');assert.equal((await post({...body(),mrSelections:strata.slice(0,2).map(r=>r.key)})).status,400);
});
test('real HTTP generation/download retains exact four-stage values then removes replaced choices',async t=>{
 const {post,get}=await withApp(t);const records=[];
 for(const [index,[picks,ids,geo]] of [[first,['Brain - Cortex','Brain - Hippocampus'],'GSE999（合成人类，肺，合成病例/对照，bulk RNA-seq）'],[second,['Liver'],'GSE888（合成人类，肝，合成分组，芯片）']].entries()){
  const payload=body(picks,ids,geo);const res=await post(payload);assert.equal(res.status,200);const generated=await res.json();
  const response=await get(generated.file);assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.length,generated.bytes);
  const xml=parseZip(bytes).find(e=>e.name==='word/document.xml').data.toString();
  const plain=xml.replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
  const form={mr:formatMrPicks(picks),gtex:formatGtexSelection(['Whole Blood',...ids],catalog.tissues()),geo};
  assert.ok(plain.includes(form.mr));assert.ok(plain.includes(form.gtex));assert.ok(plain.includes(form.geo));assert.ok(plain.includes('decode冰岛队列'));assert.equal(plain.split('Whole Blood').length-1,1);assert.doesNotMatch(plain,/tampered|\[MR结局数据集\]|\[GTEx组织\]|\[转录组数据集\]/);
  if(index===1)assert.doesNotMatch(plain,/GCST009373|AB1TUBERCU_MILIARY|Brain - Cortex|Brain - Hippocampus|GSE999/);
  const name=index===0?'synthetic-mr-brain.docx':'synthetic-mr-liver.docx';fs.writeFileSync(path.join(evidence,name),bytes);fs.writeFileSync(path.join(evidence,name+'.text.txt'),plain);
  records.push({scenario:index+1,form,request:payload,generated,download:name,bytes:bytes.length,wordText:plain});
 }
 fs.writeFileSync(path.join(evidence,'four-stage-values.json'),JSON.stringify({environment:'Node local HTTP + actual DOCX bytes; DOM/browser verification separate',scenarios:records},null,2)+'\n');
});
test('new browser modules and versioned imports resolve while website QA remains absent',async t=>{
 const {get}=await withApp(t);for(const url of ['/mr-ui.js','/mr-fields.js'])assert.equal((await get(url)).status,200);
 const script=await (await get('/app.js')).text();assert.match(script,/mr-ui\.js\?v=v20261203-integration-1/);assert.match(script,/mr-fields\.js\?v=v20261203-integration-1/);
 assert.equal((await get('/qa.js')).status,404);assert.equal((await get('/api/qa/generate-stream')).status,404);const html=await (await get('/')).text();assert.doesNotMatch(html,/id="qaMain"|data-nav="方案答疑"/);
});
test('MR recommend route validates input, degrades honestly without a model and never returns fabricated keys',async t=>{
 const {base}=await withApp(t);
 const call=async payload=>{const res=await fetch(base+'/api/mr-recommend',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});return {status:res.status,data:await res.json()};};
 for(const payload of [undefined,{},'text',{disease:''},{disease:'   '},{disease:'x'.repeat(201)}]){const {status,data}=await call(payload);assert.equal(status,400,JSON.stringify(payload));assert.equal(data.ok,false);}
 const {status,data}=await call({disease:'sepsis'});
 assert.equal(status,200);assert.equal(data.ok,true);assert.equal(data.mode,'fallback');assert.match(data.fallbackReason,/模型/);
 assert.ok(data.results.length>=1);assert.ok(data.results.length<=5);
 const keys=new Set(data.results.map(r=>r.record.key));
 for(const row of data.results){const resolved=catalog.lookup(row.record.key);assert.ok(resolved);assert.equal(row.record.id,resolved.id);assert.ok(!row.reason);}
 assert.ok(!keys.has('ebi:ROUTE_FABRICATED::'));
 const chinese=await call({disease:'脓毒症'});assert.equal(chinese.status,200);assert.equal(chinese.data.chineseNote,'需模型转译，当前英文检索');
});
test('MR recommend happy path with a stub model returns resolved European shortlist entries with reasons',async t=>{
 const sepsisRow=catalog.search({source:'ebi',query:'GCST90281177'}).results[0];
 const miliary=catalog.search({source:'finngen',query:'AB1TUBERCU_MILIARY'}).results[0];
 const llmFactory=()=>({chat:async messages=>{const message=String(messages?.[1]?.content||'');if(message.includes('GWAS目录英文检索词'))return JSON.stringify({terms:['Sepsis','Septicaemia']});return JSON.stringify({picks:[{key:sepsisRow.key,reason:'直接匹配脓毒症'},{key:'ebi:ROUTE_FABRICATED::',reason:'编造'}]});}});
 const {base}=await withApp(t,{llmFactory});
 const res=await fetch(base+'/api/mr-recommend',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({disease:'sepsis'})});
 assert.equal(res.status,200);const data=await res.json();
 assert.equal(data.ok,true);assert.equal(data.mode,'ai');assert.deepEqual(data.englishTerms,['Sepsis','Septicaemia']);
 assert.equal(data.dropped,1);assert.match(data.droppedNote,/丢弃1条目录外编号/);
 assert.equal(data.results.length,1);assert.equal(data.results[0].record.key,sepsisRow.key);assert.match(data.results[0].reason,/脓毒症/);
 assert.ok(!data.results.some(r=>r.record.key===miliary.key));
});
