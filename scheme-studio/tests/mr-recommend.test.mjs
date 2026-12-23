import test from 'node:test';
import assert from 'node:assert/strict';
import { createMrCatalog } from '../mr-catalog.mjs';
import { MR_RANK_WEIGHTS, MR_RECOMMEND_LIMIT, MR_RECOMMEND_CANDIDATE_CAP, isChineseText, europeanEligible, rankMrMatches, collectCandidates, buildTranslatePrompt, buildRerankPrompt, parseTranslatedTerms, parseRecommendPicks, runMrRecommendation } from '../mr-recommend.mjs';
const catalog=createMrCatalog();

test('one recommendation click uses two model requests on success and one when translation fails', async () => {
 let calls = 0;
 const success = await runMrRecommendation({ diseaseText: 'sepsis', catalog, llmFactory: () => ({ chat: async () => {
  calls++;
  return JSON.stringify(calls === 1 ? { terms: ['sepsis'] } : { picks: [{ key: catalog.search({ source: 'ebi', query: 'GCST90281177' }).results[0].key, reason: '目录匹配' }] });
 } }), timeoutMs: 5000 });
 assert.equal(success.mode, 'ai'); assert.equal(calls, 2);
 calls = 0;
 const fallback = await runMrRecommendation({ diseaseText: 'sepsis', catalog, llmFactory: () => ({ chat: async () => { calls++; throw Error('offline stub'); } }), timeoutMs: 5000 });
 assert.equal(fallback.mode, 'fallback'); assert.equal(calls, 1);
});
const byId=(source,q)=>catalog.search({source,query:q,page:1,pageSize:10}).results[0];
const sepsis=byId('ebi','GCST90281177');
const miliary=byId('finngen','AB1TUBERCU_MILIARY');
const jsonText=value=>async()=>JSON.stringify(value);
const chatOf=(...replies)=>{const queue=[...replies];return async()=>{if(!queue.length)throw Error('unexpected extra call');const next=queue.shift();return typeof next==='function'?next():next;};};

test('ranking weights match the recorded retrieval experiments and leading-word beats incidental mentions',()=>{
 assert.equal(MR_RANK_WEIGHTS.startsWord,60);assert.equal(MR_RANK_WEIGHTS.traitContains,40);assert.equal(MR_RANK_WEIGHTS.idContains,10);assert.equal(MR_RANK_WEIGHTS.european,8);assert.equal(MR_RANK_WEIGHTS.logSample,3);assert.equal(MR_RANK_WEIGHTS.bothSexes,5);assert.equal(MR_RANK_WEIGHTS.lengthPenalty,0.15);assert.equal(MR_RECOMMEND_LIMIT,5);assert.ok(MR_RECOMMEND_CANDIDATE_CAP>=40);
 const rows=[{key:'a',source:'ebi',id:'A1',trait:'Adverse response (Sepsis mention)',population:'360 European',sex:'',cases:null,controls:null},{key:'b',source:'ebi',id:'A2',trait:'Critical sepsis',population:'431365 European',sex:'',cases:null,controls:null},{key:'c',source:'ebi',id:'A3',trait:'Sepsis shock',population:'9172 Asian',sex:'',cases:null,controls:null}];
 const ranked=rankMrMatches(rows,'sepsis');
 assert.equal(ranked[0].key,'b');assert.ok(ranked.findIndex(r=>r.key==='b')<ranked.findIndex(r=>r.key==='a'));
 assert.equal(isChineseText('脓毒症'),true);assert.equal(isChineseText('sepsis'),false);
 assert.equal(europeanEligible({source:'ebi',population:'473513 European,153478 East Asian'}),true);
 assert.equal(europeanEligible({source:'ebi',population:'153478 East Asian'}),false);
 assert.equal(europeanEligible({source:'ebi',population:''}),false);
 assert.equal(europeanEligible({source:'ukb',population:''}),true);
 assert.equal(europeanEligible({source:'finngen',population:''}),true);
});

test('candidate collection merges three real sources, dedupes and honours the cap',()=>{
 const rows=collectCandidates(catalog,['sepsis'],10);
 assert.ok(rows.length<=10);assert.equal(new Set(rows.map(r=>r.key)).size,rows.length);
 const multi=collectCandidates(catalog,['GCST009373','AB1TUBERCU_MILIARY'],400);
 assert.ok(multi.some(r=>r.id==='GCST009373'));assert.ok(multi.some(r=>r.id==='AB1TUBERCU_MILIARY'));
});

test('prompts and parsers tolerate fences/prose, cap items and never trust non-string junk',()=>{
 assert.match(buildTranslatePrompt('脓毒症'),/GWAS目录英文检索词/);assert.match(buildTranslatePrompt('脓毒症'),/脓毒症/);
 assert.match(buildRerankPrompt('脓毒症',['sepsis'],[sepsis]),/key=/);assert.match(buildRerankPrompt('脓毒症',['sepsis'],[sepsis]),/禁止编造/);
 assert.deepEqual(parseTranslatedTerms('```json\n{"terms":["Sepsis","Septicaemia","Sepsis"]}\n```')['length'],2);
 assert.deepEqual(parseTranslatedTerms('前置散文 {"terms":"Sepsis, septicaemia"} 后置'),['Sepsis','septicaemia']);
 assert.equal(parseTranslatedTerms('{"keywords":["wrong"]}')===null||Array.isArray(parseTranslatedTerms('{"keywords":["wrong"]}')),true);
 assert.equal(parseRecommendPicks('{"picks":[{"key":"ebi:A::"},{"key":"ebi:A::"},{"key":"finngen:B::","reason":"r"}]}').length,2);
 assert.equal(parseRecommendPicks('{"picks":[]}'),null);
 assert.equal(parseRecommendPicks('完全不是JSON'),null);
 const many=parseRecommendPicks(JSON.stringify({picks:Array.from({length:8},(_,i)=>({key:'k'+i}))}));assert.equal(many.length,MR_RECOMMEND_LIMIT);
});

