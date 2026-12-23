import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyDataset, makeOptions } from '../dataset-verify.mjs';

const soft = `^SERIES = GSE123
!Series_title = Example
!Series_type = Expression profiling by array
!Series_sample_id = GSM1
!Series_sample_id = GSM2
^SAMPLE = GSM1
!Sample_series_id = GSE123
!Sample_organism_ch1 = Homo sapiens
!Sample_platform_id = GPL1
!Sample_characteristics_ch1 = group: control
!Sample_characteristics_ch1 = patient: P1
!Sample_characteristics_ch1 = treatment: drug
^SAMPLE = GSM2
!Sample_series_id = GSE123
!Sample_organism_ch1 = Homo sapiens
!Sample_platform_id = GPL1
!Sample_characteristics_ch1 = group: case
!Sample_characteristics_ch1 = patient: P1
`;
const geoText = (s, url) => {
  const split = s.indexOf('^SAMPLE');
  const target = new URL(url).searchParams.get('targ');
  if (target === 'self') return s.slice(0, split);
  if (target === 'gsm') return s.slice(split);
  throw Error('禁止获取平台大表');
};
const fake = (s = soft) => async url => ({ok:true, text:async()=>String(url).includes('geo/query') ? geoText(s,url) : '{}'});
test('GEO只取系列与样本，不取含平台的大表', async()=>{
  const requests=[];
  const geoSeries = soft.slice(0, soft.indexOf('^SAMPLE'));
  const geoSamples = soft.slice(soft.indexOf('^SAMPLE'));
  const fetchImpl = async url => {
    const u = new URL(url);
    if (u.pathname.includes('/geo/query/')) {
      requests.push(u.searchParams.get('targ'));
      if (u.searchParams.get('targ') === 'self') return {ok:true,text:async()=>geoSeries};
      if (u.searchParams.get('targ') === 'gsm') return {ok:true,text:async()=>geoSamples};
      throw Error('禁止获取平台大表');
    }
    return {ok:true,text:async()=>'{}'};
  };
  const result=await verifyDataset({gse:'GSE123',fetchImpl});
  assert.notEqual(result.status,'failed');
  assert.deepEqual(requests.sort(), ['gsm','self']);
  assert.equal(result.samples.length,2);
  assert.equal(result.metadata.totalSamples,2);
  const bad=await verifyDataset({gse:'GSE123',fetchImpl:async url=>{ const response=await fetchImpl(url); if(new URL(url).searchParams.get('targ')==='gsm') return {ok:true,text:async()=>geoSamples.replace('!Sample_series_id = GSE123','!Sample_series_id = GSE999')}; return response; }});
  assert.equal(bad.status,'failed');
});

test('GEO系列和样本响应仍限制16MiB', async()=>{
  const result=await verifyDataset({gse:'GSE123',fetchImpl:async url=>{
    const u=new URL(url);
    if(u.pathname.includes('/geo/query/') && u.searchParams.get('targ')==='gsm') return {ok:true,headers:{get:()=>String(16*1024*1024+1)},text:async()=>{throw Error('不应读取超限正文')}};
    return {ok:true,text:async()=>u.pathname.includes('/geo/query/')?geoText(soft,url):'{}'};
  }});
  assert.equal(result.status,'failed');
  assert.ok(result.limitations.some(x=>x.includes('响应过大')));
});

test('两次GEO请求并行，异常来源及未列样本不能回填', async()=>{
  let release; const bothStarted = new Promise(resolve=>{release=resolve;}); let started=0;
  const split=soft.indexOf('^SAMPLE'); const series=soft.slice(0,split), samples=soft.slice(split);
  const fetchImpl=async url=>{
    const u=new URL(url);
    if(!u.pathname.includes('/geo/query/')) return {ok:true,text:async()=>'{}'};
    started++; if(started===2) release(); await bothStarted;
    return {ok:true,text:async()=>u.searchParams.get('targ')==='self'?series:samples+'\n^SAMPLE = GSM999\n!Sample_series_id = GSE123\n'};
  };
  const result=await verifyDataset({gse:'GSE123',fetchImpl,timeoutMs:5000});
  assert.equal(started,2); assert.equal(result.status,'partial');
  assert.deepEqual(result.samples.map(s=>s.gsm),['GSM1','GSM2']);
  assert.ok(result.limitations.some(x=>x.includes('样本列表')));
  const mismatch=await verifyDataset({gse:'GSE123',fetchImpl:fake(soft.replace('^SERIES = GSE123','^SERIES = GSE999'))});
  assert.equal(mismatch.status,'failed');
});

