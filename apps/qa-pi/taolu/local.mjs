import {runCatalogSearch,readCatalog} from './mr.mjs'
import {runSearch,readCharlsDictionary,readClhlsDictionary} from './cohort-dictionary.mjs'
import {runNetworkPharmacologyFeasibility} from './network-pharmacology.mjs'
import {runAnswer,runKnowledge,runTriage,runPhenotypeSource} from './qa.mjs'
import {reportSchema} from './research-report.mjs'
import {isAbsolute} from 'node:path'
import {statSync} from 'node:fs'

export function localTools(add,assets,gateway,signal){
  for(const key of ['catalogDir','dataDir','dataRoot','qaServiceRoot']){
    if(assets[key]&&(!isAbsolute(assets[key])||!statSync(assets[key]).isDirectory()))throw Error(key)
  }
  const string={type:'string',minLength:1}
  const options=key=>({[key]:assets[key],gatewayUrl:assets[key]?'':gateway})
  if(assets.catalogDir||gateway){
    const config={...options('catalogDir'),maxFileBytes:67108864,maxRows:250000,maxQueryChars:512,maxMatches:64}
    add('taolu_mr_catalog_search','Search MR catalogs by English phenotype',{query:string},a=>runCatalogSearch(a.query,{config,readCatalog},signal))
  }
  if(assets.dataDir||gateway){
    const config={...options('dataDir'),maxFileBytes:4194304,maxRecords:10000,maxQueryChars:200,maxMatches:20}
    const readDictionaries=async policy=>({charls:readCharlsDictionary(policy),clhls:await readClhlsDictionary(policy)})
    add('taolu_cohort_variable_search','Search CHARLS and CLHLS variables',{keyword:string},a=>runSearch(a.keyword,{config,readDictionaries},signal))
  }
  if(assets.dataRoot||gateway){
    const config={...options('dataRoot'),maxFileBytes:8388608,maxRows:5000,maxQueryChars:200,maxMatches:50}
    add('taolu_network_pharmacology_feasibility','Check network pharmacology evidence',{query:string},a=>runNetworkPharmacologyFeasibility(a.query,config,signal))
  }
  const qa={...options('qaServiceRoot'),maxTextChars:30000,maxAnswerFileBytes:4194304,maxAnswerItems:64,maxKnowledgeEntries:256,maxPmids:128,maxFieldChars:4096}
  if(assets.qaServiceRoot||gateway)add('qa_answer','Answer a scheme question',{text:string},a=>runAnswer({text:a.text},qa,signal))
  if(assets.qaServiceRoot){
    add('qa_triage','Triage a scheme question',{text:string},a=>runTriage(a.text,qa,signal))
    add('qa_phenotype_source','Find phenotype evidence',{text:string},a=>runPhenotypeSource(a.text,qa,signal))
    add('qa_knowledge','List public knowledge records',{},()=>runKnowledge(qa,signal))
  }
  add('taolu_research_report','Submit the final structured report',{topic:string,libraries:{type:'array',items:{type:'object',properties:{library:{type:'string',enum:['gbd','bibliometrics','geo','nhanes','mr','mimic','faers','tcga']},status:{type:'string',enum:['完成','部分完成','失败','未执行']},summary:string,reason:string,evidenceCount:{type:'integer'}},required:['library','status','summary','evidenceCount'],additionalProperties:false}},conclusion:string,limitations:{type:'array',items:string}},a=>reportSchema.parse(a))
}
