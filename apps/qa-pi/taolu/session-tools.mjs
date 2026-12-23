import {readFileSync,statSync} from 'node:fs'
import {isAbsolute} from 'node:path'
import {z} from 'zod'
import {exportSciencePackage,importSciencePackage} from './science.mjs'
import {TAOLU_SKILL_MODULES,TAOLU_MODULE_IDS} from './modules.mjs'

const string={type:'string',minLength:1}
const array={type:'array',items:{type:'object'}}
const draftInput=z.object({templateId:z.string().trim().min(1).max(512),values:z.record(z.string().min(1).max(256),z.string().max(8192)),rationale:z.string().max(2000).default('')}).strict()
export function sessionTools(add,{skills={},modules=TAOLU_MODULE_IDS,assets={},log,ask,files,read,goal}){
  async function approve(question){
    const {answers}=await ask([{id:'approval',question:question+'\n请输入 YES 确认，其他回答将拒绝。'}])
    if(answers[0]?.text!=='YES')throw Error('not approved')
  }
  add('exit_plan_mode','Request approval of a full plan before leaving plan mode',{plan:string},async({plan})=>{
    if(!plan.startsWith('# '))throw Error('heading required')
    await approve(plan)
    log('plan/mode',{active:false,plan})
    return {approved:true,execution:'next turn'}
  })
  add('get_goal','Read the current session goal',{},()=>goal()??null)
  add('create_goal','Request a new objective for this session',{objective:string},async({objective})=>{
    if(goal()?.status==='active')throw Error('goal active')
    await approve(objective)
    const next={goal_id:crypto.randomUUID(),revision:1,objective,status:'active'}
    log('goal/updated',next)
    return next
  })
  add('update_goal','Request a revision of the current goal',{goal_id:string,revision:{type:'integer',minimum:1},action:{type:'string',enum:['edit','pause','resume','complete','blocked']},objective:string,blocked_reason:string},async args=>{
    const old=goal()
    if(!old||old.goal_id!==args.goal_id||old.revision!==args.revision)throw Error('stale goal')
    if((args.action==='edit')!==!!args.objective||(args.action==='blocked')!==!!args.blocked_reason)throw Error('invalid goal fields')
    await approve(JSON.stringify(args))
    const next={goal_id:old.goal_id,revision:old.revision+1,objective:args.objective??old.objective,status:({edit:old.status,pause:'paused',resume:'active',complete:'completed',blocked:'blocked'})[args.action],blocked_reason:args.blocked_reason}
    log('goal/updated',next)
    return next
  },['goal_id','revision','action'])
  add('todo_write','Replace the current task list',{todos:{type:'array',items:{type:'object',properties:{content:string,status:{type:'string',enum:['pending','in_progress','completed']}},required:['content','status'],additionalProperties:false}}},({todos})=>{
    if(new Set(todos.map(t=>t.content.trim())).size!==todos.length||todos.some(t=>!t.content.trim()))throw Error('invalid todos')
    log('todo/updated',{todos})
    return {todos}
  })
  add('ask_user_question','Ask the current user and wait for their answers',{questions:{type:'array',minItems:1,maxItems:8,items:{type:'object',properties:{id:string,question:string,options:array},required:['id','question']}}},({questions})=>{
    if(new Set(questions.map(q=>q.id)).size!==questions.length)throw Error('duplicate question')
    return ask(questions)
  })
  add('grep','Search literal text in session attachments',{pattern:string},({pattern})=>{
    const matches=[]
    for(const file of files()){
      const lines=read(file.attachmentId).split('\n')
      for(const [i,line] of lines.entries())if(line.includes(pattern)){
        matches.push({name:file.name,line:i+1,text:line.slice(0,512)})
        if(matches.length===100)return {matches,truncated:true}
      }
    }
    return {matches,truncated:false}
  })
  add('present','Show existing UTF-8 session attachments by exact filename',{files:{type:'array',minItems:1,items:{type:'object',properties:{path:string,description:string},required:['path']}}},args=>{
    const selected=args.files.map(({path,description})=>{
      const choices=files().filter(f=>f.name===path)
      if(choices.length!==1)throw Error('ambiguous or missing file')
      read(choices[0].attachmentId)
      return {...choices[0],description}
    })
    log('taolu/present',{files:selected})
    return {files:selected}
  })
  const allowed=Object.keys(skills).filter(name=>!Object.hasOwn(TAOLU_SKILL_MODULES,name)||modules.includes(TAOLU_SKILL_MODULES[name]))
  if(Object.keys(skills).length){
    for(const path of Object.values(skills))if(!isAbsolute(path)||!statSync(path).isFile())throw Error('skill source')
    add('skill','Load an assigned skill by exact name: '+allowed.join(', '),{name:string},({name})=>{
      if(!allowed.includes(name))throw Error('skill denied')
      return {name,content:readFileSync(skills[name],'utf8')}
    })
  }
  if(assets.templates?.length)add('taolu_scheme_draft','Record a draft using confirmed values for a listed template: '+JSON.stringify(assets.templates),{templateId:string,values:{type:'object',additionalProperties:{type:'string'}},rationale:string},args=>{
    const draft={...draftInput.parse(args),source:'ai'}
    const template=assets.templates.find(item=>item.id===draft.templateId)
    if(!template||Object.keys(draft.values).some(key=>![...template.curlyVars,...template.userMarkers].includes(key)))throw Error('template or slot unavailable')
    log('taolu/scheme-task/drafted',{draft})
    return draft
  },['templateId','values'])
  add('taolu_science_export','Export a .science JSON package with artifact hashes',{title:string,events:array,tools:array,artifacts:array,provenance:array},a=>exportSciencePackage(a.events??[],a.artifacts??[],{title:a.title,tools:a.tools,provenance:a.provenance}),['title'])
  add('taolu_science_import','Validate and summarize a .science JSON package',{json:string},a=>{
    const p=importSciencePackage(a.json)
    return {version:p.version,title:p.title,createdAt:p.createdAt,eventCount:p.events.length,toolCount:p.tools.length,artifactCount:p.artifacts.length,provenanceCount:p.provenance.length}
  })
}
