import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer,request} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createHash,randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {writeFile,readFile} from 'node:fs/promises'
import {zstdCompressSync} from 'node:zlib'
import {WebSocket} from 'ws'
import {mkdtemp,python} from './scratch.mjs'
import {createWorkbench} from './taolu/index.mjs'

const plain=m=>typeof m.content==='string'?m.content:m.content.map(part=>{assert.equal(part.type,'text');return part.text}).join('')
const hash=v=>createHash('sha256').update(v).digest('hex')
async function launch(t,args,env={}){
  const child=spawn(process.execPath,args,{env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,...env},stdio:['ignore','pipe','inherit']})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  const line=await Promise.race([once(child.stdout,'data').then(([b])=>b.toString()),once(child,'exit').then(([code])=>{throw Error('early exit '+code)})])
  return {child,line}
}
test('built QA startup and Feishu login redirect without contacting Feishu',{timeout:15000},async t=>{
  const root=await mkdtemp()
  const roles=resolve(root,'roles.json')
  await writeFile(roles,JSON.stringify({synthetic:'employee'}))
  const {line}=await launch(t,['dist/formal/module/backend/start.mjs'],{
    TEAM_EMPLOYEE_ROLES_FILE:roles,TEAM_ENGINE_TOOLS:'feishu_search',TEAM_EXPECTED_ORIGIN:'https://fixture.invalid',
    TEAM_FEISHU_APP_SECRET:'A'.repeat(32),TEAM_FEISHU_TENANT_KEY:'synthetic',TEAM_FEISHU_CALLBACK_URL:'https://fixture.invalid/hermes-qa/team/callback',
    TEAM_FEISHU_GROUP_ID:'oc_4dff92eb16989ecff8771dcd7d17425f',TEAM_PORT:'0',TEAM_STORE_PATH:resolve(root,'store.json'),
    TEAM_ENGINE_DATA_DIR:resolve(root,'data'),TEAM_RUNTIME_PYTHON:python,
    TEAM_HINDSIGHT_BASE_URL:'http://127.0.0.1:18889'
  })
  const origin='http://'+line.trim().split(' ').at(-1)
  assert.deepEqual(await (await fetch(origin+'/hermes-qa/team/health')).json(),{ok:true})
  const login=await fetch(origin+'/hermes-qa/team/login',{redirect:'manual'})
  assert.ok([302,303,307].includes(login.status))
  assert.equal(new URL(login.headers.get('location')).hostname,'open.feishu.cn')
  console.log(JSON.stringify({origin,login:login.status}))
})

