import {python} from './scratch.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import {mkdtemp} from './scratch.mjs'
import { readFile } from 'node:fs/promises'
import { createTeamHandler } from './formal/module/backend/team-web/team-handler.mjs'
import { answerTurn } from './formal/bridge/index.mjs'
import {feishuMessages} from './feishu-fixture.mjs'

const approved=resolve('assets')
function runtime(root,relay,prefix='') {
  const approved=resolve(prefix,'assets')
  return {relay,engineDir:resolve(prefix,'formal/engine'),dataRoot:resolve(root,'data'),roleAssetsDir:resolve(approved,'qa-role'),supportSkillsDir:resolve(approved,'support-skills'),memoryReaderDir:resolve(approved,'memory-reader'),hindsightBase:'http://127.0.0.1:18889',python:python}
}
function proposal(extra={}) {
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({blocked_role_change:false,needs_recall:false,changes:[],support_skills:['intent-triage'],...extra})}}]})
}

test('L1 cancellation before relay',async () => {
  let called = false
  await assert.rejects(answerTurn({allowedToolNames:[],question:'hi'}, {history:[],prompt:'test'}, {complete(){called=true}}, AbortSignal.abort()),{name:'AbortError'})
  assert.equal(called,false)
})

function stream(delta,finish_reason){
  return new Response('data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
}

function answer(complete,lookup){
  return answerTurn({question:'test',allowedToolNames:['kb_search'],revalidate:async()=>true},{history:[],prompt:'test'},{complete},new AbortController().signal,lookup)
}

test('Pi accepts three SSE tool calls and rejects a fourth',async()=>{
  const calls=Array.from({length:4},(_,index)=>({index,id:'tool'+index,type:'function',function:{name:'kb_search',arguments:JSON.stringify({query:'term'+index})}}))
  const seen=[]
  const lookup=async(name,query)=>{seen.push(query);return 'ok'}
  const result=await answer(({body})=>body.messages.at(-1).role==='tool'?stream({content:'done'},'stop'):stream({tool_calls:calls.slice(0,3)},'tool_calls'),lookup)
  assert.equal(result,'done')
  assert.deepEqual(seen,['term0','term1','term2'])
  await assert.rejects(answer(()=>stream({tool_calls:calls},'tool_calls'),lookup))
  assert.equal(seen.length,3)
})

test('Pi retains partial text on length stops without running truncated tool calls',async()=>{
  for(const complete of [
    ()=>stream({content:'partial'},'length'),
    ()=>Response.json({choices:[{message:{content:'partial'},finish_reason:'length'}]}),
    ()=>stream({content:'partial',tool_calls:[{index:0,id:'unfinished',function:{name:'kb_search',arguments:'{'}}]},'length')
  ])assert.equal(await answer(complete,()=>assert.fail('truncated call')),'partial')
})

test('clean engine accepts a fenced JSON proposal',async()=>{
  const root=await mkdtemp()
  const relay={async complete({body}){
    if(!body.response_format)return stream({content:'done'},'stop')
    const data=await proposal().json()
    const {message}=data.choices[0]
    message.content=' ```json\n'+message.content+'\n``` '
    return Response.json(data)
  }}
  const response=await createSkillBridge(runtime(root,relay)).chat({userId:'alice',message:'test',history:[],sessionId:'s1',relaySessionId:'r1',revalidate:async()=>true})
  assert.match(await response.text(),/"answer":"done"/)
})

for(const prefix of ['', 'dist'])test('L2 Pi relay, scoped group cards and session history'+(prefix?' (dist)':''),async t => {
  const {createTeamHandler}=await import(prefix?'./dist/formal/module/backend/team-web/team-handler.mjs':'./formal/module/backend/team-web/team-handler.mjs')
  const {createSkillBridge}=await import(prefix?'./dist/formal/bridge/index.mjs':'./formal/bridge/index.mjs')
  const dir = await mkdtemp('./run-')
  const storePath = dir+'/store.json'
  const users = new Map(), events = [], requests = [], calls = []
  const lookup=await feishuMessages(()=>({items:[2,4,1,3].map(n=>({msg_type:'post',body:{content:JSON.stringify({title:'PRIVATE_'+n})},create_time:String(n)}))}))
  let revoke=false,failRelay=false
  const relay = {
    status:async()=>({paired:true}),
    async complete({body}) {
      if(failRelay)throw Error("PRIVATE_relay")
      if(body.response_format) return proposal()
      requests.push(body)
      if (requests.length === 1 || revoke) return Response.json({choices:[{finish_reason:'tool_calls',message:{tool_calls:[
        {id:'lookup',type:'function',function:{name:'feishu_search',arguments:JSON.stringify({query:' latest:3 '})}}
      ]}}]})
      return stream({content:'ok'},'stop')
    }
  }
  const handler = createTeamHandler({
    storePath,testIdentity:true,cleanEngineToolAllowlist:['feishu_search'],relay,
    authenticate:async(_,{id})=>users.get(id),
    auth:{verify:async id=>users.get(id),lookupMessages:async (id,range,options)=>{
      assert.equal(options.latest,true)
      calls.push(id)
      if(revoke) users.get(id).allowedToolNames=[]
      return lookup(range,options)
    }},
    cleanEngineChat:createSkillBridge({...runtime(dir,relay,prefix),allowedToolNames:['feishu_search']}).chat
  })
  const server = createServer((req,res)=>handler(req,res,req.url).then(ok=>{if(!ok&&!res.writableEnded)res.writeHead(404).end()}))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));})
  const origin='http://127.0.0.1:'+server.address().port
  let cookie='',csrf=''
  async function request(route,data,status=200){
    const res=await fetch(origin+'/hermes-qa/team/'+route,{method:data?'POST':'GET',headers:{origin,cookie,'x-csrf-token':csrf,'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(5000)})
    assert.equal(res.status,status,route)
    const rows=(await res.text()).trim().split('\n').map(x=>JSON.parse(x))
    if(route.endsWith('/chat')) events.push(...rows.map(x=>x.type==='tool'?x.name+'-'+x.status:x.type))
    const result=rows.at(-1)
    if(route==='login'){cookie=res.headers.get('set-cookie').split(';')[0];csrf=result.csrf}
    return result
  }
  async function login(id){
    users.set(id,{role:'employee',authId:id,userId:id,expiresAt:Date.now()+60000,feishuVerified:true,employeeLicensed:true,designatedGroupAllowed:true,allowedToolNames:['feishu_search']})
    await request('login',{id})
    return 'sessions/'+(await request('sessions',{},201)).session.id
  }
  const path=await login('employee')
  const result=await request(path+'/chat',{message:'recent'})
  assert.deepEqual(result.recentCards.map(x=>x.createTime),[4000,3000,2000])
  assert.match(requests[0].tools[0].function.description,/最近的答疑需求/)
  assert.deepEqual(calls,['employee'])
  assert.equal(requests[1].messages.at(-1).role,'tool')
  assert.equal((await request(path+'/chat',{message:'next'})).answer,'ok')
  assert.ok(requests[2].messages.some(x=>x.content==='recent'))
  const next=await login('next')
  await request(path,undefined,404)
  await request(next+'/chat',{message:'hello'})
  assert.ok(!requests.at(-1).messages.some(x=>x.content==='recent'))
  assert.ok(!(JSON.stringify(requests)+await readFile(storePath,'utf8')).includes('PRIVATE_'))
  assert.ok(events.includes('feishu_search-start') && events.includes('feishu_search-complete') && events.includes('delta'))
  const before=await readFile(storePath,'utf8')
  const log=t.mock.method(console,'error',()=>{})
  failRelay=true
  const failed=await request(next+'/chat',{message:'PRIVATE_request'},502)
  assert.doesNotMatch(JSON.stringify(failed),/PRIVATE_|engine_turn_failed|runtime/)
  assert.deepEqual(log.mock.calls.at(-1).arguments,['engine_turn_failed:turn:runtime'])
  assert.equal(await readFile(storePath,'utf8'),before)
  failRelay=false
  revoke=true
  const denied=await request(next+'/chat',{message:'revoke'},401)
  assert.doesNotMatch(JSON.stringify(denied),/PRIVATE_/)
  assert.equal(await readFile(storePath,'utf8'),before)
  console.log(JSON.stringify({origin,events,calls,requests:requests.length,cardCount:result.recentCards.length,revoked:401}))
})
import { createSkillBridge } from './formal/bridge/index.mjs'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

test('L2 asset worker, original history, file references and Pi tools',async t=>{
  const root=resolve(await mkdtemp('./run-'))
  const source=await readFile('formal/engine/candidate.py','utf8')
  const requests=[]
  const relay={async complete({body}){
    if(body.response_format) return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({blocked_role_change:false,needs_recall:false,changes:[],support_skills:['intent-triage']})}}]})
    requests.push(body)
    if(requests.length===1)return Response.json({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{type:'function',id:'t1',function:{name:'kb_search',arguments:'{"query":"sample"}'}}]}}]})
    return Response.json({choices:[{finish_reason:'stop',message:{content:'answer'}}]})
  }}
  const botToolsPath=resolve(approved,'tools/bot_tools.py')
  const kbPath=resolve(root,'kb.jsonl')
  await writeFile(kbPath,JSON.stringify({answer:'sample matching evidence'}))
  const options={...runtime(root,relay),allowedToolNames:['kb_search'],botToolsPath,kbPath}
  async function chat(userId,message){
    const response=await createSkillBridge(options).chat({userId,message,history:[],sessionId:'s1',relaySessionId:'r1',allowedToolNames:['kb_search'],revalidate:async()=>true,fileRefs:[{name:'sample.csv',id:'11223344-1122-4111-a111-112233445566'}]})
    const rows=(await response.text()).trim().split('\n').map(x=>JSON.parse(x))
    assert.equal(rows.at(-1).answer,'answer')
  }
  await chat('alice','first-turn')
  await chat('alice','second-turn')
  await chat('bob','other')
  assert.match(requests[0].messages[0].content,/# 固定岗位/)
  assert.match(requests[0].messages[0].content,/intent-triage\/SKILL.md/)
  assert.match(requests[0].messages.at(-1).content,/sample.csv/)
  assert.match(requests[1].messages.at(-1).content,/sample matching evidence/)
  assert.ok(requests[2].messages.some(x=>x.content==='first-turn'))
  assert.ok(!JSON.stringify(requests[3]).includes('first-turn'))
  assert.ok(!/run_agent|_run_hermes|subprocess\.Popen/.test(source))
  console.log(JSON.stringify({assetRequests:requests.length,historyRestored:true,isolated:true}))
})