test('大小写与空白等价的组织不造伪组，真实病例对照仍可分组', async()=>{
  const s=soft.replace('!Sample_characteristics_ch1 = group: control','!Sample_characteristics_ch1 = tissue: Blood\n!Sample_characteristics_ch1 = group: control').replace('!Sample_characteristics_ch1 = group: case','!Sample_characteristics_ch1 = tissue: blood\n!Sample_characteristics_ch1 = group: case');
  const result=await verifyDataset({gse:'GSE123',fetchImpl:fake(s)});
  assert.ok(!result.groupOptions.some(option=>option.label==='tissue'));
  const option=result.groupOptions.find(item=>item.label==='group');
  assert.deepEqual(option.groups,[{label:'control',sampleIds:['GSM1']},{label:'case',sampleIds:['GSM2']}]);
  const samples=[{gsm:'GSM1',attributes:{group:['  Case  Group  ']}},{gsm:'GSM2',attributes:{group:['case group']}},{gsm:'GSM3',attributes:{group:['Control']}},{gsm:'GSM4',attributes:{group:[' CONTROL ']}}];
  assert.deepEqual(makeOptions(samples)[0].groups,[{label:'Case Group',sampleIds:['GSM1','GSM2']},{label:'Control',sampleIds:['GSM3','GSM4']}]);
});

test('在线解析真实样本、分组与潜在风险', async () => {
  const r = await verifyDataset({gse:'GSE123', fetchImpl:fake()});
  assert.equal(r.samples.length,2); assert.match(r.metadata.seqTech,/array/i);
  assert.ok(r.groupOptions.some(o => o.groups.flatMap(g=>g.sampleIds).includes('GSM1')));
  assert.ok(r.risks.some(x=>x.code==='repeated_donor'));
  assert.ok(r.risks.some(x=>x.code==='treatment'));
  assert.equal(r.recommendedOptionId,null);
});
test('在线明确组织字段优先于逐样本来源并保留证据', async()=>{
  const s=soft.replace('!Sample_platform_id = GPL1','!Sample_source_name_ch1 = patient 1 day 0\n!Sample_characteristics_ch1 = organism part: lung\n!Sample_platform_id = GPL1').replace('^SAMPLE = GSM2\n','^SAMPLE = GSM2\n!Sample_source_name_ch1 = patient 2 day 6\n!Sample_characteristics_ch1 = tissue: lung\n');
  const r=await verifyDataset({gse:'GSE123',fetchImpl:fake(s)});
  assert.equal(r.metadata.tissue,'lung');
  assert.equal(r.metadata.tissueSource,'characteristics');
  assert.deepEqual(r.metadata.tissueEvidence.map(e=>e.gsm),['GSM1','GSM2']);
});

test('缺失样本只能部分核验', async()=>{
  const r=await verifyDataset({gse:'GSE123',fetchImpl:fake(soft.replace('!Series_sample_id = GSM2','!Series_sample_id = GSM3'))});
  assert.equal(r.status,'partial');
});
test('网络失败和非法编号', async()=>{
  assert.equal((await verifyDataset({gse:'GSE123',fetchImpl:async()=>{throw Error('offline')}})).status,'failed');
  assert.equal((await verifyDataset({gse:'../x',fetchImpl:fake()})).status,'failed');
});

