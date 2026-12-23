import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { createFeishuAuth } from '../../../apps/qa-pi/formal/module/backend/team-feishu/index.mjs'
import { createTeamHandler } from '../../../apps/qa-pi/formal/module/backend/team-web/team-handler.mjs'
import { createSkillBridge } from '../../../apps/qa-pi/formal/bridge/index.mjs'
import { createWorkbench } from '../../../apps/qa-pi/taolu/index.mjs'

const groupId = 'oc_4dff92eb16989ecff8771dcd7d17425f'
const tool = 'taolu_literature_decompose_topic'
const toolCall = (name, args) => ({ id: 'lookup', type: 'function', function: { name, arguments: JSON.stringify(args) } })

export function fixtures(root, app, python) {
  const requests = [], searches = []
  let turn = 0
  async function handle(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1')
    const reply = (data, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    if (url.pathname.endsWith('/token')) return reply({ access_token: 'fixture', expires_in: 600, scope: 'im:chat:readonly im:message:readonly im:message.group_msg:get_as_user' })
    if (url.pathname.endsWith('/user_info')) return reply({ code: 0, data: { open_id: 'employee', tenant_key: 'fixture' } })
    if (url.pathname.endsWith('/messages')) {
      if (Number(url.searchParams.get('page_size')) > 50) return reply({ code: 40011 }, 400)
      if (url.searchParams.get('page_size') === '1') return reply({ code: 0, data: { items: [] } })
      searches.push(url.searchParams.get('sort_type'))
      const items = [2, 4, 3, 1].map(n => ({ chat_id: groupId, msg_type: 'text', create_time: String(n), body: { content: JSON.stringify({ text: 'PRIVATE_' + n }) } }))
      return reply({ code: 0, data: { items } })
    }
    if (url.pathname !== '/v1/chat/completions') return res.writeHead(404).end()
    const bytes = []
    for await (const part of req) bytes.push(part)
    requests.push(JSON.parse(Buffer.concat(bytes)))
    turn++
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (delta, finish_reason = null) => res.write('data: ' + JSON.stringify({ id: 'msg' + turn, object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n')
    send({ role: 'assistant' })
    if (turn === 1) {
      send({ content: 'partial' })
      return
    }
    if (turn === 2) {
      send({ tool_calls: [{ index: 0, ...toolCall(tool, { topic: 'climate and heat', terms: ['climate', 'heat'], relations: ['AND'] }) }] })
      send({}, 'tool_calls')
    } else {
      send({ content: 'finished-' + turn })
      send({}, 'stop')
    }
    res.end('data: [DONE]\n\n')
  }

  function pi(base) {
    const auth = createFeishuAuth({
      appSecret: 'A'.repeat(32), tenantKey: 'fixture', employeeRoles: { employee: 'employee' }, groupId,
      callbackUrl: 'https://fixture.invalid/hermes-qa/team/callback', expectedOrigin: 'https://fixture.invalid',
      fetch(input, options) {
        const url = new URL(input)
        return fetch(base + url.pathname + url.search, { ...options, redirect: 'error' })
      },
    })
    const relay = {
      status: async () => ({ paired: true }),
      async complete({ body }) {
        requests.push(body)
        const done = content => Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
        if (body.response_format) return done(JSON.stringify({ blocked_role_change: false, needs_recall: false, changes: [], support_skills: ['intent-triage'] }))
        if (body.messages.at(-1).role === 'tool') return done('ok')
        return Response.json({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [toolCall('feishu_search', { query: 'latest:3' })] } }] })
      },
    }
    const allowedToolNames = ['feishu_search']
    const bridge = createSkillBridge({
      relay, python, allowedToolNames, engineDir: join(app, 'formal/engine'), dataRoot: join(root, 'data'),
      roleAssetsDir: join(app, 'assets/qa-role'), supportSkillsDir: join(app, 'assets/support-skills'),
      memoryReaderDir: join(app, 'assets/memory-reader'), hindsightBase: 'http://127.0.0.1:18889',
    })
    const handler = createTeamHandler({ auth, relay, cleanEngineChat: bridge.chat, cleanEngineToolAllowlist: allowedToolNames, storePath: join(root, 'store.json') })
    return {
      team: { handler }, createWorkbench,
      config: {
        root: join(root, 'accounts'), apiKey: 'fixture', systemPrompt: 'Use assigned tools',
        accounts: [{ id: 'alice', digest: createHash('sha256').update('fixture').digest('hex'), tools: [tool] }],
        model: { id: 'fixture', name: 'Fixture', provider: 'fixture', api: 'openai-completions', baseUrl: base + '/v1', reasoning: false, input: ['text'], contextWindow: 32000, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
      },
    }
  }
  return { handle, pi, requests, searches }
}
