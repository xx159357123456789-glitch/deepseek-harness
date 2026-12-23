import {TAOLU_SKILL_MODULES,TAOLU_MODULE_IDS,parseModuleSelection,renderModuleSection} from './modules.mjs'
import {createServer} from 'node:http'
import {randomUUID,createHash,randomBytes,createHmac} from 'node:crypto'
import {unlinkSync,existsSync,statSync,realpathSync,mkdirSync,readFileSync,writeFileSync,appendFileSync,readdirSync} from 'node:fs'
import {join,resolve,relative,isAbsolute} from 'node:path'
import {zstdDecompressSync} from 'node:zlib'
import {WebSocketServer} from 'ws'
import {drivePi,emptyUsage} from '../pi.mjs'
import {businessTools} from './tools.mjs'
import {streamSimple} from '@earendil-works/pi-ai/api/openai-completions'

/** Attach WebSocket follow and return the HTTP handler for this listener. */
export function createWorkbench(server,config,home='/'){
  const openBrowser=config.browserAuth==='open'
  const gatewayAuth=openBrowser&&config.gatewayAuth===true
  if(openBrowser&&!gatewayAuth&&(home!=='/'||config.publicOrigin))throw Error('workbench requires gateway authentication')
  const {model,accounts,root}=config
  if(!config.apiKey||model?.api!=='openai-completions'||!model?.id||!model.provider||!model.api||!model.baseUrl||!root||!accounts.length)throw Error('configuration')
  if(new Set(accounts.map(a=>a.id)).size!==accounts.length||accounts.some(a=>typeof a.id!=='string'||!a.id))throw Error('accounts')
  if(openBrowser&&accounts.length!==1)throw Error('open workbench requires one account')
  const endpoint=new URL(model.baseUrl)
  if(endpoint.protocol!=='https:'&&!(endpoint.protocol==='http:'&&endpoint.hostname==='127.0.0.1'))throw Error('transport')
  for(const user of accounts)businessTools(user.tools,{skills:user.skills,gateway:config.gateway,assets:config.assets})
  const sessions=new Map()
  const hash=s=>createHash('sha256').update(s).digest('hex')
  const check=b=>{if(!b)throw Error('invalid request')}
  const entry=event=>({type:'event',event})
  const auth=resolve(root,'.auth')
  mkdirSync(auth,{recursive:true,mode:0o700})
  const secret=join(auth,'key')
  if(!existsSync(secret))writeFileSync(secret,randomBytes(32),{flag:'wx',mode:0o600})
  const key=readFileSync(secret),tickets=new Map()
  check(key.length===32)
  const publicURL=config.publicOrigin&&new URL(config.publicOrigin)
  if(publicURL)check(publicURL.origin===config.publicOrigin&&publicURL.protocol==='https:')
  const trusted=()=>publicURL??new URL('http://'+server.address().address+':'+server.address().port)
  function issue(host,user,expires,nonce,restore=false){
    const value=nonce+'.'+createHmac('sha256',key).update(JSON.stringify([host,user.id,user.digest,expires,nonce])).digest('base64url')
    const path=join(auth,hash(value))
    if(restore)check(existsSync(path))
    else writeFileSync(path,JSON.stringify({id:user.id,expires}),{flag:'wx',mode:0o600})
    const clients=new Set()
    const revoke=()=>{tickets.delete(value);if(existsSync(path))unlinkSync(path);for(const c of clients)c.close(1008)}
    const timer=setTimeout(revoke,expires-Date.now())
    timer.unref()
    const ticket={value,user,clients,expires,timer,revoke(){clearTimeout(timer);revoke()}}
    tickets.set(value,ticket)
    return ticket
  }
  const lifetime=config.cookieSeconds??86400
  check(Number.isSafeInteger(lifetime)&&lifetime>0&&lifetime<=2147483)
  if(!openBrowser)check(new Set(accounts.map(a=>a.digest)).size===accounts.length&&accounts.every(a=>/^[a-f0-9]{64}$/.test(a.digest)))
  function ownerFor(user,ticket){
    const dir=resolve(root,hash(user.id))
    mkdirSync(dir,{recursive:true})
    return {dir,user,ticket}
  }
  function account(req,res){
    check(!req.headers['sec-fetch-site']||['none','same-origin'].includes(req.headers['sec-fetch-site']))
    const {host,origin}=trusted()
    check(req.headers.host===host&&(!req.headers.origin||req.headers.origin===origin))
    const url=new URL(req.url,origin)
    check(url.origin===origin)
    if(gatewayAuth){
      check(['127.0.0.1','::1'].includes(server.address().address)&&req.headers.authorization===undefined)
      if(!res||req.method==='POST')check(req.headers.origin===origin)
      check(!url.searchParams.has('token')&&url.pathname!=='/logout')
      if(url.pathname==='/login'){
        check(res&&req.method==='GET')
        res.writeHead(303,{location:home,'cache-control':'no-store'}).end()
        return
      }
      return ownerFor(accounts[0])
    }
    const name='dsh-auth-'+createHash('sha256').update(host).digest('base64url')
    const cookies=(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='))
    check(cookies.length<=1)
    const old=cookies[0]?.slice(name.length+1)
    let ticket=tickets.get(old)
    if(old&&!ticket&&existsSync(join(auth,hash(old)))){
      const {id,expires}=JSON.parse(readFileSync(join(auth,hash(old))))
      const user=accounts.find(u=>u.id===id)
      if(user&&expires>Date.now()){
        ticket=issue(host,user,expires,old.split('.')[0],true)
        check(ticket.value===old)
      }
    }
    if(res&&req.url==='/login'&&req.method==='GET'){
      res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'"}).end('<form method="post"><input required type="password" name="token"><button>登录</button></form>')
      return
    }
    if(req.loginToken!==undefined||url.searchParams.has('token')||url.pathname==='/logout'){
      check(res&&!req.headers.authorization&&!openBrowser)
      const logout=url.pathname==='/logout'
      let value=''
      if(logout)check(req.method==='POST'&&ticket)
      else{
        check(req.loginToken!==undefined||!publicURL&&req.method==='GET'&&url.pathname==='/'&&url.searchParams.getAll('token').length===1)
        const token=req.loginToken??url.searchParams.get('token')
        const user=accounts.find(a=>token&&a.digest===hash(token))
        check(user)
        const expires=Date.now()+lifetime*1000
        const nonce=randomUUID()
        value=issue(host,user,expires,nonce).value
      }
      ticket?.revoke()
      res.writeHead(logout?204:303,{'cache-control':'no-store','referrer-policy':'no-referrer',location:home,'set-cookie':name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+(logout?0:lifetime)+(publicURL?'; Secure':'')}).end()
      return
    }
    check(!old||ticket&&ticket.expires>Date.now()&&!req.headers.authorization)
    const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
    const user=openBrowser&&!req.headers.authorization?accounts[0]:ticket?.user??accounts.find(u=>token&&u.digest===hash(token))
    check(user&&user.id)
    return ownerFor(user,ticket)
  }
  function readHistory(path){
    let input=readFileSync(path),limit=67108864
    const parts=[]
    while(input.length){
      check(limit>0)
      const {buffer,engine}=zstdDecompressSync(input,{info:true,maxOutputLength:limit})
      check(engine.bytesWritten>0)
      input=input.subarray(engine.bytesWritten)
      limit-=buffer.length
      parts.push(buffer)
    }
    return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts))
  }
  function open(owner,id,create=false){
    check(typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id))
    const path=join(owner.dir,id+'.jsonl')
    if(sessions.has(path))return sessions.get(path)
    const source=owner.user.history?.[id]
    let rows=[]
    if(typeof source==='string'){
      rows=readHistory(source).trimEnd().split('\n').map(JSON.parse)
      check(rows[0].type==='session'&&rows[0].id===id&&[0,3].includes(rows[0].version))
    }
    if(existsSync(path))rows.push(...readFileSync(path,'utf8').split('\n').filter(Boolean).map(JSON.parse))
    if(!rows.length){
      check(create)
      rows.push({type:'session',version:3,id,createdAt:Date.now(),isSeeded:false,delegationDepth:0})
      writeFileSync(path,JSON.stringify(rows[0])+'\n',{flag:'wx'})
    }
    const [header,...events]=rows
    check(header.type==='session'&&header.id===id&&[0,3].includes(header.version)&&events.every((e,i)=>e.seq===i&&typeof e.type==='string'&&e.data&&typeof e.data==='object'))
    for(const e of events){
      if(e.type==='user/message')check(Array.isArray(e.data.content))
      if(e.type==='assistant/message')check(Array.isArray(e.data.message?.content))
    }
    for(const e of events){
      if(e.type==='tool/result'&&e.data.message){
        const blocks=e.data.message.content
        check(Array.isArray(blocks)&&blocks.length===1&&blocks[0].type==='tool-result')
        const {toolCallId,content,isError}=blocks[0]
        check(typeof toolCallId==='string'&&Array.isArray(content))
        Object.assign(e.data,{toolCallId,content,isError:!!isError})
      }
      if(e.type!=='assistant/message')continue
      const m=e.data.message,u=m.usage??e.data.usage
      if(!u)continue
      const input=u.input??u.inputTokens??0,output=u.output??u.outputTokens??0
      check([input,output].every(n=>Number.isSafeInteger(n)&&n>=0))
      m.usage={...emptyUsage(),...u,input,output,totalTokens:u.totalTokens??input+output}
    }
    const listeners=new Set()
    const emit=v=>{for(const send of listeners)send(v)}
    function log(type,data){
      const event={type,seq:events.length,time:Date.now(),data}
      if(['assistant/message','user/message','tool/result'].includes(type))event.surfaceOp='append'
      if(type==='tool/result')data.message={id:randomUUID(),role:'user',content:[{type:'tool-result',toolCallId:data.toolCallId,content:data.content,isError:data.isError}]}
      appendFileSync(path,JSON.stringify(event)+'\n')
      events.push(event)
      emit(entry(event))
      return event.seq
    }
    const s={id,header,events,log,emit,listeners,revision:0,queue:[],files:new Map(),owner:{dir:owner.dir,user:owner.user}}
    sessions.set(path,s)
    return s
  }
  function upload(s,name,bytes){
    check(name&&name.length<=240&&!/[\\/\x00-\x1f]/.test(name))
    const receiptId=randomUUID(),attachmentId=randomUUID()
    const file={attachmentId,name,bytes:bytes.length,sha256:hash(bytes)}
    const prefix=bytes.subarray(0,12).toString('hex')
    if(prefix.startsWith('89504e470d0a1a0a'))file.mediaType='image/png'
    if(prefix.startsWith('ffd8ff'))file.mediaType='image/jpeg'
    if(/^47494638(37|39)61/.test(prefix))file.mediaType='image/gif'
    if(/^52494646........57454250/.test(prefix))file.mediaType='image/webp'
    writeFileSync(join(s.owner.dir,attachmentId+'.bin'),bytes,{flag:'wx'})
    s.files.set(receiptId,file)
    return {receiptId,file}
  }
  function attachment(s,attachmentId){
        check(typeof attachmentId==='string')
        const legacy=/^[a-f0-9]{64}$/.test(attachmentId)
        check(legacy||/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(attachmentId))
        const ref=s.events.filter(e=>e.type==='user/message').flatMap(e=>e.data.content).map(p=>p.attachment??p.file).find(f=>f?.attachmentId===attachmentId)
        check(ref)
        const user=s.owner.user
        const source=user.attachments?.[s.id]?.[attachmentId]
        check(!legacy||source)
        const base=realpathSync(source?user.attachmentRoot:s.owner.dir)
        const path=realpathSync(source??join(base,attachmentId+'.bin'))
        const rel=relative(base,path)
        check(rel&&!rel.startsWith('..')&&!isAbsolute(rel))
        const stat=statSync(path)
        check(stat.isFile()&&stat.size<=8388608)
        const bytes=readFileSync(path)
        check(bytes.length<=8388608&&(ref.bytes===undefined||ref.bytes===bytes.length))
        check(hash(bytes)===(legacy?attachmentId:ref.sha256??user.attachmentHashes?.[s.id]?.[attachmentId]))
        return {ref,bytes}
  }
  function textOf(parts){
    return parts.map(p=>p.type==='text'?p.text:['image','file'].includes(p.type)?JSON.stringify(p.file??p.attachment):'').join('\n')
  }
  function userContent(s,parts){
    const text=textOf(parts)
    const images=parts.filter(p=>p.type==='image'&&model.input.includes('image')).map(p=>{
      const {ref,bytes}=attachment(s,p.attachment.attachmentId)
      check(['image/png','image/jpeg','image/webp','image/gif'].includes(ref.mediaType))
      return {type:'image',mimeType:ref.mediaType,data:bytes.toString('base64')}
    })
    return images.length?[{type:'text',text},...images]:text
  }
  function prompt(s,r){
    check(typeof r.requestId==='string'&&r.requestId.length>0)
    if(s.events.some(e=>e.data?.source?.rpcId===r.requestId))return {accepted:true}
    check(Array.isArray(r.content))
    if(s.controller){
      check(r.mode==='queue'&&s.queue.length<20)
      if(!s.queue.some(item=>item.requestId===r.requestId)){
        check(r.content.length&&r.content.every(p=>p.type==='text'?typeof p.text==='string'&&p.text.trim():p.type==='file'&&s.files.has(p.receiptId)))
        s.queue.push(r)
        s.emit({type:'queue',size:s.queue.length})
      }
      return {accepted:true,queued:true}
    }
    const content=r.content.map(p=>{
      if(p.type==='text'&&typeof p.text==='string')return {type:'text',text:p.text}
      check(p.type==='file'&&s.files.has(p.receiptId))
      const file=s.files.get(p.receiptId)
      if(file.mediaType){
        check(model.input.includes('image'))
        return {type:'image',attachment:file}
      }
      return {type:'file',file}
    })
    check(textOf(content).trim())
    const command=content.length===1&&content[0].type==='text'?content[0].text.trim():''
    const source={kind:'user',rpcId:r.requestId}
    if(command==='/plan'||command==='/plan off'){
      s.log('plan/mode',{active:command==='/plan',source})
      return {accepted:true}
    }
    if(command.startsWith('/goal ')){
      const objective=command.slice(6).trim()
      check(objective.length>0&&objective.length<=4000)
      s.log('goal/updated',{goal_id:randomUUID(),revision:1,objective,status:'active',source})
      return {accepted:true}
    }
    if(command.startsWith('/compact ')){
      const text=command.slice(9).trim()
      check(text&&s.events.length)
      s.log('compaction/summary',{summary:[{type:'text',text}],shadowedSeqs:s.events.map(e=>e.seq),source})
      return {accepted:true}
    }
    if(content.length===1&&content[0].type==='text'&&/^\/modules\s/.test(content[0].text)){
      const selection=parseModuleSelection(content[0].text.slice(8))
      check(selection.kind==='ok')
      s.log('taolu/modules',{modules:selection.modules,source})
      return {accepted:true}
    }
    const history=[]
    const surface=[]
    for(const e of s.events){
      const op=e.surfaceOp
      if(op?.op==='replace'){
        const start=surface.findIndex(row=>row.seq===(op.start??op.startSeq))
        const end=surface.findIndex(row=>row.seq===(op.end??op.endSeq))
        check(start>=0&&end>=start)
        surface.splice(start,end-start+1,e)
      }else if(e.type==='compaction/summary'&&e.data.shadowedSeqs?.length&&!e.data.compactionId){
        const hidden=new Set(e.data.shadowedSeqs)
        const start=surface.findIndex(row=>hidden.has(row.seq))
        check(start>=0)
        for(let i=surface.length-1;i>=start;i--)if(hidden.has(surface[i].seq))surface.splice(i,1)
        surface.splice(start,0,e)
      }else surface.push(e)
    }
    for(const [position,e] of surface.entries()){
      if(e.type==='compaction/summary'&&!e.data.compactionId&&Array.isArray(e.data.summary)){
        history.push({role:'user',content:textOf(e.data.summary),timestamp:e.time})
        continue
      }
      const m=e.type==='assistant/message'?e.data.message:e.type==='user/message'?e.data:null
      if(!m)continue
      if(!Array.isArray(m.content))throw Error('history format')
      const text=textOf(m.content)
      if(e.type==='user/message'){
        if(text)history.push({role:'user',content:userContent(s,m.content),timestamp:e.time})
        continue
      }
      const blocks=[],results=[]
      if(text)blocks.push({type:'text',text})
      for(const c of m.content){
        if(c.type!=='tool-call'||!c.id||!s.owner.user.tools.includes(c.name))continue
        const matches=[]
        for(const row of surface.slice(position+1)){
          if(['assistant/message','user/message','turn/end'].includes(row.type))break
          if(row.type==='tool/result'&&row.data.toolCallId===c.id)matches.push(row)
        }
        if(matches.length!==1)continue
        const {data,time}=matches[0]
        if(!Array.isArray(data.content)||data.meta?.tool&&data.meta.tool!==c.name)continue
        let args
        try{args=typeof c.arguments==='string'?JSON.parse(c.arguments):c.arguments}catch{continue}
        if(!args||typeof args!=='object'||Array.isArray(args))continue
        blocks.push({type:'toolCall',id:c.id,name:c.name,arguments:args})
        results.push({seq:matches[0].seq,role:'toolResult',toolCallId:c.id,toolName:c.name,isError:!!data.isError,timestamp:time,content:[{type:'text',text:textOf(data.content)}]})
      }
      if(blocks.length)history.push({role:'assistant',content:blocks,timestamp:e.time,model:model.id,provider:model.provider,api:model.api,stopReason:results.length?'toolUse':'stop',usage:m.usage??emptyUsage()},...results.sort((a,b)=>a.seq-b.seq).map(({seq,...result})=>result))
    }
    const turn=s.events.filter(e=>e.type==='turn/start').length+1
    s.log('turn/start',{turn})
    s.log('user/message',{id:randomUUID(),role:'user',content,source:{kind:'user',rpcId:r.requestId}})
    for(const p of r.content)s.files.delete(p.receiptId)
    const controller=s.controller=new AbortController()
    execute(s,turn,history,content,controller.signal).then(()=>finish('completed'),error=>finish(controller.signal.aborted?'aborted':'error',error))
    function finish(kind,error){
      const category=error?.message==='model'?'model':error instanceof TypeError?'type':'execution'
      s.log('turn/end',{turn,reason:kind==='error'?{kind,category}:{kind}})
      s.controller=null
      while(!s.controller&&s.queue.length){
        const next=s.queue.shift()
        s.emit({type:'queue',size:s.queue.length})
        try{prompt(s,next)}catch{s.emit({type:'queue-error',requestId:next.requestId})}
      }
    }
    return {accepted:true}
  }
  async function execute(s,turn,messages,question,signal){
    const modules=s.events.findLast(e=>e.type==='taolu/modules')?.data.modules??TAOLU_MODULE_IDS
    const planning=s.events.findLast(e=>e.type==='plan/mode')?.data.active===true
    const goal=()=>s.events.findLast(e=>e.type==='goal/updated')?.data
    const grants=s.owner.user.tools.filter(name=>planning?['ask_user_question','exit_plan_mode','get_goal','read','grep','skill'].includes(name):name!=='exit_plan_mode')
    const tools=businessTools(grants,{modules,goal,log:s.log,skills:s.owner.user.skills,gateway:config.gateway,assets:config.assets,signal,
      ask(questions){
        return new Promise((resolve,reject)=>{
          const id=randomUUID()
          const abort=()=>{s.pending=null;reject(Error('cancelled'))}
          signal.addEventListener('abort',abort,{once:true})
          s.pending={id,questions,finish(answers){
            signal.removeEventListener('abort',abort)
            s.pending=null
            s.log('ask/answered',{id,answers})
            resolve({answers})
          }}
          s.log('ask/request',{id,questions})
        })
      },
      files(){
        return s.events.filter(e=>e.type==='user/message').flatMap(e=>e.data.content).filter(p=>p.type==='file').map(p=>p.attachment??p.file)
      },
      read(attachmentId){
        const {bytes}=attachment(s,attachmentId)
        check(bytes.length<=1048576)
        return new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    }})
    let step=0,attemptId,index,stream
    const frame=data=>s.emit({type:'assistant-stream',frame:{attemptId,revision:++s.revision,...data}})
    if(goal()?.status==='active')messages.push({role:'user',content:'Current goal: '+goal().objective,timestamp:Date.now()})
    const input=userContent(s,question)
    const state=await drivePi({streamFn:streamSimple,initialState:{model,messages,tools,systemPrompt:[config.systemPrompt,renderModuleSection(modules),planning?'Plan only. Submit the plan with exit_plan_mode and wait for explicit user approval.':''].filter(Boolean).join('\n')},toolExecution:'sequential',getApiKey:()=>config.apiKey},Array.isArray(input)?{role:'user',content:input,timestamp:Date.now()}:input,signal,e=>{
      if(e.type==='message_start'&&e.message.role==='assistant'){
        check(++step<=12)
        attemptId=randomUUID()
        index=0
        stream=[]
        frame({type:'start',turn,step,startedAfterSeq:s.events.length-1})
      }
      if(e.type==='message_update'){
        const a=e.assistantMessageEvent
        if(a.type==='text_delta'){
          const record={type:'chunk',time:Date.now(),chunk:{type:'text-delta',index:a.contentIndex,text:a.delta}}
          stream.push(record)
          frame({...record,index:index++})
        }
      }
      if(e.type==='message_end'&&e.message.role==='assistant'){
        const m=e.message
        if(m.stopReason==='aborted'||m.stopReason==='error'){
          if(stream?.length){
            const text=stream.map(r=>r.chunk.text).join('')
            const seq=s.log('assistant/message',{turn,step,stream,interrupted:true,message:{id:randomUUID(),role:'assistant',content:[{type:'text',text}],source:{kind:'model',provider:model.provider,model:model.id}}})
            frame({type:'end',index,outcome:{kind:'committed',eventType:'assistant/message',seq}})
          }else frame({type:'end',index,outcome:{kind:'abandoned'}})
          return
        }
        const content=m.content.flatMap(c=>c.type==='text'?[c]:c.type==='toolCall'?[{type:'tool-call',name:c.name,id:c.id,arguments:JSON.stringify(c.arguments)}]:[])
        const seq=s.log('assistant/message',{turn,step,stream,message:{id:randomUUID(),role:'assistant',content,usage:m.usage,source:{kind:'model',provider:model.provider,model:model.id}}})
        frame({type:'end',index,outcome:{kind:'committed',eventType:'assistant/message',seq}})
      }
      if(e.type==='tool_execution_start')s.log('tool/call',{turn,step,callId:e.toolCallId,name:e.toolName,arguments:JSON.stringify(e.args)})
      if(e.type==='tool_execution_end')s.log('tool/result',{turn,step,toolCallId:e.toolCallId,meta:{tool:e.toolName},content:e.result.content,isError:!!(e.isError||e.result.details?.isError)})
    })
    if(state.messages.at(-1)?.stopReason==='error')throw Error('model')
    check(state.messages.at(-1)?.stopReason==='stop')
  }
  function dispatch(owner,method,r){
    if(method==='session/list'){
      const ids=new Set([...Object.keys(owner.user.history||{}),...readdirSync(owner.dir).filter(f=>f.endsWith('.jsonl')).map(f=>f.slice(0,-6))])
      return {items:[...ids].map(sessionId=>{
        let s
        try{s=open(owner,sessionId)}catch{return {sessionId,updatedAt:0,unavailable:true}}
        const title=s.events.findLast(e=>e.type==='session/title')?.data.title
        return {sessionId,title,updatedAt:s.events.at(-1)?.time??s.header.createdAt,running:!!s.controller,blank:!s.events.length}
      }).sort((a,b)=>b.updatedAt-a.updatedAt)}
    }
    if(method==='session/create'){
      check(!r.cwd&&!r.workspaceId&&(!r.agentPreset||r.agentPreset==='shouqian'))
      return {sessionId:open(owner,r.sessionId??'session-'+randomUUID(),true).id}
    }
    const s=open(owner,r.sessionId??r.address?.sessionId)
    if(method==='session/answer'){
      const pending=s.pending
      check(pending&&r.id===pending.id&&Array.isArray(r.answers)&&r.answers.length===pending.questions.length)
      const answers=pending.questions.map(({id},i)=>{
        const answer=r.answers[i]
        check(answer.id===id&&typeof answer.text==='string'&&answer.text.trim()&&answer.text.length<=4096)
        return {id,text:answer.text}
      })
      pending.finish(answers)
      return {accepted:true}
    }
    if(method==='session/attachment'){
      const {ref,bytes}=attachment(s,r.attachmentId)
      return {attachment:ref,data:bytes.toString('base64')}
    }
    if(method==='session/skills'){
      const modules=s.events.findLast(e=>e.type==='taolu/modules')?.data.modules??TAOLU_MODULE_IDS
      return {items:owner.user.tools.includes('skill')?Object.keys(owner.user.skills??{}).filter(name=>!Object.hasOwn(TAOLU_SKILL_MODULES,name)||modules.includes(TAOLU_SKILL_MODULES[name])):[]}
    }
    if(method==='session/prompt')return prompt(s,r)
    if(method==='session/cancel'){s.controller?.abort();return {accepted:true}}
    if(method==='session/page'){
      const through=r.throughSeq??s.events.length-1,before=r.beforeSeq??through+1
      check(Number.isSafeInteger(through)&&through>=-1&&through<s.events.length&&Number.isSafeInteger(before)&&before>=0)
      const rows=s.events.slice(0,Math.min(through+1,before))
      let start=0,remaining=r.maxMessages??50
      check(Number.isSafeInteger(remaining)&&remaining>0)
      for(let i=rows.length-1;i>=0;i--){
        const e=rows[i]
        if(e.surfaceOp!=='append'||!['user/message','assistant/message'].includes(e.type))continue
        if(--remaining===0){
          start=i
          for(const seq of e.sourceEventSeqs??[])if(seq<start)start=seq
          break
        }
      }
      return {records:rows.slice(start).map(entry),hasMore:start>0}
    }
    throw Error('method')
  }
  const failure={code:'gateway/bad-request',message:'Request rejected',details:{}}
  const handle=async(req,res)=>{
    let owner
    try{
      if(!gatewayAuth&&req.method==='POST'&&req.url==='/login'){
        check(req.headers.origin===trusted().origin)
        let body=''
        for await(const chunk of req){body+=chunk;check(body.length<=4096)}
        req.loginToken=new URLSearchParams(body).get('token')??''
      }
      owner=account(req,res)
      if(!owner)return
    }catch{
      if(!gatewayAuth&&home!=='/'&&req.method==='GET'&&req.url===home)return res.writeHead(303,{location:'/login','cache-control':'no-store'}).end()
      return res.writeHead(403).end()
    }
    let rpcId
    res.setHeader('content-type','application/json')
    res.setHeader('cache-control','no-store')
    try{
      if(req.method==='GET'&&[home,'/workbench.mjs'].includes(req.url)){
        const page=req.url===home
        res.setHeader('content-type',page?'text/html; charset=utf-8':'text/javascript; charset=utf-8')
        res.setHeader('content-security-policy',"default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; connect-src 'self' "+trusted().origin.replace(/^http/,"ws"))
        return res.end(readFileSync(new URL(page?'index.html':'workbench.mjs',import.meta.url)))
      }
      check(req.method==='POST')
      const url=new URL(req.url,'http://127.0.0.1')
      const chunks=[]
      let size=0
      for await(const part of req){check((size+=part.length)<=8388608);chunks.push(part)}
      if(owner.ticket)check(tickets.get(owner.ticket.value)===owner.ticket&&owner.ticket.expires>Date.now())
      const bytes=Buffer.concat(chunks)
      if(url.pathname==='/api/session/uploadFileBinary'){
        check(req.headers['content-type']==='application/octet-stream')
        const q=url.searchParams
        return res.end(JSON.stringify({ok:true,value:upload(open(owner,q.get('sessionId')),q.get('name'),bytes)}))
      }
      const msg=JSON.parse(bytes)
      rpcId=msg.rpcId
      check(typeof rpcId==='string'&&msg.type==='client-request'&&url.pathname==='/api/'+msg.method)
      const value=dispatch(owner,msg.method,msg.payload.args.request)
      res.end(JSON.stringify({type:'server-response',rpcId,result:{ok:true,value}}))
    }catch{res.end(JSON.stringify(rpcId?{type:'server-response',rpcId,result:{ok:false,error:failure}}:{ok:false,error:failure}))}
  }
  const ws=new WebSocketServer({noServer:true,maxPayload:65536})
  server.on('upgrade',(req,socket,head)=>{
    try{
      const owner=account(req)
      check(req.url==='/api/remote.mux')
      ws.handleUpgrade(req,socket,head,client=>{
        owner.ticket?.clients.add(client)
        client.on('close',()=>owner.ticket?.clients.delete(client))
        const active=new Map()
        client.on('close',()=>{for(const dispose of active.values())dispose()})
        client.on('message',raw=>{
          try{
            if(owner.ticket)check(tickets.get(owner.ticket.value)===owner.ticket&&owner.ticket.expires>Date.now())
            const {streamId,type,endpoint,payload}=JSON.parse(raw)
            if(type==='cancel'){active.get(streamId)?.();active.delete(streamId);return}
            check(type==='open'&&endpoint==='session/follow'&&!active.has(streamId))
            const r=payload.args.request
            check(r.address.kind==='session')
            const s=open(owner,r.address.sessionId)
            const send=value=>{if(owner.ticket&&(tickets.get(owner.ticket.value)!==owner.ticket||owner.ticket.expires<=Date.now()))return;if(client.readyState===1&&(r.assistantStream||value.type!=='assistant-stream'))client.send(JSON.stringify({type:'item',streamId,value}))}
            const cursor=s.events.length-1
            send({type:'snapshot',header:s.header,cursor,records:s.events.map(entry),hasMore:false,projections:{asOfSeq:cursor,values:{queue:s.queue.length,pending:s.pending?.id}},assistantStream:{revision:s.revision}})
            s.listeners.add(send)
            active.set(streamId,()=>s.listeners.delete(send))
          }catch{client.close(1008)}
        })
      })
    }catch{socket.destroy()}
  })
  server.on('close',()=>{for(const ticket of tickets.values())clearTimeout(ticket.timer)})
  return handle
}

if(import.meta.main){
  const config=JSON.parse(readFileSync(process.argv[2],'utf8'))
  const server=createServer()
  server.on('request',createWorkbench(server,config))
  server.listen(config.port??3180,'127.0.0.1',()=>console.log(JSON.stringify(server.address())))
}
