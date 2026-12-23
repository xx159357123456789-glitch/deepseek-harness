import {runFeasibility as runGbd,readWorkbook} from './gbd.mjs'
import {runFeasibility as runLiterature} from './literature.mjs'
import {GeoLibraryCache,runGeoDatasetSearch} from './geo-datasets.mjs'
import {statSync} from 'node:fs'
import {isAbsolute} from 'node:path'

const string={type:'string',minLength:1}
const pubmed={pubmedBaseUrl:'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/',pubmedApiKey:'',pubmedMaxRetries:1,pubmedRequestTimeoutMs:15000,pubmedMaxTitleChars:512,pubmedMaxSourceChars:256,pubmedMaxResponseChars:524288}
const web={async fetch({url},signal){
  if(!String(url).startsWith(pubmed.pubmedBaseUrl))throw Error('provider')
  const response=await fetch(url,{signal,redirect:'error'})
  let total=0
  const parts=[]
  for await(const part of response.body){
    if((total+=part.length)>2097152)throw Error('response cap')
    parts.push(part)
  }
  return {statusCode:response.status,truncated:false,body:{content:Buffer.concat(parts).toString('utf8')}}
}}
export function researchTools(add,assets,gateway,signal){
  for(const path of [assets.dataPath,assets.libraryPath])if(path&&(!isAbsolute(path)||!statSync(path).isFile()))throw Error('asset')
  if(assets.pubmed===true){
    const config={...pubmed,maxQueryChars:300,pubmedMaxTopArticles:10,pubmedMaxSimilarTopics:3}
    add('taolu_literature_execute_query','Measure a confirmed PubMed query',{topic:string,query:string,primaryTerm:string},a=>runLiterature(a,{config,web},signal),['topic','query'])
  }
  if(assets.dataPath&&assets.pubmed!==true)throw Error('GBD requires PubMed')
  if(assets.dataPath||gateway){
    const config={...pubmed,gatewayUrl:assets.dataPath?'':gateway,dataPath:assets.dataPath,maxWorkbookBytes:4194304,maxWorkbookRows:5000,maxRowColumns:8,maxCellChars:512,maxQueryChars:500,maxMatchCandidates:8,pubmedMaxArticles:2,pubmedMaxAbstractChars:4096}
    add('taolu_gbd_feasibility','Check GBD classification and feasibility',{diseaseOrTopic:string},a=>runGbd(a.diseaseOrTopic,{config,web,readWorkbook},signal))
  }
  if(assets.libraryPath||gateway){
    const config={gatewayUrl:assets.libraryPath?'':gateway,libraryPath:assets.libraryPath,maxLibraryBytes:201326592,maxRecords:200000,maxTerms:8,maxTermChars:64,maxMatches:50,cacheTtlMs:3600000}
    const cache=new GeoLibraryCache(config.cacheTtlMs)
    add('taolu_geo_dataset_search','Search GEO datasets',{diseaseTerms:{type:'array',items:string},species:string,tissueKeyword:string,seqType:string,seqTech:string,tumorType:string,hasClinical:{type:'boolean'},hasPrognosis:{type:'boolean'}},a=>runGeoDatasetSearch(a,{config,loadLibrary:(path,limits)=>cache.load(path,limits)},signal),['diseaseTerms'])
  }
}
