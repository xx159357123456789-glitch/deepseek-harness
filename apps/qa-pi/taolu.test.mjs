import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {businessTools} from './taolu/tools.mjs'
import {runPi} from './pi.mjs'
import {feishuMessages} from './feishu-fixture.mjs'

test('taolu release bundle and forbidden host dependency',async()=>{
  const src=await readFile('dist/taolu/index.js','utf8')
  const check=text=>{
    assert.match(text,/@earendil-works\/pi-agent-core/)
    assert.doesNotMatch(text,/new ReactLoopAgent|@deepseek-ai|D:[/\\]sqtl|SQTL_SOURCE|schemastery|source-audit/i)
  }
  check(src)
  assert.throws(()=>check(src+"\nimport '@deepseek-ai/cordis'"))
  assert.throws(()=>check(src+"\nimport 'D:/sqtl/host'"))
})

test('taolu Pi admits assigned business tools and continues with the logged gateway result',async t=>{
  const calls=[],events=[],requests=[]
  const server=createServer((req,res)=>{calls.push(req.url);res.end(JSON.stringify({result:'evidence'}))})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const name='taolu_gbd_feasibility',signal=new AbortController().signal
  const options={gateway:'http://127.0.0.1:'+server.address().port,signal}
  for(const denied of ['bash','pwsh','taolu_code_run','taolu_unknown'])assert.throws(()=>businessTools([denied],options))
  const tools=businessTools([name,'read','qa_answer'],options)
  assert.deepEqual(tools.map(t=>t.name).sort(),[name,'read','qa_answer'].sort())
  const answer=await runPi({model:{id:'fixture',api:'fixture',provider:'fixture'},systemPrompt:'test',history:[],question:'test',tools,signal,
    onEvent:e=>events.push(e.type),complete:async messages=>{
      requests.push(messages)
      if(requests.length===1)return {tool_calls:[{id:'id1',function:{name,arguments:JSON.stringify({diseaseOrTopic:'fixture'})}}]}
      return {content:'done'}
    }})
  assert.equal(answer,'done')
  assert.deepEqual(calls,['/api/gbd/check?q=fixture'])
  assert.equal(requests.length,2)
  assert.match(requests[1].at(-1).content,/evidence/)
  assert.equal(events.filter(e=>e==='turn_end').length,2)
  assert.ok(events.includes('tool_execution_end'))
  console.log(JSON.stringify({requests:requests.length,events,name}))
})

test('Feishu newest-first query stops after three readable entries',async()=>{
  const queries=[]
  const lookup=await feishuMessages(params=>{
    queries.push(params.get('sort_type'))
    return {items:[5,1,4,2,3].map(n=>({deleted:n===5,create_time:String(n),msg_type:'text',body:{content:JSON.stringify({text:String(n)})}})),has_more:true,page_token:'next'}
  })
  const rows=await lookup({start:new Date(0),end:new Date(31*86400000)},{latest:true})
  assert.deepEqual(queries,['ByCreateTimeDesc'])
  assert.deepEqual(rows.map(r=>r.text),['4','3','2'])
})
test('Feishu reads more than 500 messages and keeps only visible post text',async()=>{
  const pages=[]
  const lookup=await feishuMessages(params=>{
    const page=Number(params.get('page_token'))
    pages.push([page,Number(params.get('page_size'))])
    if(page<10)return {items:Array.from({length:50},()=>({msg_type:'text',body:{content:'{"text":"old"}'}})),has_more:true,page_token:String(page+1)}
    const post={title:'答疑',content:[[{tag:'text',text:'参考'},{tag:'a',text:'资料',href:'PRIVATE_LINK'}],[{tag:'at',user_name:'同事',user_id:'PRIVATE_ID'},{tag:'img',image_key:'PRIVATE_IMAGE'}]]}
    return {items:[{msg_type:'post',body:{content:JSON.stringify(post)}},{msg_type:'file',body:{content:'{"file_name":"需求表"}'}}]}
  })
  const rows=await lookup({start:new Date(0),end:new Date(31*86400000)})
  assert.deepEqual(pages,Array.from({length:11},(_,i)=>[i,50]))
  assert.equal(rows.length,502)
  assert.equal(rows[500].text,'答疑\n参考资料\n同事')
  assert.equal(rows[501].fileName,'需求表')
})
test('Feishu rejects an unfinished search after 50 pages',async()=>{
  let pages=0
  const lookup=await feishuMessages(()=>({items:[],has_more:true,page_token:String(++pages)}))
  await assert.rejects(lookup({start:new Date(0),end:new Date(86400000)}),{code:'GROUP_QUERY_LIMIT'})
  assert.equal(pages,50)
})
test('module-scoped skill, draft slots and science package',async()=>{
  const signal=new AbortController().signal
  const skills={'intent-triage':new URL('./assets/support-skills/intent-triage/SKILL.md',import.meta.url)}
  const {fileURLToPath}=await import('node:url')
  skills['intent-triage']=fileURLToPath(skills['intent-triage'])
  const log=[]
  const options={skills,signal,modules:['qa'],assets:{templates:[{id:'one',curlyVars:['field'],userMarkers:[]}]},log:(...row)=>log.push(row)}
  const tools=businessTools(['skill','taolu_scheme_draft','taolu_science_export','taolu_science_import'],options)
  const run=async(name,args)=>JSON.parse((await tools.find(t=>t.name===name).execute('x',args)).content[0].text)
  assert.ok((await run('skill',{name:'intent-triage'})).content.length>100)
  const restricted=businessTools(['skill'],{...options,modules:['mr']})
  await assert.rejects(restricted[0].execute('x',{name:'intent-triage'}),/denied/)
  await assert.rejects(run('taolu_scheme_draft',{templateId:'one',values:{unknown:'no'}}))
  await run('taolu_scheme_draft',{templateId:'one',values:{field:'yes'}})
  assert.equal(log.length,1)
  const json=await run('taolu_science_export',{title:'demo'})
  assert.equal((await run('taolu_science_import',{json})).title,'demo')
  assert.throws(()=>businessTools(['taolu_mr_catalog_search'],{signal}),/unsupported/)
})