test('gateway authentication admits one shared workbench account on same-origin HTTP and WebSocket requests',async t=>{
  const root=await mkdtemp(),home='/workbench/'
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const publicOrigin='https://fixture.invalid:'+server.address().port
  const model={id:'fixture',provider:'fixture',api:'openai-completions',baseUrl:'https://model.invalid'}
  const source=resolve(root,'history.zst')
  await writeFile(source,zstdCompressSync(await readFile('released-v0-real-shapes.jsonl')))
  const sessionId='released-v0-real-shapes'
  const account={id:'alice',digest:hash('a'),tools:[],history:{[sessionId]:source}}
  const config={root,model,apiKey:'fixture',browserAuth:'open',accounts:[account]}
  const gateway={...config,publicOrigin,gatewayAuth:true}
  assert.throws(()=>createWorkbench(server,config,home),/gateway authentication/)
  assert.throws(()=>createWorkbench(server,{...config,publicOrigin}),/gateway authentication/)
  assert.throws(()=>createWorkbench(server,{...gateway,gatewayAuth:'true'},home),/gateway authentication/)
  assert.throws(()=>createWorkbench(server,{...gateway,accounts:[account,{id:'bob',tools:[]}]},home),/one account/)
  assert.throws(()=>createWorkbench(server,{...gateway,publicOrigin:'http://fixture.invalid'},home),/invalid request/)
  assert.throws(()=>createWorkbench(server,{...gateway,browserAuth:undefined,accounts:[{id:'alice',tools:[]}]},home),/invalid request/)
  server.on('request',createWorkbench(server,gateway,home))
  const base='127.0.0.1:'+server.address().port
  const headers={host:new URL(publicOrigin).host,origin:publicOrigin,'sec-fetch-site':'same-origin'}
  async function send(path,headers,body){
    const req=request('http://'+base+path,{method:body?'POST':'GET',headers})
    req.end(body)
    const [res]=await once(req,'response')
    let text=''
    for await(const chunk of res)text+=chunk
    return {status:res.statusCode,location:res.headers.location,text}
  }
  const navigation={host:headers.host,'sec-fetch-site':'none'}
  const page=await send(home,navigation)
  assert.equal(page.status,200)
  assert.match(page.text,/workbench.mjs/)
  assert.deepEqual(await send('/login',navigation),{status:303,location:home,text:''})
  assert.equal((await send('/login',headers,'token=a')).status,403)
  const body=JSON.stringify({type:'client-request',rpcId:'1',method:'session/page',payload:{args:{request:{sessionId}}}})
  const history=await send('/api/session/page',headers,body)
  assert.equal(history.status,200)
  assert.ok(JSON.parse(history.text).result.value.records.length)
  const connect=headers=>new WebSocket('ws://'+base+'/api/remote.mux',{headers})
  for(const invalid of [navigation,{...headers,host:base},{...headers,origin:'https://other.invalid'},{...headers,'sec-fetch-site':'cross-site'},{...headers,authorization:'Bearer a'}]){
    assert.equal((await send('/api/session/page',invalid,body)).status,403)
    await assert.rejects(once(connect(invalid),'open'),{code:'ECONNRESET'})
  }
  assert.equal((await send(home,{...navigation,host:base})).status,403)
  const ws=connect(headers)
  t.after(()=>ws.terminate())
  await once(ws,'open')
  ws.send(JSON.stringify({type:'open',streamId:'1',endpoint:'session/follow',payload:{args:{request:{address:{kind:'session',sessionId}}}}}))
  const [frame]=await once(ws,'message')
  assert.equal(JSON.parse(frame).value.type,'snapshot')
})

