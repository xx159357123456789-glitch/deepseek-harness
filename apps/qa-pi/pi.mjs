import { Agent } from '@earendil-works/pi-agent-core'
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai'

export function emptyUsage(){
  return {input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}
}

function wire(message) {
  const { role, content } = message
  if (typeof content === 'string') return {role, content}
  const text = content.filter(x => x.type === 'text').map(x => x.text).join('')
  if (role === 'toolResult') return {role:'tool',tool_call_id:message.toolCallId,content:text}
  const calls = content.filter(x => x.type === 'toolCall').map(x => ({
    id:x.id,type:'function',function:{name:x.name,arguments:JSON.stringify(x.arguments)}
  }))
  return calls.length ? {role,content:text || null,tool_calls:calls} : {role,content:text}
}

export async function runPi({model,systemPrompt,history,question,tools,complete,signal,onEvent}) {
  signal.throwIfAborted()
  const metadata = {model:model.id,api:model.api,provider:model.provider,timestamp:Date.now()}
  let steps = 0
  const state = await drivePi({
    initialState:{model,systemPrompt,tools,messages:history.map(m => m.role === 'assistant'
      ? {...metadata,role:'assistant',usage:emptyUsage(),stopReason:'stop',content:[{type:'text',text:m.content}]}
      : {role:'user',content:m.content,timestamp:Date.now()})},
    toolExecution:'sequential',
    async streamFn(_,context) {
      signal.throwIfAborted()
      if (++steps > 12) throw Error('step_limit')
      const message = await complete(context.messages.map(wire),tools.map(({name,description,parameters}) =>
        ({type:'function',function:{name,description,parameters}})),signal)
      signal.throwIfAborted()
      const stream = createAssistantMessageEventStream()
      const content = []
      const stopReason = message.tool_calls?.length ? 'toolUse' : 'stop'
      const usage = emptyUsage()
      const reported = message.usage
      if (reported && [reported.prompt_tokens,reported.completion_tokens].every(n=>Number.isSafeInteger(n)&&n>=0)) {
        usage.input = reported.prompt_tokens
        usage.output = reported.completion_tokens
        usage.totalTokens = usage.input + usage.output
      }
      const output = {...metadata,role:'assistant',usage,content,stopReason}
      stream.push({type:'start',partial:output})
      if (message.content) {
        content.push({type:'text',text:message.content})
        stream.push({type:'text_delta',contentIndex:0,delta:message.content,partial:output})
      }
      for (const call of message.tool_calls || []) {
        const toolCall = {type:'toolCall',id:call.id,name:call.function.name,arguments:JSON.parse(call.function.arguments)}
        content.push(toolCall)
        stream.push({type:'toolcall_end',contentIndex:content.length-1,toolCall,partial:output})
      }
      stream.push({type:'done',reason:stopReason,message:output})
      stream.end()
      return stream
    }
  },question,signal,onEvent)
  const last = state.messages.at(-1)
  if (last?.role !== 'assistant' || last.stopReason !== 'stop') throw Error('pi_turn_failed')
  const answer = wire(last).content
  if (!answer.trim()) throw Error('empty_answer')
  return answer
}

export async function drivePi(options,question,signal,onEvent) {
  signal.throwIfAborted()
  const agent = new Agent(options)
  if (onEvent) agent.subscribe(onEvent)
  const abort = () => agent.abort()
  signal.addEventListener('abort',abort,{once:true})
  try {
    await agent.prompt(question)
    signal.throwIfAborted()
    return agent.state
  } finally {
    signal.removeEventListener('abort',abort)
  }
}