test('L2 Hindsight learning and scoped recall across worker restarts',async t=>{
  const root=resolve(await mkdtemp('./run-'))
  const reader=await readFile(resolve(approved,'memory-reader/memory_reader.py'),'utf8')
  await writeFile(resolve(root,'memory_reader.py'),reader+`
from pathlib import Path
def _request(method, path, payload, bank_id):
    assert method == "POST"
    bank = Path(__file__).parent / bank_id
    if path == "/memories":
        bank.write_text(payload["items"][0]["content"], encoding="utf8")
        return {"success": True}
    assert path == "/memories/recall"
    return {"results":[{"text":bank.read_text(encoding="utf8")}]}
`)
  const prompts=[]
  const relay={async complete({body}){
    if(body.response_format) return prompts.length ? proposal({needs_recall:true,recall_query:'example'}) : proposal({changes:[{kind:'experience',action:'add',content:'isolated-fact',source_key:'remember example'}]})
    prompts.push(body.messages[0].content)
    return Response.json({choices:[{finish_reason:'stop',message:{content:'done'}}]})
  }}
  for(const [userId,message] of [['alice','remember example'],['alice','recall'],['bob','recall']]){
    const engine=createSkillBridge({...runtime(root,relay),memoryReaderDir:root})
    const response=await engine.chat({userId,sessionId:'same',relaySessionId:'relay',history:[],message,revalidate:async()=>true})
    assert.match(await response.text(),/"answer":"done"/)
  }
  assert.match(prompts[1],/isolated-fact/)
  assert.doesNotMatch(prompts[2],/isolated-fact/)
  console.log(JSON.stringify({memoryTransport:'fixture',recall:true,crossAccount:false}))
})

