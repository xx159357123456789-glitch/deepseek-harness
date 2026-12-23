import {runSampleMapping,MappingCache} from './geo.mjs'
import {runSignalPrecheck} from './faers.mjs'
import {runFeasibility,readKnowledgeBaseSnapshot,withMimicReadOnlySource} from './mimic.mjs'
import {isAbsolute} from 'node:path'
import {statSync} from 'node:fs'

let active=0
export function clinicalTools(add,assets,gateway,signal){
  const string={type:'string',minLength:1,maxLength:500}
  if(assets.ncbiEmail||gateway){
    const config={ncbiEmail:assets.ncbiEmail,gatewayUrl:assets.ncbiEmail?'':gateway,userAgent:'SQTL',requestTimeoutMs:15000,cacheTtlMs:604800000,maxSamples:5000,maxMatrixBytes:33554432}
    const cache=new MappingCache(config.cacheTtlMs)
    add('taolu_geo_feasibility','Map samples of a GEO series',{gseId:string,gplId:string},a=>runSampleMapping(a,{config,cache,fetch},signal),['gseId'])
  }
  if(assets.faers===true||gateway){
    const config={gatewayUrl:assets.faers===true?'':gateway,connectionEnvPrefix:'FAERS_PG',maxRows:50,maxQueryChars:500,requestTimeoutMs:30000}
    add('taolu_faers_signal_precheck','Check a FAERS drug, disease or reaction',{mode:{enum:['drug','disease','reaction'],type:'string'},query:string,filters:{type:'object'}},a=>runSignalPrecheck(a,config,process.env,signal),['mode','query'])
  }
  if(assets.icdCodesPath||assets.sqlTemplateDir||gateway){
    const {icdCodesPath,sqlTemplateDir}=assets
    if((icdCodesPath||sqlTemplateDir)&&(!isAbsolute(icdCodesPath)||!isAbsolute(sqlTemplateDir)||!statSync(icdCodesPath).isFile()||!statSync(sqlTemplateDir).isDirectory()))throw Error('MIMIC assets')
    const config={gatewayUrl:icdCodesPath?'':gateway,icdCodesPath,sqlTemplateDir,connectionEnvPrefix:'MIMIC_PG',sourceId:'mimic-local',sourceLocator:'mimic://configured-source',sourceVersion:'MIMIC-IV 3.0',sslMode:'require',connectTimeoutMs:5000,statementTimeoutMs:30000,maxIcdCodesBytes:33554432,maxIcdDiseaseNames:256,maxSqlTemplateFiles:32,maxSqlTemplateBytes:1048576}
    add('taolu_mimic_cohort_feasibility','Check ordered MIMIC cohort criteria',{cohortId:string,basePopulation:{type:'string',enum:['icu','hospital']},criteria:{type:'array',items:{type:'object'},maxItems:32}},async a=>{
      if(active>=2)throw Error('MIMIC busy')
      active++
      try{return await runFeasibility(a,{config,env:process.env,now:()=>new Date(),readKnowledgeBase:readKnowledgeBaseSnapshot,withSource:withMimicReadOnlySource},signal)}
      finally{active--}
    })
  }
}
