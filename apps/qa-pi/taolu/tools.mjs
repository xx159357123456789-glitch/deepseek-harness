import {sessionTools} from './session-tools.mjs'
import {clinicalTools} from './clinical.mjs'
import {researchTools} from './research.mjs'
import {localTools} from './local.mjs'
import {normalizeDraft,expandPlan} from './literature.mjs'

const string={type:'string',minLength:1,maxLength:1024}
const array={type:'array',items:string}
export function businessTools(grants,options){
  const {gateway,read,signal,assets={}}=options
  const tools=[]
  function add(name,description,properties,run,required=Object.keys(properties)){
    if(!grants.includes(name))return
    tools.push({name,label:name,description,parameters:{type:'object',properties,required,additionalProperties:false},
      async execute(id,args){
        signal.throwIfAborted()
        const result=await run(args)
        const isError=['refused','failure'].includes(result?.kind)
        return {isError,content:[{type:'text',text:JSON.stringify(result)}],details:{isError}}
      }})
  }
  add('read','Read one attached UTF-8 file by attachmentId',{attachmentId:string},args=>read(args.attachmentId))
  add('taolu_literature_decompose_topic','Draft search terms with AND/OR/NOT between each pair',{topic:string,terms:array,relations:array},args=>normalizeDraft(args,300))
  add('taolu_literature_expand_plan','Expand confirmed slots with English translations and synonyms',{topic:string,terms:{type:'array',items:{type:'object',properties:{text:string,translated:string,synonyms:array,meshTerms:array},required:['text'],additionalProperties:false}},relations:array,omit:array},args=>expandPlan({...args,omit:args.omit??[]},300),['topic','terms','relations'])
  sessionTools(add,options)
  researchTools(add,assets,gateway,signal)
  localTools(add,assets,gateway,signal)
  if(gateway){
    const base=new URL(gateway)
    if(base.protocol!=='https:'&&!(base.protocol==='http:'&&base.hostname==='127.0.0.1'))throw Error('gateway')
  }
  clinicalTools(add,assets,gateway,signal)
  if(grants.some(name=>!tools.some(t=>t.name===name)))throw Error('unsupported tool grant')
  return tools
}