test('happy AI path with stub model: translate, rerank, reasons, fabricated keys dropped and shown',async()=>{
 const chat=chatOf(
  jsonText({terms:['Sepsis','Septicaemia']}),
  jsonText({picks:[{key:sepsis.key,reason:'与脓毒症直接对应的大样本欧洲GWAS'},{key:miliary.key,reason:'感染结局备选'},{key:'ebi:TOTALLY_FABRICATED::',reason:'编造条目'}]})
 );
 const out=await runMrRecommendation({diseaseText:'脓毒症',catalog,llmFactory:()=>({chat}),timeoutMs:5000});
 assert.equal(out.mode,'ai');assert.equal(out.dropped,1);
 assert.deepEqual(out.englishTerms,['Sepsis','Septicaemia']);
 assert.equal(out.results.length,2);assert.equal(out.results[0].record.key,sepsis.key);assert.match(out.results[0].reason,/脓毒症/);
 assert.match(out.droppedNote,/丢弃1条目录外编号/);
});

test('all fabricated picks degrade to honest local rule ranking with the drop count',async()=>{
 const chat=chatOf(jsonText({terms:['Sepsis']}),jsonText({picks:[{key:'ebi:FABRICATED_ONE::',reason:'x'},{key:'ukb:FABRICATED_TWO::',reason:'y'}]}));
 const out=await runMrRecommendation({diseaseText:'sepsis',catalog,llmFactory:()=>({chat}),timeoutMs:5000});
 assert.equal(out.mode,'fallback');assert.match(out.fallbackReason,/均不在目录内/);assert.match(out.fallbackReason,/丢弃2条/);
 assert.ok(out.results.length>0);assert.ok(out.results.every(r=>r.record.key));assert.equal(out.dropped,0);
});

test('model failure degrades to local ranking; Chinese input states the translation boundary',async()=>{
 const out=await runMrRecommendation({diseaseText:'sepsis',catalog,llmFactory:()=>({chat:async()=>{throw Error('模型离线');}}),timeoutMs:5000});
 assert.equal(out.mode,'fallback');assert.match(out.fallbackReason,/模型检索词翻译失败/);assert.match(out.fallbackReason,/模型离线/);
 assert.ok(out.results.some(r=>r.record.id==='GCST90281177'));
 const chinese=await runMrRecommendation({diseaseText:'脓毒症',catalog,llmFactory:()=>({chat:async()=>{throw Error('模型离线');}}),timeoutMs:5000});
 assert.equal(chinese.mode,'fallback');assert.equal(chinese.chineseNote,'需模型转译，当前英文检索');assert.equal(chinese.englishTerms.length,1);
});

test('degraded local ranking honours the same Europe default as the AI path',async()=>{
 const fail=()=>({chat:async()=>{throw Error('模型离线');}});
 const mixed=await runMrRecommendation({diseaseText:'intracerebral hemorrhage',catalog,llmFactory:fail,timeoutMs:5000});
 assert.equal(mixed.mode,'fallback');assert.ok(mixed.results.length>=1);
 assert.ok(mixed.results.every(r=>europeanEligible(r.record)));
 assert.ok(!mixed.results.some(r=>r.record.id==='GCST90018650'),'East-Asian-only EBI record must stay out of the degraded shortlist');
 const empty=await runMrRecommendation({diseaseText:'GCST90018650',catalog,llmFactory:fail,timeoutMs:5000});
 assert.equal(empty.mode,'fallback');assert.equal(empty.results.length,0);assert.match(empty.emptyReason,/没有符合欧洲默认/);assert.match(empty.fallbackReason,/模型/);
});

test('model timeout degrades instead of erroring; missing query is an explicit 400-class error',async()=>{
 const out=await runMrRecommendation({diseaseText:'sepsis',catalog,llmFactory:()=>({chat:()=>new Promise(()=>{})}),timeoutMs:40});
 assert.equal(out.mode,'fallback');assert.match(out.fallbackReason,/超时/);
 await assert.rejects(()=>runMrRecommendation({diseaseText:'   ',catalog,llmFactory:()=>({chat:chatOf()})}),/请先填写疾病名称/);
 await assert.rejects(()=>runMrRecommendation({diseaseText:'x'.repeat(201),catalog,llmFactory:()=>({chat:chatOf()})}),/≤200字符/);
});

test('European filter emptiness returns an honest empty AI result, never fabricated entries',async()=>{
 const chat=chatOf(jsonText({terms:['THIS_CANNOT_MATCH_ANY_PUBLIC_RECORD_999']}),jsonText({picks:[]}));
 const out=await runMrRecommendation({diseaseText:'no_such_disease_xyz',catalog,llmFactory:()=>({chat}),timeoutMs:5000});
 assert.equal(out.mode,'ai');assert.equal(out.results.length,0);assert.match(out.emptyReason,/没有符合欧洲默认/);
});
