const GEO = 'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi';
const EUTIL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const LIMIT = 16 * 1024 * 1024;
const unique = a => [...new Set(a.filter(Boolean))];
const matchId = (s, re) => typeof s === 'string' && re.test(s);
const gsePattern = gse => new RegExp(`(?<![A-Za-z0-9])${gse}(?![0-9])`, 'ig');
const usageQuote = (quote,gse) => typeof quote==='string' && gsePattern(gse).test(quote) && /\b(used|use|using|analy[sz]ed|obtained|downloaded|retrieved)\b/i.test(quote) && /\b(we|our|this study|this analysis|herein)\b/i.test(quote) && !/\b(?:not|never|neither|without|didn['’]t|wasn['’]t|weren['’]t|no)\b/i.test(quote);
function hasGroupCounts(quote,option) {
  return option.groups.every(group=>{
    const label=group.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const count=group.sampleIds.length;
    return new RegExp(`(?:^|[^\\w])${label}\\s*(?:\\(\\s*(?:n\\s*=\\s*)?${count}\\s*\\)|(?:n\\s*=\\s*${count})(?!\\d))`,'i').test(quote);
  });
}
function readingWindows(document,gse) {
  const upper=document.toUpperCase(); let match, windows=[]; const pattern=gsePattern(gse);
  while ((match=pattern.exec(document)) && windows.length<5) { const at=match.index; windows.push(document.slice(Math.max(0,at-1900),Math.min(document.length,at+2100))); }
  const methods=upper.search(/\b(?:METHODS|MATERIALS AND METHODS)\b/); if(methods>=0) windows.push(document.slice(methods,methods+3900));
  return windows.join('\n').slice(0,24000);
}

export function parseSoft(text, gse, { sectionType = 'combined' } = {}) {
  const series = {}, samples = []; let current = null, section = '';
  for (const line of text.split(/\r?\n/)) {
    const header = line.match(/^\^(SERIES|SAMPLE)\s*=\s*(\S+)/i);
    if (header) {
      section = header[1].toUpperCase();
      if ((sectionType === 'series' && section !== 'SERIES') || (sectionType === 'samples' && section !== 'SAMPLE') || (section === 'SERIES' && series.accession)) throw Error('GEO response section mismatch');
      current = section === 'SAMPLE' ? { gsm: header[2].toUpperCase(), characteristics: [], attributes: {} } : series;
      if (section === 'SAMPLE') samples.push(current); else current.accession = header[2].toUpperCase();
      continue;
    }
    const m = line.match(/^!(Series|Sample)_([^\s=]+)\s*=\s*(.*)$/i);
    if (!m || !current || m[1].toUpperCase() !== section) continue;
    const key = m[2].toLowerCase(), value = m[3].trim();
    (current[key] ||= []).push(value);
    if (section === 'SAMPLE' && key === 'characteristics_ch1') {
      current.characteristics.push(value); const p = value.indexOf(':');
      if (p > 0) { const k = value.slice(0,p).trim().toLowerCase(); (current.attributes[k] ||= []).push(value.slice(p+1).trim()); }
    }
  }
  if (sectionType !== 'samples' && series.accession !== gse) throw Error('GEO accession mismatch');
  for (const s of samples) { s.title = s.title?.[0] || ''; s.organism = s.organism_ch1?.[0] || ''; s.sourceName = s.source_name_ch1?.[0] || ''; s.platformId = s.platform_id?.[0] || ''; }
  return {series,samples};
}

export function makeOptions(samples) {
  const keys = unique(samples.flatMap(s => Object.keys(s.attributes))).filter(k => /\b(group|tissue|disease|diagnosis|condition|treatment|time|status|phenotype)\b/i.test(k) && !/\b(id|patient|donor|subject)\b/i.test(k));
  return keys.flatMap((key,i) => {
    const groups = new Map(); for (const s of samples) { const label = String(s.attributes[key]?.[0] || '').trim().replace(/\s+/g,' '); if (!label) continue; const normalized = label.toLowerCase(); if (!groups.has(normalized)) groups.set(normalized,{label,sampleIds:[]}); groups.get(normalized).sampleIds.push(s.gsm); }
    if (groups.size < 2 || groups.size > Math.min(12, Math.max(2,Math.ceil(samples.length/2))) || [...groups.keys()].every(v => /^[-+]?\d+(\.\d+)?$/.test(v))) return [];
    return [{id:`attribute-${i}`,label:key,groups:[...groups.values()],source:'GEO sample characteristics',evidence:[],publicationSupported:false,recommended:false}];
  });
}

export function assessRisks(samples, libraryRecord, metadata) {
  const risks=[]; const add=(code,message,items,evidence)=>risks.push({code,level:'warning',message,sampleIds:unique(items.map(s=>s.gsm)),evidence,literatureUsesSameDesign:false});
  const ids=new Map(); for(const s of samples) ids.set(s.gsm,(ids.get(s.gsm)||0)+1);
  const dup=samples.filter(s=>ids.get(s.gsm)>1); if(dup.length) add('duplicate_gsm','潜在重复样本编号',dup,dup.map(s=>s.gsm));
  const missing=/^(?:unknown|not available|n\/?a|none|null|not applicable|-)$/i;
  const donors=new Map(); for(const s of samples) for(const [k,vs] of Object.entries(s.attributes)) if(/^(?:donor|patient|subject)(?:[\s_-]*(?:id|identifier|number))?$/i.test(k.trim())) for(const v of vs) { if(!v.trim() || missing.test(v.trim())) continue; const key=k+': '+v; (donors.get(key)||(donors.set(key,[]),donors.get(key))).push(s); }
  for(const [key,ss] of donors) if(unique(ss.map(s=>s.gsm)).length>1) add('repeated_donor','潜在同一对象重复取样或配对',ss,[key]);
  const neg=/^(?:none|no|untreated|untreated control|not treated|no treatment|no drug|no therapy|not applicable|unknown|n\/?a|null|-|false|0)$/i;
  for(const [code,re,msg] of [['technical_replicate',/technical\s+replicat/i,'潜在技术重复'],['treatment',/\b(drug|treatment|treated|therapy|chemotherapy)\b/i,'潜在药物或治疗影响'],['prognosis_exclusion',/exclude.*prognosis.*(incomplete resection|adjuvant therapy)/i,'预后分析排除标记']]) {
    const evidence=samples.flatMap(s=>s.characteristics.filter(x=>{ if(!re.test(x)) return false; const p=x.indexOf(':'); if(code==='treatment' && /\bexclud(?:e|ed|ing)\b/i.test(p<0?x:x.slice(0,p))) return false; const value=p<0?x:x.slice(p+1).trim(); if(!value || neg.test(value) || /\b(?:no|not|without)\s+(?:drug|treatment|therapy|treated)\b/i.test(value)) return false; return code!=='prognosis_exclusion' || /^(?:exclude|excluded|yes|true|1)$/i.test(value); }).map(x=>({s,x})));
    if(evidence.length) add(code,msg,evidence.map(x=>x.s),evidence.map(x=>x.x));
  }
  for (const s of samples) { const title=s.title.match(/\bday\s*(\d+)\b/i)?.[1], source=s.sourceName.match(/\bday\s*(\d+)\b/i)?.[1]; if(title && source && title !== source) add('time_conflict','时间标注冲突，需核对',[s],[`title: ${s.title}`,`source_name: ${s.sourceName}`]); }
  const platforms=unique(samples.map(s=>s.platformId)); if(platforms.length>1) add('multiple_platforms','潜在跨平台差异',samples,platforms);
  if(libraryRecord) for(const k of ['title','species','seqTech','totalSamples']) { const v=libraryRecord[k]; if(v != null && metadata[k] != null && String(v).toLowerCase() !== String(metadata[k]).toLowerCase()) add('offline_mismatch',`在线与离线 ${k} 不一致`,[],[`${k}: online=${metadata[k]}; offline=${v}`]); }
  return risks;
}

export async function verifyDataset({gse,libraryRecord=null,needText='',fetchImpl=globalThis.fetch,llmFactory,signal,timeoutMs=90000}={}) {
  gse=String(gse||'').toUpperCase(); const checkedAt=new Date().toISOString();
  const result={gse,status:'unverified',checkedAt,metadata:{title:null,species:null,tissue:null,seqType:null,seqTech:null,groups:'',totalSamples:null,geoLink:null,pubmedLink:null,hasClinical:null,hasPrognosis:null,clinicalEvidence:[],prognosisEvidence:[]},samples:[],papers:[],groupOptions:[],recommendedOptionId:null,risks:[],limitations:[],sources:[]};
  if(!matchId(gse,/^GSE\d+$/)) { result.status='failed'; result.limitations.push('无效GSE编号'); return result; }
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),Math.max(1,Math.min(Number(timeoutMs)||90000,120000))); const onAbort=()=>controller.abort(); signal?.addEventListener('abort',onAbort,{once:true}); if(signal?.aborted) controller.abort();
  const request=async url=>{
    const u=new URL(url); if(u.protocol!=='https:' || !['www.ncbi.nlm.nih.gov','eutils.ncbi.nlm.nih.gov'].includes(u.hostname)) throw Error('非官方域名');
    const deadline=new Promise((_,reject)=>{ if(controller.signal.aborted) reject(Error('请求超时或取消')); else controller.signal.addEventListener('abort',()=>reject(Error('请求超时或取消')),{once:true}); });
    const response=await Promise.race([fetchImpl(u.toString(),{signal:controller.signal,redirect:'error'}),deadline]); if(!response.ok) throw Error(`HTTP ${response.status}`);
    if(Number(response.headers?.get?.('content-length'))>LIMIT) throw Error('响应过大');
    let text=''; if(response.body?.getReader) { const reader=response.body.getReader(); let bytes=0, chunks=[]; while(true) { const {done,value}=await Promise.race([reader.read(),deadline]); if(done) break; bytes+=value.byteLength; if(bytes>LIMIT) { await reader.cancel(); throw Error('响应过大'); } chunks.push(value); } text=new TextDecoder().decode(Buffer.concat(chunks)); } else { text=await Promise.race([response.text(),deadline]); if(Buffer.byteLength(text)>LIMIT) throw Error('响应过大'); }
    result.sources.push({url:u.toString(),fetchedAt:new Date().toISOString(),excerpt:text.slice(0,300)}); return text;
  };
  try {
    const seriesUrl=`${GEO}?acc=${gse}&targ=self&form=text&view=brief`;
    const samplesUrl=`${GEO}?acc=${gse}&targ=gsm&form=text&view=brief`;
    result.metadata.geoLink=`${GEO}?acc=${gse}`;
    const [seriesText,samplesText]=await Promise.all([request(seriesUrl),request(samplesUrl)]);
    const {series}=parseSoft(seriesText,gse,{sectionType:'series'});
    const parsedSamples=parseSoft(samplesText,gse,{sectionType:'samples'}).samples;
    const expected=unique((series.sample_id||[]).map(id=>id.toUpperCase()));
    const actual=unique(parsedSamples.map(s=>s.gsm));
    if(parsedSamples.some(s => s.series_id?.length && !s.series_id.some(id=>id.toUpperCase()===gse))) throw Error('样本所属系列不一致');
    if(parsedSamples.some(s => !s.series_id?.length)) result.limitations.push('部分样本未提供所属系列字段，关系尚未确认。');
    const samples=parsedSamples.filter(s=>expected.includes(s.gsm));
    result.samples=samples;
    const type=(series.type||[]).join('; '); const all=[type,...(series.title||[]),...(series.summary||[]),...(series.overall_design||[]),...samples.map(s=>s.title)].join(' ');
    const seqTech=/array/i.test(type)?'array':/high throughput sequencing/i.test(type)?'high throughput sequencing':null;
    const seqType=/single[ -]cell|\bscRNA/i.test(all)?'single-cell':/spatial transcriptom/i.test(all)?'spatial transcriptomics':/array/i.test(type)?'array':/high throughput sequencing/i.test(type)&&/rna[ -]?seq|transcriptom/i.test(all)?'RNA sequencing (bulk unconfirmed)':null;
    const tissueEvidence=[];
    for (const sample of samples) {
      for (const [field,values] of Object.entries(sample.attributes)) if (/^(?:tissue|tissue type|organism part|organ|tissue source)$/i.test(field.trim())) for (const value of values) if(value && !/^(?:unknown|not available|n\/?a|none|null|-)$/i.test(value.trim())) tissueEvidence.push({gsm:sample.gsm,field,value});
      for (const value of sample.organism_part_ch1 || []) if(value && !/^(?:unknown|not available|n\/?a|none|null|-)$/i.test(value.trim())) tissueEvidence.push({gsm:sample.gsm,field:'organism_part_ch1',value});
    }
    const tissue=tissueEvidence.length?unique(tissueEvidence.map(e=>e.value)).join('; '):unique(samples.map(s=>s.sourceName)).join('; ');
    Object.assign(result.metadata,{title:series.title?.[0]||null,species:unique(samples.map(s=>s.organism)).join('; ')||null,tissue:tissue||null,tissueSource:tissueEvidence.length?'characteristics':'sourceName',tissueEvidence,seqType,seqTech,totalSamples:expected.length||null});
    const clinicalEvidence=[], prognosisEvidence=[];
    for (const s of samples) for (const [key,values] of Object.entries(s.attributes)) for(const value of values) {
      if (!value || /^(unknown|not available|n\/?a|none|null|-)$/i.test(value)) continue;
      const entry={gsm:s.gsm,field:key,value};
      if (/\b(age|sex|gender|stage|grade|histology|clinical|diagnosis)\b/i.test(key)) clinicalEvidence.push(entry);
      if (/\b(survival|overall survival|disease.free survival|progression.free survival|follow.up|recurrence|vital status)\b/i.test(key) && !/exclude/i.test(key)) prognosisEvidence.push(entry);
    }
    Object.assign(result.metadata,{hasClinical:clinicalEvidence.length?true:null,hasPrognosis:prognosisEvidence.length?true:null,clinicalEvidence,prognosisEvidence});
    if(!clinicalEvidence.length) result.limitations.push('在线临床字段证据不足，状态未知。');
    if(!prognosisEvidence.length) result.limitations.push('在线预后字段证据不足，状态未知。');
    else result.limitations.push('预后字段存在不代表已确认可以进行完整生存分析。');
    result.groupOptions=makeOptions(samples); result.metadata.groups=result.groupOptions.map(o=>`${o.label}: ${o.groups.map(g=>`${g.label} (${g.sampleIds.length})`).join(' / ')}`).join('; ');
    result.risks=assessRisks(samples,libraryRecord,result.metadata);
    const designEvidence=[...(series.summary||[]),...(series.overall_design||[])].filter(text => /\b(?:repeated[ -]measures?|within[ -]subject|paired\s+(?:samples?|design|analysis|measurements?))\b/i.test(text) && !/\b(?:not|no|without|unpaired)\s+(?:a\s+)?(?:repeated[ -]measures?|within[ -]subject|paired)\b/i.test(text));
    if(designEvidence.length) result.risks.push({code:'repeated_measures_design',level:'warning',message:'系列设计提示潜在配对或重复测量，GSM数量不等于独立受试者数，需人工核对。',sampleIds:[],evidence:designEvidence,literatureUsesSameDesign:false});
    result.limitations.push('样本数为GSM记录数，不等于独立生物学样本数；需核对受试者。');
    if(!expected.length || expected.some(x=>!actual.includes(x)) || actual.some(x=>!expected.includes(x)) || !samples.length || actual.length!==samples.length) result.limitations.push('在线样本列表缺失、不一致或重复，不能视为完整。');
    const original=unique(series.pubmed_id||[]).filter(x=>/^\d+$/.test(x));
    const offline=[...(libraryRecord?.originalPmids||[]),...(libraryRecord?.citingPmids||[])].map(String).filter(x=>/^\d+$/.test(x));
    let citing=[];
    if(original.length) { try { const links=JSON.parse(await request(`${EUTIL}elink.fcgi?dbfrom=pubmed&db=pubmed&linkname=pubmed_pubmed_citedin&id=${original[0]}&retmode=json`)); citing=(links.linksets||[]).flatMap(x=>x.linksetdbs||[]).flatMap(x=>x.links||[]).map(String).filter(x=>/^\d+$/.test(x)); } catch { result.limitations.push('被引文献候选未取回'); } }
    let searched=[];
    try { const search=JSON.parse(await request(`${EUTIL}esearch.fcgi?db=pubmed&term=${encodeURIComponent(gse)}&retmode=json&retmax=5&sort=date`)); searched=(search.esearchresult?.idlist||[]).map(String).filter(x=>/^\d+$/.test(x)); } catch { result.limitations.push('按GSE检索PubMed候选失败'); }
    const ids=unique([...original.slice(0,1),...searched,...offline,...original,...citing]).slice(0,5); if(original[0]) result.metadata.pubmedLink=`https://pubmed.ncbi.nlm.nih.gov/${original[0]}/`;
    if(!llmFactory && ids.length) llmFactory=async()=> (await import('./qa-engine/llm.mjs')).defaultLlm();
    for(const pmid of ids) {
      try {
        const xml=await request(`${EUTIL}efetch.fcgi?db=pubmed&id=${pmid}&retmode=xml`);
        if (!new RegExp(`<PMID(?:\\s[^>]*)?>\\s*${pmid}\\s*</PMID>`,'i').test(xml)) throw Error('PubMed编号不匹配');
        const plain=xml.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
        const title=(xml.match(/<ArticleTitle[^>]*>([\s\S]*?)<\/ArticleTitle>/i)?.[1]||'').replace(/<[^>]+>/g,' ');
        const pmcid=xml.match(/<ArticleId IdType="pmc">(PMC\d+)<\/ArticleId>/i)?.[1]||null;
        let document=plain; if(pmcid) { try { const full=await request(`${EUTIL}efetch.fcgi?db=pmc&id=${pmcid}&retmode=xml`); document+=' '+full.replace(/<[^>]+>/g,' ').replace(/\s+/g,' '); } catch { result.limitations.push(`PMC ${pmcid} 全文不可用`); } }
        const mentions=gsePattern(gse).test(document);
        const paper={pmid,pmcid,title,url:`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,kind:mentions?'mention':original.includes(pmid)?'original':'unconfirmed',confirmedUsage:false,evidenceText:'',groupOptionIds:[]}; result.papers.push(paper);
        const direct=document.split(/(?<=[.!?])\s+/).find(s=>usageQuote(s,gse));
        if(direct) { paper.confirmedUsage=true; paper.kind=original.includes(pmid)?'original':'reuse'; paper.evidenceText=direct; }
        if(llmFactory && mentions) {
          try {
            const client=await llmFactory(); const options=result.groupOptions.slice(0,12).map(o=>({id:o.id,label:o.label.slice(0,80),groups:o.groups.slice(0,12).map(g=>({label:g.label.slice(0,80),count:g.sampleIds.length}))}));
            const raw=await Promise.race([client.chat([{role:'system',content:'Return JSON {usageQuote,optionId,quote,sampleIds}. Quotes must be exact excerpts. usageQuote explicitly states this paper used the dataset; quote explicitly identifies every group, its sample count, and dataset usage. Otherwise omit those fields. Never infer use from a citation.'},{role:'user',content:JSON.stringify({gse,needText:String(needText).slice(0,2000),options,document:readingWindows(document,gse)})}],{json:true,signal:controller.signal}),new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(Error('timeout')),{once:true}))]);
            const answer=typeof raw==='string'?JSON.parse(raw):raw; const option=result.groupOptions.find(o=>o.id===answer.optionId); const quote=answer.quote;
            const use=answer.usageQuote || quote; if(usageQuote(use,gse) && document.includes(use)) { paper.confirmedUsage=true; paper.kind=original.includes(pmid)?'original':'reuse'; paper.evidenceText=use; }
            if(option && typeof quote==='string' && quote.length>=15 && document.includes(quote) && usageQuote(quote,gse) && hasGroupCounts(quote,option) && Array.isArray(answer.sampleIds) && answer.sampleIds.every(id=>samples.some(sample=>sample.gsm===id))) {
              option.publicationSupported=true; option.evidence.push({pmid,url:paper.url,quote}); paper.confirmedUsage=true; paper.kind=original.includes(pmid)?'original':'reuse'; paper.evidenceText=quote; paper.groupOptionIds.push(option.id);
              for(const risk of result.risks) if(risk.sampleIds.length && risk.sampleIds.every(id=>option.groups.some(g=>g.sampleIds.includes(id))) && risk.evidence.some(e=>{const value=String(e).split(':').slice(1).join(':').trim(); return value.length>=4 && quote.toLowerCase().includes(value.toLowerCase());})) { risk.literatureUsesSameDesign=true; risk.designEvidence={pmid,url:paper.url,quote,optionId:option.id}; risk.message+='；文献采用相同设计不等于风险解除'; }
            }
          } catch { result.limitations.push(`PMID ${pmid} 结构化阅读未完成`); }
        }
      } catch { result.limitations.push(`PMID ${pmid} 获取失败`); }
    }
    const recommended=result.groupOptions.find(o=>o.publicationSupported); if(recommended) { recommended.recommended=true; result.recommendedOptionId=recommended.id; } else result.limitations.push('具体分组及各组样本数未由文献核清，未推荐。');
    if(!ids.length) result.limitations.push('没有可检索的文献编号。');
    if(!llmFactory && ids.length) result.limitations.push('文献分组尚未进行结构化阅读。');
    result.status=result.limitations.length?'partial':'verified';
  } catch(err) { result.status='failed'; result.limitations.push(`在线GEO获取或解析失败：${err.message}`); }
  finally { controller.abort(); clearTimeout(timer); signal?.removeEventListener('abort',onAbort); }
  return result;
}
