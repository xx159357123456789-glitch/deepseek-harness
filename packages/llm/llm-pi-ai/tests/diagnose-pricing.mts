/**
 * DIAG-MODEL-001 temporary reproduction probe (not a spec; safe to delete).
 *
 * Mounts the production `llm` service plus the production `llm-pi-ai` plugin with
 * the exact `zai-coding-cn` route the taolu-web bundle patch declares, then
 *   1. inspects the registered adapter and calls `imageRequestPricing()` the way
 *      the token meter does,
 *   2. resolves the route/model the way `prepareCall()` does,
 *   3. optionally performs one real streamed request when `ZHIPU_API_KEY` is set.
 *
 * Run from the repository root:
 *   node --import tsx/esm packages/llm/llm-pi-ai/tests/diagnose-pricing.mts
 */

import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { BlockAssembler, LlmAdapter } from '@deepseek-ai/dsh-llm'
import * as LlmPiAi from '@deepseek-ai/dsh-llm-pi-ai'

const ctx = new Context()

await ctx.plugin(LlmRuntime)
await ctx.plugin(LlmPiAi, {
  providers: {
    'zai-coding-cn': {
      displayName: 'Zhipu GLM',
      apiKeyEnv: 'ZHIPU_API_KEY',
      baseURL: 'https://open.bigmodel.cn/api/paas/v4',
      models: [{ id: 'glm-5.3-flash' }],
    },
  },
})

const internal = ctx.llm as unknown as { adapters: Map<string, { adapter: LlmAdapter }> }
console.log('[1] registered routes:', [...internal.adapters.keys()])
for (const provider of [...internal.adapters.keys()]) {
  const adapter = internal.adapters.get(provider)?.adapter
  console.log(`[1] [${provider}] ctor=${adapter?.constructor?.name}`
    + ` instanceofLlmAdapter=${adapter instanceof LlmAdapter}`
    + ` typeofImageRequestPricing=${typeof (adapter as unknown as Record<string, unknown>)?.imageRequestPricing}`)
}
console.log('[1] LlmAdapter.prototype.imageRequestPricing:', typeof (LlmAdapter.prototype as unknown as Record<string, unknown>).imageRequestPricing)
console.log('[1] PiAiAdapter base is THIS LlmAdapter:',
  Object.getPrototypeOf((LlmPiAi as unknown as { PiAiAdapter: { prototype: object } }).PiAiAdapter.prototype) === LlmAdapter.prototype)

for (const [provider, model] of [['zai-coding-cn', 'glm-5.3-flash'], ['deepseek-official', 'deepseek-chat']] as const) {
  try {
    const pricing = ctx.llm.imageRequestPricing(provider, model)
    console.log(`[1] [${provider}/${model}] => ${pricing === undefined ? 'undefined, no throw' : 'pricing object'}`)
  } catch (error) {
    console.log(`[1] [${provider}/${model}] THREW ${(error as Error).constructor.name}: ${(error as Error).message}`)
  }
}

try {
  const info = await ctx.llm.resolveModelInfo('zai-coding-cn', 'glm-5.3-flash')
  console.log(`[2] resolveModelInfo => id=${info.id} contextWindow=${info.contextWindow} inputModalities=${JSON.stringify(info.inputModalities)}`)
} catch (error) {
  console.log(`[2] resolveModelInfo THREW: ${(error as Error).message}`)
}

if (process.env.ZHIPU_API_KEY === undefined || process.env.ZHIPU_API_KEY === '') {
  console.log('[3] skipped: ZHIPU_API_KEY is unset in this process')
} else {
  try {
    const assembler = new BlockAssembler()
    for await (const chunk of ctx.llm.stream({
      provider: 'zai-coding-cn',
      model: 'glm-5.3-flash',
      messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Reply with exactly: ok' }] }],
    })) assembler.push(chunk)
    console.log(`[3] live stream finished: finish=${assembler.finish} text=${JSON.stringify(assembler.message().content.filter(block => block.type === 'text').map(block => block.text).join(''))}`)
  } catch (error) {
    console.log(`[3] live stream THREW ${(error as Error).constructor.name}: ${(error as Error).message}`)
  }
}

await ctx.fiber.dispose()
