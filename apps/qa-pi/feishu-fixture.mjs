import {createFeishuAuth} from './formal/module/backend/team-feishu/index.mjs'

export async function feishuMessages(page){
  const groupId='oc_4dff92eb16989ecff8771dcd7d17425f'
  const headers={}
  const auth=createFeishuAuth({appSecret:'A'.repeat(32),tenantKey:'fixture',employeeRoles:{user:'employee'},callbackUrl:'https://fixture.invalid/hermes-qa/team/callback',expectedOrigin:'https://fixture.invalid',groupId,fetch:async input=>{
    const url=new URL(input)
    if(url.pathname.endsWith('/token'))return Response.json({access_token:'fixture',expires_in:3600,scope:'im:chat:readonly im:message:readonly im:message.group_msg:get_as_user'})
    if(url.pathname.endsWith('/user_info'))return Response.json({code:0,data:{open_id:'user',tenant_key:'fixture'}})
    const size=Number(url.searchParams.get('page_size'))
    if(size>50)return Response.json({code:40011},{status:400})
    if(size===1)return Response.json({code:0,data:{items:[]}})
    const data=page(url.searchParams)
    return Response.json({code:0,data:{...data,items:data.items.map(item=>({chat_id:groupId,...item}))}})
  }})
  auth.start({headers:{}},{setHeader(k,v){headers[k]=v},end(){}})
  const state=new URL(headers.Location).searchParams.get('state')
  const identity=await auth.callback({url:'/hermes-qa/team/callback?code=x&state='+state,headers:{cookie:headers['Set-Cookie'].split(';')[0]}})
  return (range,options)=>auth.lookupMessages(identity.authId,range,options)
}
