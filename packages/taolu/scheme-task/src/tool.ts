import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { TAOLU_SCHEME_DRAFT_TOOL_NAME } from './constants.ts'
import { draftInputSchema } from './wire.ts'

/** Submit a manifest-backed template and confirmed values to the Session draft.
 * @param ctx - Agent context with the tool registry and Host draft service.
 * @returns The registration disposer.
 */
export function applyTaoluSchemeDraftTool(ctx: Context): () => void {
  return ctx.tools.register(defineTool({
    name: TAOLU_SCHEME_DRAFT_TOOL_NAME,
    description: '把方案模板和已确认的参数同步到当前会话的方案设计页面。先从实际模板清单选择 templateId，只填写当前需求或对话已经明确的 values；缺信息先询问，不编造。此工具不生成 docx，人工确认生成时才调用 taolu_scheme_generate。',
    parameters: {
      templateId: { type: 'string', required: true, description: '模板清单中实际存在的完整 templateId。' },
      values: { type: 'object', additionalProperties: true, required: true, description: '该模板的人填槽位：键为清单变量名或方括号标记，值为已确认文本；未知内容留空。' },
      rationale: { type: 'string', description: '一句话说明模板为何符合当前需求。' },
    },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { templateId: { type: 'string', required: true }, source: { type: 'string', required: true }, rationale: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: `已把模板 ${value.templateId} 和已确认参数同步到方案设计页面。请告知用户可修改模板或补充参数；不要自行生成 docx，等待用户确认。` }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => {
      if (exec.agent === undefined) throw new Error('方案草稿必须在会话内提交')
      const parsed = draftInputSchema.safeParse(args)
      if (!parsed.success) throw new Error('方案草稿参数不符合约束')
      return (await ctx.taoluSchemeTask.proposeDraft({ ...parsed.data, sessionId: exec.agent.session.id })).draft
    },
  }))
}