import {cp} from 'node:fs/promises'
import {createHash} from 'node:crypto'

test('eight frozen assets match approved bytes in source and distribution',async()=>{
  const rows=(await readFile('assets/frozen.sha256','utf8')).trim().split('\n')
  assert.equal(rows.length,8)
  for(const row of rows){
    const [expected,path]=row.split('  ')
    for(const root of ['assets','dist/assets']){
      const bytes=await readFile(resolve(root,path))
      assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,path)
    }
  }
})

test('worker rejects damaged skill before relay with safe diagnostics',async()=>{
  const root=await mkdtemp(),supportSkillsDir=resolve(root,'skills')
  await cp(resolve(approved,'support-skills'),supportSkillsDir,{recursive:true})
  await writeFile(resolve(supportSkillsDir,'intent-triage/SKILL.md'),'PRIVATE_corrupt')
  let calls=0
  const bridge=createSkillBridge({...runtime(root,{async complete(){calls++}}),supportSkillsDir,allowedToolNames:['feishu_search']})
  const response=await bridge.chat({userId:'alice',message:'PRIVATE_question',history:[],sessionId:'s1',relaySessionId:'r1',allowedToolNames:['feishu_search'],revalidate:async()=>true,fileRefs:[]})
  await assert.rejects(response.text(),{message:'engine_turn_failed:assets:integrity'})
  assert.equal(calls,0)
})
