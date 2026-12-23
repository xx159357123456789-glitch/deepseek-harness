import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import {mkdtemp,python} from './scratch.mjs'
import {execFileSync} from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createTeamHandler } from './formal/module/backend/team-web/team-handler.mjs'

const serverTools = ['kb_search', 'feishu_search']
test('PubMed connects directly without a proxy and honors explicit HTTPS proxy settings',()=>{
  const script=`
import io, json, urllib.request, urllib.response
from assets.tools.bot_tools import run_tool

def respond(self, request):
    if request.host.startswith("127.0.0.1:"):
        raise ConnectionRefusedError()
    targets.append(request.host)
    data = b'{"esearchresult":{"count":"0","idlist":[]}}'
    response = urllib.response.addinfourl(io.BytesIO(data), {}, request.full_url, 200)
    response.msg = "OK"
    return response

targets = []
urllib.request.proxy_bypass = lambda host: False
urllib.request.HTTPSHandler.https_open = respond
result = run_tool("pubmed_search", {"query":"climate"})
print(json.dumps([targets, result]))
`
  const run=env=>JSON.parse(execFileSync(python,['-B','-c',script],{env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,...env},encoding:'utf8'}))
  const success='PubMed 检索成功：0 条结果。'
  assert.deepEqual(run({}),[['eutils.ncbi.nlm.nih.gov'],success])
  assert.deepEqual(run({HTTPS_PROXY:'http://proxy.invalid:3128'}),[['proxy.invalid:3128'],success])
  assert.deepEqual(run({https_proxy:'https://secure.invalid:443'}),[['secure.invalid:443'],success])
  const [targets,result]=run({HTTPS_PROXY:'ftp://proxy.invalid'})
  assert.deepEqual(targets,[])
  assert.match(result,/检索失败/)
})

test('L1 invalid server grants', () => {
  for (const names of [['other'], ['kb_search','kb_search']]) assert.throws(() => createTeamHandler({cleanEngineToolAllowlist:names}), /ALLOWLIST_INVALID/)
})

test('L2 tools, privacy and revocation', async t => {
  const dir = await mkdtemp('./run-')
  const storePath = dir + '/store.json'
  const users = new Map()
  const calls = []
  const turns = []
  let duringLookup, afterAnswer
  const handler = createTeamHandler({
    storePath, testIdentity:true, cleanEngineToolAllowlist:serverTools,
    authenticate:async (_, {id}) => users.get(id),
    auth:{
      verify:async id => users.get(id),
      lookupMessages:async id => {
        calls.push(id)
        await duringLookup?.()
        return [{text:'needle PRIVATE_BODY 答疑记录'}, {fileName:'needle PRIVATE_FILE 需求表'}, {text:'unrelated'}]
      }
    },
    relay:{status:async () => ({paired:true})},
    cleanEngineChat:async input => {
      turns.push({tools:input.allowedToolNames, history:input.history, callback:!!input.feishuSearch})
      const answer = input.message === 'ordinary' ? 'normal' : input.feishuSearch ? await input.feishuSearch({query:input.message}) : 'disabled'
      await afterAnswer?.()
      return Response.json({answer})
    }
  })
  const server = createServer((req,res) => handler(req,res,req.url).then(ok => {if (!ok && !res.writableEnded) res.writeHead(404).end()}))
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))

  })
  const origin = 'http://127.0.0.1:' + server.address().port
  let cookie='', csrf='', path
  const evidence = {origin, roles:[], cases:[]}
  async function request(route, data, status=200) {
    const response = await fetch(origin+'/hermes-qa/team/'+route,{method:data?'POST':'GET',headers:{origin,cookie,'x-csrf-token':csrf,'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(3000)})
    const raw = await response.text()
    assert.equal(raw.includes('PRIVATE_'),false)
    assert.equal(response.status,status,route+' '+response.status)
    evidence.cases.push([route.replace(/sessions\/[\w-]+/,'sessions/id'),response.status])
    const result = JSON.parse(raw)
    if (route==='login') {
      cookie=response.headers.get('set-cookie').split(';')[0]
      csrf=result.csrf
    }
    return result
  }
  async function login(id,role) {
    users.set(id,{role,authId:id,userId:id,expiresAt:Date.now()+60000,feishuVerified:true,employeeLicensed:true,designatedGroupAllowed:true,allowedToolNames:[...serverTools,'pubmed_search']})
    await request('login',{id})
    path='sessions/'+(await request('sessions',{},201)).session.id
  }
  const chat=(message,status)=>request(path+'/chat',{message},status)
  for(const role of ['owner','reviewer','employee']) {
    await login(role,role)
    const hit=await chat('needle')
    assert.match(hit.answer,/ 2 /)
    assert.deepEqual(turns.at(-1).tools,['feishu_search','kb_search'])
    assert.equal(calls.at(-1),role)
    evidence.roles.push({role,tools:turns.at(-1).tools,answer:hit.answer})
    await request('experience/pending',undefined,role==='employee'?403:200)
  }
  assert.equal((await request('role')).canManage,false)
  await request('role/sample/approve',{},404)
  assert.match((await chat('absent')).answer,/ 0 /)
  const actor=users.get('employee')
  for(const grants of [[],null,['kb_search']]) {
    actor.allowedToolNames=grants
    assert.equal((await chat('needle')).answer,'disabled')
    assert.equal(turns.at(-1).callback,false)
    assert.deepEqual(turns.at(-1).tools,grants || [])
  }
  assert.equal(calls.length,4)
  delete actor.allowedToolNames
  for(const [query,count] of [['答疑需求',2],['答疑，答疑',1],['记录 需求',2],['答，求',0]]){
    const {answer}=await chat(query)
    assert.equal(answer,count ? '近31天指定群中匹配 '+count+' 条消息，请在原群核实详情。' : '检索词太短，未执行指定群检索。')
  }
  assert.equal((await chat('ordinary')).answer,'normal')
  assert.deepEqual(turns.at(-1).tools,['feishu_search','kb_search'])
  const before=await readFile(storePath,'utf8')
  duringLookup=()=>{actor.allowedToolNames=[]}
  await chat('needle',401)
  duringLookup=null
  actor.allowedToolNames=serverTools
  afterAnswer=()=>{actor.allowedToolNames=[]}
  await chat('needle',401)
  afterAnswer=null
  assert.equal(await readFile(storePath,'utf8'),before)
  actor.allowedToolNames=serverTools
  const old=path
  duringLookup=()=>login('next','employee')
  await chat('needle',401)
  duringLookup=null
  await request(old,undefined,404)
  await request(old+'/chat',{message:'needle'},404)
  assert.equal((await chat('ordinary')).answer,'normal')
  assert.deepEqual(turns.at(-1).history,[])
  users.get('next').designatedGroupAllowed=false
  await chat('needle',401)
  assert.equal(calls.length,11)
  assert.equal((await readFile(storePath,'utf8')+JSON.stringify(turns)).includes('PRIVATE_'),false)
  console.log(JSON.stringify({...evidence,calls,turns:turns.map(({tools,callback})=>({tools,callback}))}))
})
