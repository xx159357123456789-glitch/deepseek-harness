import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createMrCatalog } from '../mr-catalog.mjs';
import { MR_MARKER, GTEX_MARKER, createMrSelection, formatMrPicks, formatGtexSelection } from '../mr-fields.js';
import { openOutcomeDialog, buildMrField, mrRequestFields, bindMrGeneratedPreview } from '../mr-ui.js';
const { JSDOM }=createRequire(import.meta.url)(process.env.MR_TEST_JSDOM_MODULE || 'jsdom');
const catalog=createMrCatalog();
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const btn=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
function setup(t,fetchImpl){
 const dom=new JSDOM('<!doctype html><body><button id="opener">Open</button><div id="root"></div></body>',{url:'http://localhost/'});
 const old={document:globalThis.document,window:globalThis.window,fetch:globalThis.fetch};
 globalThis.document=dom.window.document;globalThis.window=dom.window;
 const calls=[];
 globalThis.fetch=async url=>{
  calls.push(String(url));
  if(fetchImpl)return fetchImpl(String(url));
  const u=new URL(url,'http://localhost');
  const data=u.pathname==='/api/gtex-tissues'?{tissues:catalog.tissues()}:catalog.search({source:u.searchParams.get('source'),query:u.searchParams.get('query'),page:Number(u.searchParams.get('page')),pageSize:Number(u.searchParams.get('pageSize'))});
  return {ok:true,json:async()=>({ok:true,...data})};
 };
 t.after(()=>{Object.assign(globalThis,old);dom.window.close();});
 return {dom,root:document.getElementById('root'),calls};
}
test('real DOM checkboxes persist across search, source and page; confirmation alone commits',async t=>{
 const {dom,calls}=setup(t);const selection=createMrSelection();let confirmed=0;
 openOutcomeDialog(selection,()=>confirmed++);await turn();
 let panel=document.querySelector('[role=dialog]');
 panel.querySelector('input[type=checkbox]').click();const first=selection.draft[0];
 btn(panel,'下一页').click();await turn();assert.equal(selection.draft[0].key,first.key);assert.match(panel.textContent,/已选 1 \/ 2/);
 const search=panel.querySelector('input[aria-label="MR疾病或编号搜索"]');search.value='nothing_999_impossible';panel.querySelector('form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await turn();assert.match(panel.textContent,/没有匹配/);assert.equal(selection.draft.length,1);
 search.value='';const source=panel.querySelector('select');source.value='finngen';source.dispatchEvent(new dom.window.Event('change'));await turn();panel.querySelector('input[type=checkbox]').click();assert.equal(selection.draft.length,2);assert.equal(selection.confirmed.length,0);
 btn(panel,'确认选择').click();assert.equal(confirmed,1);assert.equal(selection.confirmed.length,2);assert.equal(document.querySelector('[role=dialog]'),null);
 openOutcomeDialog(selection,()=>confirmed++);await turn();panel=document.querySelector('[role=dialog]');assert.equal(panel.querySelectorAll('input[type=checkbox]:checked').length,1);assert.match(panel.textContent,/已选列表（2\/2）/);
 btn(panel,'取消勾选').click();btn(panel,'取消').click();assert.equal(selection.confirmed.length,2);assert.equal(confirmed,1);
 assert.ok(calls.some(u=>u.includes('page=2')));assert.ok(calls.some(u=>u.includes('source=finngen')));
});
test('real UKB sex strata remain visible and cannot silently replace a draft or confirmed outcome',async t=>{
 const {dom}=setup(t);const strata=catalog.search({source:'ukb',query:'Age at recruitment'}).results.filter(r=>r.id==='age');assert.equal(strata.length,3);
 const second=catalog.search({source:'finngen',query:'AB1TUBERCU_MILIARY'}).results[0];
 const original=[strata.find(r=>r.sex==='female'),second];const selection=createMrSelection(original);
 openOutcomeDialog(selection,()=>assert.fail('cancel must preserve the original stratum'));await turn();
 const panel=document.querySelector('[role=dialog]');btn(panel,'取消勾选').click();
 const source=panel.querySelector('select');source.value='ukb';source.dispatchEvent(new dom.window.Event('change'));await turn();
 const search=panel.querySelector('input[aria-label="MR疾病或编号搜索"]');search.value='Age at recruitment';panel.querySelector('form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await turn();
 const female=panel.querySelector('input[aria-label="选择 age female"]'),male=panel.querySelector('input[aria-label="选择 age male"]');assert.ok(female);assert.ok(male);
 female.click();assert.equal(selection.draft.length,2);male.click();assert.equal(selection.draft.find(r=>r.id==='age').sex,'female');assert.match(panel.querySelector('[role=status]').textContent,/最多选择两个/);
 btn(panel,'取消勾选').click();
 male.click();assert.match(panel.querySelector('[role=status]').textContent,/不同结局ID/);assert.equal(selection.draft.length,1);assert.equal(btn(panel,'确认选择').disabled,true);assert.match(panel.textContent,/female/);assert.match(panel.textContent,/male/);
 btn(panel,'取消').click();assert.deepEqual(selection.confirmed,original);
});

test('first selection cancellation, Escape, and close button do not commit or leak a modal',async t=>{
 const {dom}=setup(t);const selection=createMrSelection();
 document.getElementById('opener').focus();
 openOutcomeDialog(selection,()=>assert.fail('cancel must not confirm'));await turn();document.querySelector('input[type=checkbox]').click();btn(document,'取消').click();assert.deepEqual(selection.confirmed,[]);assert.equal(document.activeElement.id,'opener');
 openOutcomeDialog(selection,()=>assert.fail());await turn();document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.deepEqual(selection.confirmed,[]);assert.equal(document.querySelector('.mr-overlay'),null);
 openOutcomeDialog(selection,()=>assert.fail());await turn();document.querySelector('[aria-label="关闭MR弹窗"]').click();assert.equal(document.querySelector('.mr-overlay'),null);
});
test('missing MR metadata and catalogue read failures are visible, never fabricated',async t=>{
 let fail=false;const row={key:'ebi:TEST::',source:'ebi',id:'TEST',trait:'',population:'',sex:'',cases:null,controls:null};
 setup(t,async()=>fail?{ok:false,json:async()=>({ok:false,error:'目录离线'})}:{ok:true,json:async()=>({ok:true,results:[row],total:1,page:1,pages:1})});
 const selection=createMrSelection();openOutcomeDialog(selection,()=>{});await turn();assert.equal([...document.querySelectorAll('td')].filter(td=>td.textContent==='未提供').length,5);
 fail=true;btn(document,'搜索').click();await turn();assert.match(document.querySelector('[role=status]').textContent,/MR目录读取失败/);assert.match(document.querySelector('[role=status]').textContent,/不会启用旧服务/);assert.ok(btn(document,'重试读取目录'));
});
test('GTEx form searches all 48 details and independently serializes selected IDs with whole blood once',async t=>{
 const {dom,root,calls}=setup(t);let changes=0;
 root.append(buildMrField({key:'gtex',param:GTEX_MARKER,name:'GTEx'},()=>changes++));await turn();
 assert.equal(root.querySelectorAll('input[type=checkbox]').length,48);assert.equal(root.querySelector('input[value="Whole Blood"]').disabled,true);
 root.querySelector('input[value="Brain - Cortex"]').click();root.querySelector('input[value="Brain - Hippocampus"]').click();
 const payload=mrRequestFields(root);assert.deepEqual(payload.gtexTissues,['Whole Blood','Brain - Cortex','Brain - Hippocampus']);
 assert.equal(root.querySelector('input[type=hidden]').value.split('Whole Blood').length-1,1);
 const search=root.querySelector('input[type=search]');search.value='大脑';search.dispatchEvent(new dom.window.Event('input'));assert.ok(root.querySelectorAll('input[type=checkbox]').length>1);assert.deepEqual(mrRequestFields(root),payload);
 btn(root,'移除').click();assert.deepEqual(mrRequestFields(root).gtexTissues,['Whole Blood','Brain - Hippocampus']);assert.ok(changes>=4);assert.ok(calls.every(u=>u==='/api/gtex-tissues'));
});
test('GTEx read failure stays explicit and cannot fall back to AI or a free-text tissue',async t=>{
 const {root,calls}=setup(t,async()=>({ok:false,json:async()=>({ok:false,error:'bad snapshot'})}));
 root.append(buildMrField({key:'g',param:GTEX_MARKER,name:'GTEx'},()=>{}));await turn();assert.match(root.textContent,/GTEx目录读取失败/);assert.match(root.textContent,/不会交AI自由填写/);assert.equal(root.querySelector('input[type=hidden]').value,'');assert.equal(calls.length,1);
});
test('confirmed MR field removal clears payload and displayed preview value without touching ordinary tissue',async t=>{
 const {root}=setup(t);root.append(buildMrField({key:'m',param:MR_MARKER,name:'MR'},()=>{}));
 const ordinary=document.createElement('input');ordinary.value='肺组织';ordinary.dataset.param='[组织]';root.append(ordinary);
 btn(root,'选择MR数据集').click();await turn();let panel=document.querySelector('[role=dialog]');panel.querySelectorAll('input[type=checkbox]')[0].click();panel.querySelectorAll('input[type=checkbox]')[1].click();btn(panel,'确认选择').click();assert.equal(mrRequestFields(root).mrSelections.length,2);
 btn(root,'移除').click();assert.equal(mrRequestFields(root).mrSelections.length,1);assert.equal(ordinary.value,'肺组织');assert.equal(root.querySelector('input[type=hidden]').value.split('；').length,1);
});
test('generated Word preview rebinds typed values even without placeholder highlights',t=>{
 const {root}=setup(t);const picks=[catalog.search({source:'ebi',query:'GCST009373'}).results[0],catalog.search({source:'finngen',query:'AB1TUBERCU_MILIARY'}).results[0]];
 const mr=formatMrPicks(picks),gt=formatGtexSelection(['Whole Blood','Brain - Cortex','Brain - Hippocampus'],catalog.tissues()),geo='GSE999（合成数据）';
 for(const line of [`MR_id：${mr}`,`GEO数据集：${geo}`,`eQTLGen+GTEx（${gt}）+pQTL（decode冰岛队列）`]){const p=document.createElement('p');p.textContent=line;root.append(p);}
 const bindings=bindMrGeneratedPreview(root,{[MR_MARKER]:mr,[GTEX_MARKER]:gt,'[转录组数据集]':[geo]});assert.equal(bindings.size,3);for(const recs of bindings.values())assert.equal(recs.length,1);
 bindings.get(GTEX_MARKER)[0].span.textContent='全血组织（Whole Blood）+肝脏（Liver）';assert.doesNotMatch(root.textContent,/Brain - Cortex|Brain - Hippocampus/);assert.match(root.textContent,/decode冰岛队列/);assert.match(root.textContent,/GSE999/);
});
test('AI recommend is click-triggered only and its shortlist toggles the existing draft transaction',async t=>{
 let recommendCalls=0;const sepsisRow=catalog.search({source:'ebi',query:'GCST90281177'}).results[0];
 setup(t,async url=>{
  if(url==='/api/mr-recommend'){recommendCalls++;return {ok:true,json:async()=>({ok:true,mode:'ai',dropped:1,droppedNote:'已丢弃1条目录外编号（防幻觉闸）',englishTerms:['Sepsis'],results:[{record:sepsisRow,reason:'与脓毒症直接对应'}]})};}
  const u=new URL(url,'http://localhost');
  const data=u.pathname==='/api/gtex-tissues'?{tissues:catalog.tissues()}:catalog.search({source:u.searchParams.get('source'),query:u.searchParams.get('query'),page:Number(u.searchParams.get('page')),pageSize:Number(u.searchParams.get('pageSize'))});
  return {ok:true,json:async()=>({ok:true,...data})};
 });
 const selection=createMrSelection();let confirmed=0;
 openOutcomeDialog(selection,()=>confirmed++);await turn();
 const panel=document.querySelector('[role=dialog]');
 assert.equal(recommendCalls,0);
 const open=btn(panel,'AI推荐');assert.ok(open);assert.equal(open.getAttribute('aria-label'),'AI推荐MR结局');
 const search=panel.querySelector('input[aria-label="MR疾病或编号搜索"]');search.value='sepsis';
 open.click();await turn();
 assert.equal(recommendCalls,1);
 const row=panel.querySelector('input[aria-label="推荐 GCST90281177"]');assert.ok(row);
 assert.match(panel.textContent,/与脓毒症直接对应/);assert.match(panel.textContent,/丢弃1条目录外编号/);assert.match(panel.textContent,/欧洲人群默认/);
 row.click();assert.equal(selection.draft.length,1);assert.equal(selection.draft[0].key,sepsisRow.key);assert.equal(row.checked,true);
 panel.querySelectorAll('.mr-results input[type=checkbox]')[0].click();assert.equal(selection.draft.length,2);
 btn(panel,'确认选择').click();assert.equal(confirmed,1);assert.equal(selection.confirmed.length,2);assert.equal(document.querySelector('[role=dialog]'),null);
 assert.equal(selection.confirmed.some(p=>p.key===sepsisRow.key),true);
});
for (const outcome of ['success', 'failure']) {
 test(`AI recommend immediately shows accessible loading feedback and restores after ${outcome}`,async t=>{
  let resolveRecommend;
  const pending=new Promise(resolve=>{resolveRecommend=resolve;});
  const record=catalog.search({source:'ebi',query:'GCST90281177'}).results[0];
  const response=outcome==='success'
   ?{ok:true,json:async()=>({ok:true,mode:'ai',results:[{record,reason:'与脓毒症直接对应'}]})}
   :{ok:false,json:async()=>({ok:false,error:'推荐服务离线'})};
  const {calls}=setup(t,async url=>{
   if(url==='/api/mr-recommend')return pending;
   return {ok:true,json:async()=>({ok:true,results:[],total:0,page:1,pages:1})};
  });
  const selection=createMrSelection();openOutcomeDialog(selection,()=>{});await turn();
  const panel=document.querySelector('[role=dialog]');
  panel.querySelector('input[aria-label="MR疾病或编号搜索"]').value='sepsis';
  const recommend=btn(panel,'AI推荐');
  try {
   recommend.click();
   assert.match(recommend.textContent,/推荐中/);
   assert.equal(recommend.disabled,true);
   assert.equal(recommend.hidden,false);
   assert.equal(recommend.getAttribute('aria-busy'),'true');
   assert.match(recommend.getAttribute('aria-label'),/推荐中/);
   const liveStatus=panel.querySelector('.mr-recommend [role=status]');assert.ok(liveStatus);
   assert.equal(liveStatus.hidden,false);
   assert.match(liveStatus.textContent,/正在.*sepsis.*推荐/);
   assert.match(liveStatus.textContent,/最多两个模型请求.*转译.*排序/);
   assert.doesNotMatch(liveStatus.textContent,/仅此一次模型调用/);
   recommend.click();assert.equal(calls.filter(url=>url==='/api/mr-recommend').length,1);
  } finally { resolveRecommend(response);await turn(); }
  assert.equal(recommend.textContent,'AI推荐');assert.equal(recommend.disabled,false);
  assert.notEqual(recommend.getAttribute('aria-busy'),'true');
  assert.equal(recommend.getAttribute('aria-label'),'AI推荐MR结局');
  const liveStatus=panel.querySelector('.mr-recommend [role=status]');
  if(outcome==='success'){
   assert.match(liveStatus.textContent,/AI推荐 1 条/);
   assert.ok(panel.querySelector('input[aria-label="推荐 GCST90281177"]'));
   assert.match(panel.textContent,/与脓毒症直接对应/);
  }else{
   assert.match(liveStatus.textContent,/AI推荐失败：推荐服务离线/);
   assert.match(liveStatus.textContent,/可再次点击重试；不会自动重试/);
   assert.equal(panel.querySelectorAll('.mr-recommend input[type=checkbox]').length,0);
  }
  assert.equal(selection.draft.length,0);assert.equal(selection.confirmed.length,0);
 });
}
test('AI recommend degradation and errors stay explicit and never fabricate entries',async t=>{
 setup(t,async url=>{
  if(url==='/api/mr-recommend'){return {ok:true,json:async()=>({ok:true,mode:'fallback',fallbackReason:'模型检索词翻译失败（模型离线）',chineseNote:'需模型转译，当前英文检索',dropped:0,englishTerms:['脓毒症'],results:[{record:catalog.search({source:'finngen',query:'AB1TUBERCU_MILIARY'}).results[0]}]})};}
  const u=new URL(url,'http://localhost');
  const data=u.pathname==='/api/gtex-tissues'?{tissues:catalog.tissues()}:catalog.search({source:u.searchParams.get('source'),query:u.searchParams.get('query'),page:Number(u.searchParams.get('page')),pageSize:Number(u.searchParams.get('pageSize'))});
  return {ok:true,json:async()=>({ok:true,...data})};
 });
 const selection=createMrSelection();
 openOutcomeDialog(selection,()=>{});await turn();
 const panel=document.querySelector('[role=dialog]');
 const search=panel.querySelector('input[aria-label="MR疾病或编号搜索"]');search.value='脓毒症';
 btn(panel,'AI推荐').click();await turn();
 assert.match(panel.textContent,/本地规则排序（降级：模型检索词翻译失败（模型离线））/);assert.match(panel.textContent,/需模型转译，当前英文检索/);assert.match(panel.textContent,/欧洲人群默认/);
 assert.ok(panel.querySelector('input[aria-label="推荐 AB1TUBERCU_MILIARY"]'));
 search.value='';btn(panel,'AI推荐').click();await turn();
 assert.match(panel.textContent,/请先在搜索框或表单疾病字段填写疾病名称/);
});
test('failed AI recommend HTTP keeps the modal draft untouched and offers manual retry',async t=>{
 setup(t,async url=>{
  if(url==='/api/mr-recommend')return {ok:false,json:async()=>({ok:false,error:'MR推荐失败'})};
  const u=new URL(url,'http://localhost');
  const data=u.pathname==='/api/gtex-tissues'?{tissues:catalog.tissues()}:catalog.search({source:u.searchParams.get('source'),query:u.searchParams.get('query'),page:Number(u.searchParams.get('page')),pageSize:Number(u.searchParams.get('pageSize'))});
  return {ok:true,json:async()=>({ok:true,...data})};
 });
 const selection=createMrSelection();
 openOutcomeDialog(selection,()=>{});await turn();
 const panel=document.querySelector('[role=dialog]');
 panel.querySelector('input[aria-label="MR疾病或编号搜索"]').value='sepsis';
 btn(panel,'AI推荐').click();await turn();
 assert.match(panel.textContent,/AI推荐失败：MR推荐失败/);assert.match(panel.textContent,/不会自动重试/);
 assert.equal(selection.draft.length,0);assert.ok(btn(panel,'AI推荐'));assert.equal(btn(panel,'AI推荐').disabled,false);
});

test('AI recommendation reads the actual unbracketed disease form field when search is empty', async t => {
 setup(t);
 const disease = document.createElement('input'); disease.dataset.param = '疾病'; disease.value = '脓毒症'; document.body.append(disease);
 const fallback = globalThis.fetch; let payload;
 globalThis.fetch = async (url, options) => {
  if (url !== '/api/mr-recommend') return fallback(url, options);
  payload = JSON.parse(options.body);
  return { ok: true, json: async () => ({ ok: true, mode: 'fallback', fallbackReason: 'offline', results: [], emptyReason: '没有推荐结果' }) };
 };
 openOutcomeDialog(createMrSelection(), () => {}); await turn();
 btn(document.querySelector('[role=dialog]'), 'AI推荐').click(); await turn();
 assert.deepEqual(payload, { disease: '脓毒症' });
});