test('session tools respect file references, user answers and unavailable execution',async()=>{
  const events=[],reads=[]
  const options={signal:new AbortController().signal,log:(...event)=>events.push(event),files:()=>[{name:'note.txt',attachmentId:'note'}],read:id=>{reads.push(id);return 'alpha\nbeta'},ask:async questions=>({answers:questions.map(q=>({id:q.id,text:'yes'}))})}
  assert.throws(()=>businessTools(['taolu_code_run'],options),/unsupported/)
  assert.deepEqual([events,reads],[[],[]])
  const tools=businessTools(['todo_write','ask_user_question','grep','present'],options)
  assert.ok(!tools.some(t=>t.name==='taolu_code_run'))
  const run=async(name,args)=>JSON.parse((await tools.find(t=>t.name===name).execute('x',args)).content[0].text)
  assert.equal((await run('grep',{pattern:'beta'})).matches[0].line,2)
  await assert.rejects(run('present',{files:[{path:'../note.txt'}]}))
  await run('present',{files:[{path:'note.txt'}]})
  assert.equal((await run('ask_user_question',{questions:[{id:'one',question:'continue?'}]})).answers[0].text,'yes')
  await assert.rejects(run('todo_write',{todos:['a','a'].map(content=>({content,status:'in_progress'}))}))
  await run('todo_write',{todos:[{content:'test',status:'pending'}]})
  assert.deepEqual(events.map(e=>e[0]),['taolu/present','todo/updated'])
})

test('plan and goal changes require exact user approval and current revision',async()=>{
  let answer='no',current
  const log=[]
  const tools=businessTools(['get_goal','create_goal','update_goal','exit_plan_mode'],{
    signal:new AbortController().signal,goal:()=>current,ask:async()=>({answers:[{text:answer}]}),
    log(type,data){if(type==='goal/updated')current=data;log.push(type)}
  })
  const run=(name,args)=>tools.find(t=>t.name===name).execute('id',args)
  await assert.rejects(run('exit_plan_mode',{plan:'# plan'}),/not approved/)
  await assert.rejects(run('create_goal',{objective:'draft'}),/not approved/)
  assert.deepEqual(log,[])
  answer='YES'
  await run('create_goal',{objective:'draft'})
  const update={goal_id:current.goal_id,revision:1,action:'pause'}
  await run('update_goal',update)
  assert.equal(current.status,'paused')
  await assert.rejects(run('update_goal',update),/stale/)
  await run('exit_plan_mode',{plan:'# plan'})
  assert.deepEqual(log,['goal/updated','goal/updated','plan/mode'])
})

test('refused and failed tools carry error status',async()=>{
  const signal=new AbortController().signal
  const tools=businessTools(['taolu_literature_decompose_topic','read'],{signal,read:()=>({kind:'failure'})})
  for(const tool of tools){
    const result=await tool.execute('id',{topic:'x',terms:['a','b'],relations:[]})
    assert.equal(result.isError,true)
    assert.equal(result.details.isError,true)
  }
})
