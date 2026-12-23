import { describe, expect, it } from 'vitest'
import { SessionSeq } from '@deepseek-ai/dsh-session/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import { taoluSchemeTaskProjectionDefinition, validateSchemeDraft, type RunId, type RouteId } from '../src/index.ts'

const catalog = [{ id: '转录组/肿瘤/肿瘤 4+方案', fileName: '肿瘤 4+方案.docx', curlyVars: ['肿瘤', '表型'], userMarkers: ['[1个]'] }]
const draft = { templateId: catalog[0]!.id, values: { 肿瘤: '乳腺癌' }, rationale: '符合转录组需求' }

describe('shared scheme draft', () => {
  it('accepts only manifest template ids and their human slots', () => {
    expect(validateSchemeDraft(catalog, draft, 'ai')).toMatchObject({ source: 'ai', values: { 肿瘤: '乳腺癌' } })
    expect(() => validateSchemeDraft(catalog, { ...draft, templateId: '不存在' }, 'ai')).toThrow('模板不在')
    expect(() => validateSchemeDraft(catalog, { ...draft, values: { 价格: '0' } }, 'ai')).toThrow('不含参数')
  })
  it('restores the latest AI or human draft and never turns released routes into templates', () => {
    let state = taoluSchemeTaskProjectionDefinition.init()
    const event = { type: 'taolu/scheme-task/drafted', time: 1, seq: SessionSeq(1), data: { draft: validateSchemeDraft(catalog, draft, 'ai') } } as const
    state = taoluSchemeTaskProjectionDefinition.apply(state, event)
    state = taoluSchemeTaskProjectionDefinition.apply(state, { ...event, data: { draft: validateSchemeDraft(catalog, { ...draft, rationale: '' }, 'human') } })
    expect(taoluSchemeTaskProjectionDefinition.wire.view(state)).toMatchObject({ revision: 0, requirement: '', draft: { templateId: draft.templateId, source: 'human' } })
    state = taoluSchemeTaskProjectionDefinition.apply(state, { ...event, type: 'taolu/scheme-task/selected', data: { inputRevision: 1, runId: brandString<RunId>('run'), routeId: brandString<RouteId>('old') } })
    expect(state.draft?.source).toBe('human')
  })
})