const withPmid=soft.replace('!Series_title = Example','!Series_title = Example\n!Series_pubmed_id = 42');
const quote='We used GSE123 to analyze control (n=1) and case (n=1) samples.';
const literatureFetch=async url => ({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('elink')?'{}':`<PubmedArticle><PMID>42</PMID><ArticleTitle>Study</ArticleTitle><AbstractText>${quote}</AbstractText></PubmedArticle>`});
const llm = answer => async()=>({chat:async()=>JSON.stringify(answer)});
test('真实文献引文支持既有分组',async()=>{
  const r=await verifyDataset({gse:'GSE123',fetchImpl:literatureFetch,llmFactory:llm({optionId:'attribute-0',quote,sampleIds:['GSM1','GSM2']})});
  assert.equal(r.recommendedOptionId,'attribute-0'); assert.equal(r.papers[0].confirmedUsage,true);
});
test('虚假引文和虚假样本不能推荐',async()=>{
  for(const answer of [{optionId:'attribute-0',quote:quote+' fake',sampleIds:['GSM1']},{optionId:'attribute-0',quote,sampleIds:['GSM999']}]) {
    const r=await verifyDataset({gse:'GSE123',fetchImpl:literatureFetch,llmFactory:llm(answer)}); assert.equal(r.recommendedOptionId,null);
  }
});
test('只提及数据集不能证明使用',async()=>{
  const mention='GSE123 mentions control and case in another study.';
  const fetchImpl=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('elink')?'{}':`<PMID>42</PMID><AbstractText>${mention}</AbstractText>`});
  const r=await verifyDataset({gse:'GSE123',fetchImpl,llmFactory:llm({optionId:'attribute-0',quote:mention,sampleIds:[]})}); assert.equal(r.recommendedOptionId,null);
});
test('临床与预后证据区分且不使用离线标记',async()=>{
  const s=soft.replace('!Sample_characteristics_ch1 = group: control','!Sample_characteristics_ch1 = age: 56\n!Sample_characteristics_ch1 = group: control');
  const r=await verifyDataset({gse:'GSE123',fetchImpl:fake(s),libraryRecord:{hasPrognosis:true}});
  assert.equal(r.metadata.hasClinical,true); assert.equal(r.metadata.hasPrognosis,null); assert.equal(r.metadata.clinicalEvidence[0].gsm,'GSM1');
  const r2=await verifyDataset({gse:'GSE123',fetchImpl:fake(s.replace('age: 56','overall survival: 10 months'))}); assert.equal(r2.metadata.hasPrognosis,true);
});
test('时间字段冲突和预后排除保留证据',async()=>{
  const s=soft.replace('!Sample_organism_ch1 = Homo sapiens','!Sample_title = day1\n!Sample_source_name_ch1 = day3\n!Sample_characteristics_ch1 = exclude for prognosis analysis due to incomplete resection or adjuvant therapy: exclude\n!Sample_organism_ch1 = Homo sapiens');
  const r=await verifyDataset({gse:'GSE123',fetchImpl:fake(s)}); assert.ok(r.risks.some(x=>x.code==='time_conflict')); assert.ok(r.risks.some(x=>x.code==='prognosis_exclusion'));
});

test('文献明确使用但没有分组证据时不推荐',async()=>{
  const q='We used GSE123 in our analysis.';
  const f=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('efetch')?`<PMID>42</PMID><AbstractText>${q}</AbstractText>`:'{}'});
  const r=await verifyDataset({gse:'GSE123',fetchImpl:f,llmFactory:llm({usageQuote:q})}); assert.equal(r.papers[0].confirmedUsage,true); assert.equal(r.recommendedOptionId,null);
});
test('否定使用与仅提及都不是使用',async()=>{
  for(const q of ['We did not use GSE123 to analyze control and case.', 'GSE123 was mentioned in a previous study.']) {
    const f=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('efetch')?`<PMID>42</PMID><AbstractText>${q}</AbstractText>`:'{}'});
    const r=await verifyDataset({gse:'GSE123',fetchImpl:f,llmFactory:llm({usageQuote:q,optionId:'attribute-0',quote:q,sampleIds:[]})}); assert.equal(r.papers[0].confirmedUsage,false); assert.equal(r.papers[0].kind,'mention'); assert.equal(r.recommendedOptionId,null);
  }
});
test('否定处理、包含和未知患者不制造风险',async()=>{
  const s=soft.replaceAll('patient: P1','patient: unknown').replace('treatment: drug','treatment: none').replace('!Sample_characteristics_ch1 = group: control','!Sample_characteristics_ch1 = exclude for prognosis analysis due to incomplete resection or adjuvant therapy: include\n!Sample_characteristics_ch1 = group: control');
  const r=await verifyDataset({gse:'GSE123',fetchImpl:fake(s)}); assert.ok(!r.risks.some(x=>['repeated_donor','treatment','prognosis_exclusion'].includes(x.code))); assert.equal(typeof r.metadata.groups,'string');
});
test('按GSE检索复用文献并限制上下文与样本成员',async()=>{
  let payload,calls=0; const q='We used GSE123 for analysis.'; const huge='x'.repeat(30000)+' '+q+' '+'y'.repeat(30000);
  const f=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(soft,url):String(url).includes('esearch')?JSON.stringify({esearchresult:{idlist:['77']}}):`<PMID>77</PMID><AbstractText>${huge}</AbstractText>`});
  const r=await verifyDataset({gse:'GSE123',fetchImpl:f,llmFactory:async()=>({chat:async m=>{calls++;payload=JSON.parse(m[1].content);return JSON.stringify({usageQuote:q});}})});
  assert.equal(r.papers[0].pmid,'77'); assert.equal(r.papers[0].confirmedUsage,true); assert.equal(calls,1); assert.ok(payload.document.length<=24000); assert.equal(payload.options[0].groups[0].sampleIds,undefined);
});
test('同名组但人数不符不能推荐',async()=>{
  const q='We used GSE123 to analyze control (n=2) and case (n=1) samples.';
  const f=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('efetch')?`<PMID>42</PMID><AbstractText>${q}</AbstractText>`:'{}'});
  const r=await verifyDataset({gse:'GSE123',fetchImpl:f,llmFactory:llm({optionId:'attribute-0',quote:q,sampleIds:[]})});
  assert.equal(r.papers[0].confirmedUsage,true); assert.equal(r.recommendedOptionId,null); assert.ok(r.limitations.some(x=>x.includes('具体分组')));
});
test('系列设计明确重复测量时保留原文风险而不猜人数',async()=>{
  const phrase='This within-subject study used a repeated measures design.';
  const s=soft.replace('!Series_title = Example',`!Series_title = Example\n!Series_summary = ${phrase}`).replaceAll('patient: P1','patient status: alive');
  const r=await verifyDataset({gse:'GSE123',fetchImpl:fake(s)});
  const risk=r.risks.find(x=>x.code==='repeated_measures_design');
  assert.ok(risk); assert.ok(risk.evidence.includes(phrase)); assert.match(risk.message,/重复测量/);
  const negative=await verifyDataset({gse:'GSE123',fetchImpl:fake(soft.replaceAll('patient: P1','patient status: alive'))});
  assert.ok(!negative.risks.some(x=>x.code==='repeated_measures_design'));
});