test('standalone Pi session, file and literature, stream, account denial, reopen and abort',{timeout:25000},async t=>{
  const root=await mkdtemp(),config=resolve(root,'config.json'),source=resolve(root,'sample.zst')
  const sessionId='fixture',address={kind:'session',sessionId},requests=[],frames=[]
  const previous=[{type:'session',version:0,id:sessionId,createdAt:1,delegationDepth:0},{type:'user/message',seq:0,time:2,data:{role:'user',content:[{type:'text',text:'past'}],source:{kind:'user'}}}]
  previous.push({type:'assistant/message',seq:1,time:3,data:{message:{role:'assistant',content:[{type:'text',text:'legacy reply'}]}}})
  previous.push({type:'assistant/message',seq:2,time:4,data:{usage:{inputTokens:9,outputTokens:3},message:{role:'assistant',content:[{type:'tool-call',id:'old1',name:'read',arguments:'{}'}]}}})
  previous.push({type:'tool/result',seq:3,time:5,data:{message:{role:'user',content:[{type:'tool-result',toolCallId:'old1',content:[{type:'text',text:'old output'}]}]}}})
  previous.push({type:'user/message',seq:4,time:6,data:{role:'user',content:[{type:'text',text:'shadowed secret'}]}})
  previous.push({type:'user/message',seq:5,time:7,surfaceOp:'append',data:{role:'user',content:[{type:'text',text:'after summary'}]}})
  previous.push({type:'compaction/summary',seq:6,time:8,surfaceOp:{op:'replace',startSeq:4,endSeq:4},sourceEventSeqs:[4],data:{summary:[{type:'text',text:'only summary'}],shadowedSeqs:[4]}})
  const legacy=resolve(root,'original.txt'),attachmentId=hash('original')
  await writeFile(legacy,'original')
  previous[1].data.content.push({type:'file',attachment:{name:'original.txt',bytes:8,attachmentId}})
  previous.push({type:'system/message',seq:7,time:9,surfaceOp:'append',data:{role:'system',content:[{type:'text',text:'context'}]}})
  const bytes=Buffer.concat(previous.map(r=>zstdCompressSync(JSON.stringify(r)+'\n')))
  await writeFile(source,bytes)
  const malformed=resolve(root,'malformed.zst')
  await writeFile(malformed,zstdCompressSync(JSON.stringify({type:'session',id:'broken',version:99})+'\n'))
  const incomplete=resolve(root,'incomplete.zst')
  await writeFile(incomplete,zstdCompressSync([{type:'session',id:'missing',version:3},{type:'assistant/message',seq:0,data:{}}].map(row=>JSON.stringify(row)).join('\n')))
  const packed=resolve(root,'released.zst')
  await writeFile(packed,zstdCompressSync(await readFile('released-v0-real-shapes.jsonl')))
  const name='taolu_literature_decompose_topic'
  let file
  const modelServer=createServer(async(req,res)=>{
    const parts=[]
    for await(const p of req)parts.push(p)
    requests.push(JSON.parse(Buffer.concat(parts)))
    const i=requests.length
    if(i===7)return res.writeHead(400).end('PRIVATE_fixture')
    res.writeHead(200,{'content-type':'text/event-stream'})
    const send=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'msg'+i,object:'chat.completion.chunk',model:'fixture',usage:{prompt_tokens:11,completion_tokens:5,total_tokens:16},choices:[{index:0,delta,finish_reason}]})+'\n\n')
    send({role:'assistant'})
    if(i<=2){
      const args=i===1?{topic:'climate and heat',terms:['climate','heat'],relations:['AND']}:{attachmentId:file.attachmentId}
      send({tool_calls:[{index:0,id:'call'+i,type:'function',function:{name:i===1?name:'read',arguments:JSON.stringify(args)}}]})
      send({},'tool_calls')
    }else{
      send({content:i===3?'done':'waiting'})
      if(i===4)return
      send({},'stop')
    }
    res.end('data: [DONE]\n\n')
  })
  modelServer.listen(0,'127.0.0.1')
  await once(modelServer,'listening')
  t.after(()=>{modelServer.closeAllConnections();modelServer.close()})
  const model={id:'fixture',name:'Fixture',provider:'fixture',api:'openai-completions',baseUrl:'http://127.0.0.1:'+modelServer.address().port+'/v1',reasoning:false,input:['text','image'],contextWindow:32000,maxTokens:1024,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}
  await writeFile(config,JSON.stringify({root,port:0,model,apiKey:'fixture',systemPrompt:'Use assigned tools',accounts:[{id:'alice',digest:hash('a'),tools:[name,'read'],history:{fixture:source,broken:malformed,missing:incomplete,"released-v0-real-shapes":packed},attachmentRoot:root,attachments:{fixture:{[attachmentId]:legacy}}},{id:'bob',digest:hash('b'),tools:[]}]}))
  let origin,child
  const headers={'content-type':'application/json'}
  async function start(){
    const out=await launch(t,['dist/taolu/index.js',config])
    child=out.child
    origin='http://127.0.0.1:'+JSON.parse(out.line).port
    if(headers.cookie){
      assert.equal((await fetch(origin,{headers})).status,200)
      return
    }
    const login=await fetch(origin+'/login',{method:'POST',headers:{origin},body:new URLSearchParams({token:'a'}),redirect:'manual'})
    assert.equal(login.status,303)
    assert.equal(login.headers.get('location'),'/')
    headers.cookie=login.headers.get('set-cookie').split(';')[0]
    assert.equal((await fetch(origin,{headers:{cookie:headers.cookie+'x'}})).status,403)
    assert.equal((await fetch(origin+'/?token=a&token=b',{redirect:'manual'})).status,403)
  }
  await start()
  async function call(method,request,token='a'){
    const rpcId=randomUUID()
    const res=await fetch(origin+'/api/session/'+method,{method:'POST',headers:token==='a'?headers:{authorization:'Bearer '+token},body:JSON.stringify({type:'client-request',rpcId,method:'session/'+method,payload:{args:{request}}})})
    const response=await res.json()
    assert.equal(response.rpcId,rpcId)
    return response.result
  }
  assert.equal((await fetch(origin+'/api/session/list')).status,403)
  assert.match(await (await fetch(origin+'/',{headers})).text(),/workbench.mjs/)
  assert.equal((await fetch(origin+'/',{headers:{...headers,origin:'https://foreign.invalid'}})).status,403)
  assert.equal((await call('page',{address},'b')).ok,false)
  assert.equal((await call('page',{sessionId:'broken'})).ok,false)
  assert.equal((await call('page',{sessionId:'missing'})).ok,false)
  const listed=(await call('list',{})).value.items
  assert.equal(listed.filter(item=>item.unavailable).length,2)
  for(const id of [sessionId,'released-v0-real-shapes'])assert.ok(listed.some(item=>item.sessionId===id&&!item.unavailable))
  assert.deepEqual(listed.map(x=>x.updatedAt),listed.map(x=>x.updatedAt).sort((a,b)=>b-a))
  assert.equal((await fetch(origin,{headers:{authorization:'Bearer a'}})).status,200)
  assert.equal((await fetch(origin,{headers:{authorization:'Bearer wrong'}})).status,403)
  assert.equal((await call('create',{sessionId:'other'})).value.sessionId,'other')
  assert.equal((await call('attachment',{sessionId:'other',attachmentId})).ok,false)
  assert.equal((await call('skills',{sessionId})).value.items.length,0)
  assert.equal((await call('answer',{sessionId,id:'not-pending',answers:[]})).ok,false)
  assert.equal((await call('create',{sessionId})).value.sessionId,sessionId)
  const upload=await fetch(origin+'/api/session/uploadFileBinary?sessionId=fixture&name=data.txt',{method:'POST',headers:{...headers,'content-type':'application/octet-stream'},body:'sample contents'})
  const receipt=(await upload.json()).value
  file=receipt.file
  async function follow(){
    const ws=new WebSocket(origin.replace('http:','ws:')+'/api/remote.mux',{headers:{cookie:headers.cookie,origin}})
    t.after(()=>ws.terminate())
    await once(ws,'open')
    ws.on('message',raw=>frames.push(JSON.parse(raw).value))
    ws.send(JSON.stringify({type:'open',streamId:'1',endpoint:'session/follow',payload:{args:{request:{address,assistantStream:true}}}}))
    await once(ws,'message')
    assert.equal(frames.at(-1).type,'snapshot')
    return ws
  }
  const ws=await follow()
  const wait=async(socket,predicate)=>{
    for(;;){
      const value=frames.at(-1)
      if(value.event?.type==='turn/end'&&value.event.data.reason.kind==='error')throw Error('turn/end '+value.event.data.reason.category)
      if(predicate(value))return
      await once(socket,'message',{signal:AbortSignal.timeout(8000)})
    }
  }
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  const imageUpload=await fetch(origin+'/api/session/uploadFileBinary?sessionId=fixture&name=sample.png',{method:'POST',headers:{...headers,'content-type':'application/octet-stream'},body:png})
  const image=(await imageUpload.json()).value
  assert.equal(image.file.mediaType,'image/png')
  assert.equal((await call('attachment',{sessionId,attachmentId:image.file.attachmentId})).ok,false)
  const question={sessionId,requestId:'first',mode:'queue',content:[{type:'text',text:'draft'},{type:'file',receiptId:receipt.receiptId},{type:'file',receiptId:image.receiptId}]}
  assert.equal((await call('prompt',question)).value.accepted,true)
  await wait(ws,v=>v.event?.type==='turn/end')
  assert.equal(frames.at(-1).event.data.reason.kind,'completed')
  assert.equal(requests.length,3)
  assert.ok(requests[0].tools.some(t=>t.function.name===name))
  assert.match(JSON.stringify(requests[0].messages),/past/)
  assert.ok(JSON.stringify(requests[0].messages).includes(png.toString('base64')))
  assert.doesNotMatch(JSON.stringify(requests[0].messages),/shadowed secret/)
  assert.match(JSON.stringify(requests[0].messages),/only summary.*after summary/)
  assert.match(JSON.stringify(requests[1].messages.at(-1)),/climate/)
  assert.match(JSON.stringify(requests[2].messages.at(-1)),/sample contents/)
  assert.ok(frames.some(f=>f.frame?.chunk?.text==='done'))
  assert.equal(frames.find(f=>f.event?.type==='tool/result').event.data.meta.tool,name)
  await t.test('a trailing tool result shares the assistant page budget',async()=>{
    const throughSeq=frames.find(f=>f.event?.type==='tool/result').event.seq
    const page=(await call('page',{address,throughSeq,maxMessages:1})).value
    assert.deepEqual(page.records.map(row=>row.event.type),['assistant/message','tool/call','tool/result'])
    assert.equal(page.hasMore,true)
    const system=(await call('page',{address,throughSeq:7,maxMessages:1})).value
    assert.deepEqual(system.records.map(row=>row.event.type),['user/message','compaction/summary','system/message'])
  })
  ws.terminate()
  child.kill()
  await once(child,'exit')
  await writeFile(config,JSON.stringify({...JSON.parse(await readFile(config,'utf8')),port:Number(new URL(origin).port)}))
  await start()
  const getFile=id=>call('attachment',{sessionId,attachmentId:id})
  assert.equal((await getFile(image.file.attachmentId)).value.data,png.toString('base64'))
  assert.equal(Buffer.from((await getFile(attachmentId)).value.data,'base64').toString(),'original')
  assert.equal(Buffer.from((await getFile(file.attachmentId)).value.data,'base64').toString(),'sample contents')
  assert.equal((await getFile('../config.json')).ok,false)
  assert.equal((await call('attachment',{sessionId,attachmentId},'b')).ok,false)
  await writeFile(legacy,'tampered')
  assert.equal((await getFile(attachmentId)).ok,false)
  await writeFile(legacy,'original')
  assert.equal((await call('page',{address,throughSeq:999})).ok,false)
  const page=(await call('page',{address,throughSeq:17})).value
  const group=(await call('page',{sessionId:'released-v0-real-shapes',throughSeq:14,maxMessages:1})).value
  assert.equal(group.records[0].event.seq,9)
  assert.equal(group.hasMore,true)
  assert.match(JSON.stringify(page),/done/)
  const replies=page.records.filter(r=>r.event.type==='assistant/message').map(r=>r.event.data.message)
  assert.equal(replies[1].usage.totalTokens,12)
  assert.ok(requests[0].messages.some(m=>m.role==='tool'&&m.tool_call_id==='old1'&&m.content==='old output'))
  assert.equal(replies[0].usage,undefined)
  assert.equal(replies.at(-1).usage.totalTokens,16)
  assert.equal(replies.at(-1).usage.input,11)
  assert.equal(replies.at(-1).usage.output,5)
  assert.match(JSON.stringify(requests[0].messages),/legacy reply/)
  assert.equal((await call('prompt',question)).value.accepted,true)
  assert.equal(requests.length,3)
  const second=await follow()
  for(const [i,text] of ['/plan','/plan off','/goal review','/compact user summary'].entries()){
    const command={sessionId,requestId:'command'+i,content:[{type:'text',text}]}
    assert.equal((await call('prompt',command)).value.accepted,true)
    assert.equal((await call('prompt',command)).value.accepted,true)
  }
  assert.equal((await call('page',{address})).value.records.filter(r=>r.event.type==='goal/updated').length,1)
  await call('prompt',{sessionId,requestId:'next',mode:'queue',content:[{type:'text',text:'cancel'}]})
  await wait(second,v=>v.frame?.chunk?.text==='waiting')
  assert.match(JSON.stringify(requests[3].messages),/user summary/)
  assert.doesNotMatch(JSON.stringify(requests[3].messages),/old output/)
  assert.equal((await call('prompt',{...question,requestId:'queued',content:[{type:'text',text:'queued'}]})).value.queued,true)
  assert.equal((await call('prompt',{...question,requestId:'queued2',content:[{type:'text',text:'queued2'}]})).value.queued,true)
  assert.equal((await call('cancel',{sessionId})).value.accepted,true)
  for(let i=0;i<200&&!frames.some(v=>v.event?.type==='turn/end'&&v.event.data.turn===4);i++)await new Promise(r=>setTimeout(r,20))
  const rows=(await call('page',{address})).value.records.map(r=>r.event).filter(e=>e.seq>6)
  console.log(JSON.stringify(rows.map(({seq,type,data,surfaceOp})=>({seq,type,surfaceOp,id:data.source?.rpcId,stream:data.stream,interrupted:data.interrupted,reason:data.reason,role:data.message?.role}))))
  assert.deepEqual(rows.filter(e=>e.type==='turn/end').map(e=>e.data.reason.kind),['completed','aborted','completed','completed'])
  assert.deepEqual(rows.filter(e=>e.type==='user/message').map(e=>e.data.source.rpcId),['first','next','queued','queued2'])
  assert.deepEqual(requests.slice(4,6).map(r=>plain(r.messages.at(-1))),['queued','queued2'])
  assert.match(JSON.stringify(requests[4].messages),/waiting/)
  assert.equal(rows.find(e=>e.data.interrupted).data.message.content[0].text,'waiting')
  for(const e of rows){
    if(['user/message','assistant/message','tool/result'].includes(e.type))assert.equal(e.surfaceOp,'append')
    if(e.type==='assistant/message')assert.ok(Array.isArray(e.data.stream))
    if(e.type==='tool/result')assert.equal(e.data.message.content[0].type,'tool-result')
  }
  await call('prompt',{...question,requestId:'failure',content:[{type:'text',text:'fail'}]})
  await assert.rejects(wait(second,v=>v.frame?.chunk?.text==='waiting'),/^Error: turn\/end model$/)
  const released='released-v0-real-shapes'
  assert.equal((await call('prompt',{sessionId:released,requestId:'resume',content:[{type:'text',text:'continue'}]})).value.accepted,true)
  for(let i=0;i<100&&!requests[7];i++)await new Promise(r=>setTimeout(r,20))
  assert.deepEqual(requests[7].messages.filter(m=>m.role!=='system').map(plain),['current checkpoint','hello','late','continue'])
  assert.doesNotMatch(JSON.stringify(frames),/PRIVATE_fixture/)
  assert.equal(hash(await readFile(source)),hash(bytes))
  const switched=await fetch(origin+'/?token=b',{redirect:'manual',headers})
  assert.equal(switched.status,303)
  assert.equal((await fetch(origin,{headers})).status,403)
  const bob={cookie:switched.headers.get('set-cookie').split(';')[0]}
  assert.equal((await fetch(origin+'/logout',{method:'POST',headers:bob})).status,204)
  assert.equal((await fetch(origin,{headers:bob})).status,403)
  const short=resolve(root,'short.json')
  await writeFile(short,JSON.stringify({...JSON.parse(await readFile(config,'utf8')),port:0,cookieSeconds:1}))
  const expiring=await launch(t,['dist/taolu/index.js',short])
  const base='http://127.0.0.1:'+JSON.parse(expiring.line).port
  const login=await fetch(base+'/?token=a',{redirect:'manual'})
  const cookie=login.headers.get('set-cookie').split(';')[0]
  const stream=new WebSocket(base.replace('http:','ws:')+'/api/remote.mux',{headers:{cookie,origin:base}})
  await once(stream,'open')
  assert.equal((await once(stream,'close',{signal:AbortSignal.timeout(4000)}))[0],1008)
  assert.equal((await fetch(base,{headers:{cookie}})).status,403)
  const single={...JSON.parse(await readFile(config,'utf8')),port:0,browserAuth:'open',accounts:[{id:'local',tools:[]}]}
  const loopback=resolve(root,'local.json')
  await writeFile(loopback,JSON.stringify(single))
  const local=await launch(t,['dist/taolu/index.js',loopback])
  const home='http://127.0.0.1:'+JSON.parse(local.line).port
  assert.match(await (await fetch(home)).text(),/workbench.mjs/)
  const script=await fetch(home+'/workbench.mjs')
  assert.equal(script.status,200)
  const js=await script.text()
  assert.match(js,/wss:/)
  assert.ok(js.includes("if(id!==sessionId){input.value='';file.value=''}"))
  assert.ok(js.includes("active!==socket"))
  assert.equal((await fetch(origin+'/login')).status,200)
  assert.match(js,/正在重连/)
  assert.doesNotMatch(js,/\?{3}/)
  assert.equal((await fetch(home,{headers:{origin:'https://foreign.invalid'}})).status,403)
  console.log(JSON.stringify({origin,requests:requests.length,tools:[name,'read'],frames:frames.map(f=>f.event?.type||f.frame?.type||f.type),aborted:true,isolated:true,reopened:true}))
})
