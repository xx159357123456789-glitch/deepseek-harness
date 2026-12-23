const get=s=>document.querySelector(s)
const form=get('form'),list=get('select'),out=get('output'),main=get('main'),input=get('textarea'),file=get('input')
let socket,sessionId
async function call(method,request){
  const response=await fetch('/api/session/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:crypto.randomUUID(),method:'session/'+method,payload:{args:{request}}})})
  if(!response.ok)throw Error('无法访问当前账号')
  const {result}=await response.json()
  if(!result.ok)throw Error('请求被拒绝，请检查会话和输入')
  return result.value
}
function action(run){
  return async event=>{
    event?.preventDefault()
    try{await run()}catch(error){out.textContent=error.message}
  }
}
function show({type,data},pending=data?.id){
  if(type==='ask/answered'||type==='turn/end')get('#answer')?.remove()
  if(type==='ask/request'&&data.id===pending){
    const box=document.createElement('section'),id=sessionId
    box.id='answer'
    const fields=data.questions.map(q=>{
      const label=document.createElement('label'),field=document.createElement('textarea')
      label.textContent=[q.question,...(q.options??[]).map(o=>o.label)].join(' · ')
      label.append(field)
      box.append(label)
      return {id:q.id,field}
    })
    const submit=document.createElement('button')
    submit.textContent='提交回答'
    submit.onclick=action(()=>call('answer',{sessionId:id,id:data.id,answers:fields.map(({id,field})=>({id,text:field.value}))}))
    box.append(submit)
    main.append(box)
    return
  }
  if(type==='taolu/modules')out.textContent=data.modules.join(', ')
  if(type==='turn/start')get('[type=submit]').textContent='加入队列'
  if(type==='turn/end'){
    get('[type=submit]').textContent='发送'
    get('[type=submit]').disabled=false
    out.textContent=({aborted:'已停止',error:'执行失败'})[data.reason.kind]||''
  }
  const m=type==='user/message'?data:type==='assistant/message'?data.message:null
  if(!m&&type!=='tool/result'){
    if(type==='compaction/summary'||type.startsWith('taolu/')||/^(plan|goal|todo|ask)\//.test(type)){
      const card=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('pre')
      title.textContent=({'taolu/scheme-task/drafted':'方案草稿','taolu/present':'交付文件','taolu/modules':'业务模块','todo/updated':'待办清单','goal/updated':'会话目标','plan/mode':'计划模式','ask/answered':'用户回答','compaction/summary':'上下文摘要'})[type]??type
      if(type==='todo/updated'&&Array.isArray(data.todos))body.textContent=data.todos.map(t=>({pending:'○',in_progress:'◐',completed:'✓'})[t.status]+' '+t.content).join('\n')
      else if(type==='goal/updated')body.textContent=data.objective+' · '+data.status
      else if(type==='plan/mode')body.textContent=data.plan??(data.active?'已进入计划模式':'已退出计划模式')
      else if(type==='compaction/summary')body.textContent=data.summary.map(p=>p.text).join('\n')
      else if(type==='taolu/scheme-task/drafted'&&data.draft?.values)body.textContent=Object.entries(data.draft.values).map(([key,value])=>key+'　'+value).join('\n')
      else body.textContent=JSON.stringify(data,null,2)
      card.open=['goal/updated','plan/mode','todo/updated','taolu/scheme-task/drafted'].includes(type)
      card.append(title,body)
      main.append(card)
    }
    return
  }
  const row=document.createElement('article')
  row.dataset.user=String(m?.role==='user')
  row.textContent=m?m.content.map(p=>p.text||p.attachment?.name||p.file?.name||p.name||'').join('\n'):(data.meta?.tool||'工具')+' '+(data.isError?'失败':'完成')
  for(const part of m?.content??[]){
    if(!['file','image'].includes(part.type))continue
    const ref=part.attachment??part.file
    const button=document.createElement('button'),id=sessionId
    button.textContent=part.type==='image'?'查看图片':'下载 '+ref.name
    button.onclick=action(async()=>{
      const {data}=await call('attachment',{sessionId:id,attachmentId:ref.attachmentId})
      if(id!==sessionId||!row.isConnected)return
      if(part.type==='image'&&/^image\/(png|jpeg|gif|webp)$/.test(ref.mediaType)){
        const img=document.createElement('img')
        img.alt=ref.name||'会话图片'
        img.src='data:'+ref.mediaType+';base64,'+data
        button.replaceWith(img)
      }else{
        const link=document.createElement('a')
        link.download=ref.name
        link.href='data:application/octet-stream;base64,'+data
        link.click()
      }
    })
    row.append(button)
  }
  if(m?.usage)row.append('\n输入 '+m.usage.input+' · 输出 '+m.usage.output)
  if(type==='tool/result'){
    const detail=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('pre')
    title.textContent=row.textContent
    body.textContent=(data.content??[]).map(p=>p.text).join('\n')
    try{
      const result=JSON.parse(body.textContent)
      if(result&&typeof result==='object')body.textContent=JSON.stringify(result,null,2)
    }catch{}
    detail.append(title,body)
    main.append(detail)
  }else if(row.textContent)main.append(row)
  out.textContent=''
}
function open(id){
  if(id!==sessionId){input.value='';file.value=''}
  socket?.close()
  sessionId=id
  list.value=id
  main.replaceChildren()
  get('#skills').replaceChildren()
  get('#queue').replaceChildren()
  out.textContent='正在读取会话…'
  get('[type=submit]').disabled=true
  const ws=socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/remote.mux')
  ws.onopen=()=>ws.send(JSON.stringify({type:'open',streamId:'1',endpoint:'session/follow',payload:{args:{request:{address:{kind:'session',sessionId:id},assistantStream:true}}}}))
  ws.onclose=e=>{
    if(ws!==socket)return
    main.replaceChildren()
    get('#skills').replaceChildren()
    get('[type=submit]').disabled=true
    if(e.code===1008){location.replace('/login');return}
    out.textContent='会话连接已断开，正在重连'
    setTimeout(()=>{if(ws===socket)open(id)},2000)
  }
  ws.onmessage=e=>{
    if(ws!==socket)return
    const {value:v}=JSON.parse(e.data)
    if(v.type==='queue'||v.type==='snapshot'){
      const n=v.size??v.projections.values.queue
      get('#queue').textContent=n?'排队中 '+n:''
    }
    if(v.type==='queue-error')out.textContent='排队请求失败'
    if(v.type==='snapshot'||v.event?.type==='taolu/modules'){
      call('skills',{sessionId:id}).then(({items})=>{if(ws===socket)get('#skills').textContent=items.join('、')||'暂无技能'}).catch(()=>{})
    }
    if(v.type==='snapshot'){
      get('[type=submit]').disabled=false
      out.textContent=''
      for(const r of v.records)show(r.event,v.projections.values.pending??null)
    }
    if(v.type==='event')show(v.event)
    if(v.frame?.chunk?.type==='text-delta')out.textContent+=v.frame.chunk.text
  }
}
async function create(){
  const {sessionId:id}=await call('create',{agentPreset:'shouqian'})
  list.add(new Option(id,id),0)
  open(id)
}
get('#logout').onclick=action(async()=>{
  const response=await fetch('/logout',{method:'POST'})
  if(response.ok)location.replace('/login')
})
get('#create').onclick=action(create)
list.onchange=()=>open(list.value)
get('#cancel').onclick=action(()=>call('cancel',{sessionId}))
form.onsubmit=action(async()=>{
  const id=sessionId,active=socket,content=[]
  if(input.value.trim())content.push({type:'text',text:input.value})
  const attachment=file.files[0]
  if(attachment){
    const q=new URLSearchParams({sessionId:id,name:attachment.name})
    const response=await fetch('/api/session/uploadFileBinary?'+q,{method:'POST',body:attachment,headers:{'content-type':'application/octet-stream'}})
    const result=await response.json()
    if(!result.ok)throw Error('文件上传失败')
    content.push({type:'file',receiptId:result.value.receiptId})
  }
  if(!content.length||id!==sessionId||active!==socket)return
  await call('prompt',{sessionId:id,mode:'queue',requestId:crypto.randomUUID(),content})
  if(id===sessionId&&active===socket){input.value='';file.value=''}
})
await action(async()=>{
  const {items}=await call('list',{})
  for(const item of items){
    const option=new Option(item.unavailable?item.sessionId+'（无法读取）':item.title||item.sessionId,item.sessionId)
    option.disabled=!!item.unavailable
    list.add(option)
  }
  const first=items.find(item=>!item.unavailable)
  if(first)open(first.sessionId)
  else await create()
})()