test('患者状态或分期不是患者标识符',async()=>{
  const s=soft.replaceAll('patient: P1','patient status: alive').replace('!Sample_characteristics_ch1 = patient status: alive','!Sample_characteristics_ch1 = patient status: alive\n!Sample_characteristics_ch1 = patient stage: II');
  const r=await verifyDataset({gse:'GSE123',fetchImpl:fake(s)}); assert.ok(!r.risks.some(x=>x.code==='repeated_donor'));
});
test('编号前缀相同但数字不同不能当作使用',async()=>{
  let calls=0; const q='We used GSE1234 to analyze control (n=1) and case (n=1) samples.';
  const f=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('efetch')?`<PMID>42</PMID><AbstractText>${q}</AbstractText>`:'{}'});
  const r=await verifyDataset({gse:'GSE123',fetchImpl:f,llmFactory:async()=>({chat:async()=>{calls++;return JSON.stringify({optionId:'attribute-0',quote:q,sampleIds:[]});}})});
  assert.equal(calls,0); assert.equal(r.papers[0].confirmedUsage,false); assert.equal(r.recommendedOptionId,null);
});
test('文献不含GSE时不调用模型',async()=>{
  let calls=0;
  const f=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('efetch')?'<PMID>42</PMID><AbstractText>Unrelated article.</AbstractText>':'{}'});
  const r=await verifyDataset({gse:'GSE123',fetchImpl:f,llmFactory:async()=>({chat:async()=>{calls++;return '{}';}})}); assert.equal(calls,0); assert.equal(r.papers[0].confirmedUsage,false);
});
test('引用风险字段时保留风险并标明同设计不解除风险',async()=>{
  const q='We used GSE123 to analyze control (n=1) and case (n=1) samples treated with drug.';
  const f=async url=>({ok:true,text:async()=>String(url).includes('geo/query')?geoText(withPmid,url):String(url).includes('efetch')?`<PMID>42</PMID><AbstractText>${q}</AbstractText>`:'{}'});
  const r=await verifyDataset({gse:'GSE123',fetchImpl:f,llmFactory:llm({quote:q,optionId:'attribute-0',sampleIds:['GSM1','GSM2']})});
  const risk=r.risks.find(x=>x.code==='treatment'); assert.equal(risk.literatureUsesSameDesign,true); assert.match(risk.message,/不等于风险解除/); assert.equal(risk.designEvidence.pmid,'42'); assert.equal(risk.level,'warning');
});
