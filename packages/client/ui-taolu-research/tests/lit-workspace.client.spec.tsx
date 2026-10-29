// @vitest-environment jsdom
/**
 * The bibliometrics workspace as a user sees it: the four steps — decompose,
 * build, expand, confirm — over each projected segment, and the reading of the
 * run the Host folded.
 *
 * Props are fed directly, so each case is one piece of real behavior. Copy is
 * asserted through the shipped dictionary, bound through the real locale runtime,
 * and every submitted message is compared with the composer function that
 * produced it.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TAOLU_LIT_STRUCTURE_REFUSALS } from '@deepseek-ai/dsh-tool-literature/src/constants.ts'
import { relationSchema } from '@deepseek-ai/dsh-tool-literature/src/wire.ts'
import type { TaoluLitEvidenceLevel, TaoluLitPlanRecord } from '@deepseek-ai/dsh-tool-literature/types'
import {
  LitWorkspace, LitResearchPanel, composeDecomposeRequest, composeExecuteRequest, composeExpandRequest,
  omittedTerms, type LitWorkspaceProps, type LitResearchPanelProps,
} from '../src/client/LitWorkspace.tsx'
import { LIT_RELATIONS, EMPTY_BUILDER, addSlot, builderDraftOf, removeSlot, setRelation, setSlotText } from '../src/client/LitBuilder.tsx'
import { LIT_MAX_TERMS, LIT_QUERY_LIMIT, litViewOf } from '../src/client/lit-view.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'
import { LIT_TOPIC, litArticle, litDraft, litPlan, litPlanSlot, litPlanValue, litProjection, litRun } from './lit-fixtures.client.ts'

afterEach(cleanup)

const TOPIC_FIELD = 'Research topic for the next literature check'
const QUERY_BOX = 'Query box: the editable PubMed expression'
const DECOMPOSE = 'Decompose the topic'
const EXPAND = 'Expand the topic'
const CONFIRM = 'Confirm and search'
const ADD_SLOT = 'Add slot'
const RESET_QUERY = 'Restore the assembled expression'
const BUSY = 'The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.'

/** A three-slot plan that exactly matches the draft fixture rather than its two-slot plan default. */
function matchingPlan(): TaoluLitPlanRecord {
  const base = litPlan()
  const relations: ('OR' | 'AND')[] = ['OR', 'AND']
  return {
    ...base,
    input: {
      ...base.input,
      terms: [base.input.terms[0]!, { text: '肝癌', translated: 'Liver cancer' }, base.input.terms[1]!],
      relations,
    },
    plan: litPlanValue({
      relations,
      slots: [litPlanSlot(), litPlanSlot({ term: '肝癌', translated: 'Liver cancer', expansions: ['Liver cancer'] }), litPlanSlot({
        term: '中医', translated: 'Traditional Chinese Medicine', expansions: ['Traditional Chinese Medicine', 'TCM'],
      })],
      query: '(("Breast cancer"[Title/Abstract] OR "Liver cancer"[Title/Abstract]) AND ("Traditional Chinese Medicine"[Title/Abstract] OR "TCM"[Title/Abstract]))',
    }),
  }
}

const ASSEMBLED = matchingPlan().plan!.query as string

/**
 * Render the workspace over one projection.
 * @param props - the workspace props to override.
 * @returns the submit spy the case may assert on.
 */
function mount(props: Partial<LitWorkspaceProps> = {}): Mock<(request: string) => void> {
  const onSubmitRequest = vi.fn()
  render(
    <LitWorkspace
      running
      projection={undefined}
      composerFree
      onSubmitRequest={onSubmitRequest}
      t={enSeat}
      {...props}
    />,
  )
  return onSubmitRequest
}

/** Type into a named text field. */
function type(name: string, value: string): void {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
}

/** Pick an operator in a named relation select. */
function pick(name: string, value: string): void {
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } })
}

/** Press a named button. */
function press(name: string): void {
  fireEvent.click(screen.getByRole('button', { name }))
}

/** The value of a named text field. */
function valueOf(name: string): string {
  return (screen.getByRole('textbox', { name }) as HTMLInputElement | HTMLTextAreaElement).value
}

/** The operator a named relation select holds. */
function relationOf(name: string): string {
  return (screen.getByRole('combobox', { name }) as HTMLSelectElement).value
}

/** The count the panel reports, read off its live counter. */
function counter(): string {
  return screen.getAllByRole('status')[0]!.textContent ?? ''
}

describe('the builder structure rules', () => {
  it('offers exactly the operators the Host vocabulary states', () => {
    // The select's options are the wire vocabulary: a rename there must fail here.
    expect(LIT_RELATIONS).toEqual([...relationSchema.options])
  })

  it('joins a new slot with AND, and drops one adjacent operator with a removed slot', () => {
    const three = { callId: null, slots: ['a', 'b', 'c'], relations: ['OR', 'AND'] as const }

    expect(addSlot(three)).toEqual({ callId: null, slots: ['a', 'b', 'c', ''], relations: ['OR', 'AND', 'AND'] })
    // Removing a middle slot takes the operator that joined it to its right
    // neighbour, so the pair count still follows the slot count.
    expect(removeSlot(three, 1)).toEqual({ callId: null, slots: ['a', 'c'], relations: ['OR'] })
    // The last slot has no right neighbour, so its left neighbour's operator goes.
    expect(removeSlot(three, 2)).toEqual({ callId: null, slots: ['a', 'b'], relations: ['OR'] })
    expect(removeSlot(three, 0)).toEqual({ callId: null, slots: ['b', 'c'], relations: ['AND'] })
  })

  it('never removes the only slot, because the Host requires one', () => {
    const one = { callId: null, slots: ['a'], relations: [] as const }

    expect(removeSlot(one, 0)).toBe(one)
  })

  it('replaces one slot text and one operator without touching the rest', () => {
    const structure = { callId: null, slots: ['a', 'b'], relations: ['AND'] as const }

    expect(setSlotText(structure, 1, 'c')).toEqual({ callId: null, slots: ['a', 'c'], relations: ['AND'] })
    expect(setRelation(structure, 0, 'NOT')).toEqual({ callId: null, slots: ['a', 'b'], relations: ['NOT'] })
  })

  it('fills from a drafted structure and from nothing else', () => {
    expect(builderDraftOf(null)).toBeNull()
    // A segment that carries no slot contributes nothing, so the builder keeps
    // whatever the user has already entered.
    expect(builderDraftOf({
      status: 'completed',
      record: litDraft(),
      topic: LIT_TOPIC,
      terms: [],
      relations: [],
    })).toBeNull()
    const view = litViewOf(litProjection({ draft: litDraft() }), true)
    expect(builderDraftOf(view.draft)).toEqual({
      callId: 'call-draft-1',
      slots: ['乳腺癌', '肝癌', '中医'],
      relations: ['OR', 'AND'],
    })
  })

  it('keeps only the disabled terms of slots the structure still carries', () => {
    const disabled = [{ slot: 'a', term: 'A1' }, { slot: 'b', term: 'B1' }, { slot: 'a', term: 'A2' }]

    expect(omittedTerms(['a', 'b'], disabled)).toEqual(['A1', 'A2', 'B1'])
    expect(omittedTerms(['b'], disabled)).toEqual(['B1'])
    expect(omittedTerms(['a', 'b'], [])).toEqual([])
  })
})

describe('step 1: decomposing the topic', () => {
  it('counts the topic and submits a message naming the drafting tool', () => {
    const onSubmitRequest = mount()

    type(TOPIC_FIELD, `  ${LIT_TOPIC}  `)
    expect(counter()).toBe(`${String(LIT_TOPIC.length)} / ${String(LIT_QUERY_LIMIT)} characters`)
    press(DECOMPOSE)

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeDecomposeRequest(LIT_TOPIC, enSeat))
    expect(submitted).toContain('taolu_literature_decompose_topic')
    expect(submitted).toContain(LIT_TOPIC)
    expect(submitted).not.toContain(`  ${LIT_TOPIC}  `)
  })

  it('submits the same request from the field itself, on Enter', () => {
    const onSubmitRequest = mount()

    type(TOPIC_FIELD, LIT_TOPIC)
    fireEvent.keyDown(screen.getByRole('textbox', { name: TOPIC_FIELD }), { key: 'Enter' })

    expect(onSubmitRequest).toHaveBeenCalledExactlyOnceWith(composeDecomposeRequest(LIT_TOPIC, enSeat))
  })

  it('submits nothing on another key, and nothing at all for a blank topic', () => {
    const onSubmitRequest = mount()

    type(TOPIC_FIELD, LIT_TOPIC)
    fireEvent.keyDown(screen.getByRole('textbox', { name: TOPIC_FIELD }), { key: 'a' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    // The composed message is empty for a blank topic, so no caller can submit one.
    expect(composeDecomposeRequest('   ', enSeat)).toBe('')
  })

  it('refuses the field keyboard path while the composer holds something', () => {
    const onSubmitRequest = mount({ composerFree: false })

    type(TOPIC_FIELD, LIT_TOPIC)
    fireEvent.keyDown(screen.getByRole('textbox', { name: TOPIC_FIELD }), { key: 'Enter' })

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent)).toContain(BUSY)
  })

  it('refuses a blank topic without touching the composer', () => {
    const onSubmitRequest = mount()

    type(TOPIC_FIELD, '   ')
    press(DECOMPOSE)

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a research topic first, or fill the term slots in the builder (they stand in for the topic).',
    )
  })

  it('accepts a topic of exactly the bound and refuses one character more', () => {
    const onSubmitRequest = mount()

    type(TOPIC_FIELD, '中'.repeat(LIT_QUERY_LIMIT))
    expect(counter()).toBe(`${String(LIT_QUERY_LIMIT)} / ${String(LIT_QUERY_LIMIT)} characters`)
    press(DECOMPOSE)
    expect(onSubmitRequest).toHaveBeenCalledOnce()

    cleanup()
    const refused = mount()
    type(TOPIC_FIELD, '中'.repeat(LIT_QUERY_LIMIT + 1))
    expect(counter()).toBe(`${String(LIT_QUERY_LIMIT + 1)} / ${String(LIT_QUERY_LIMIT)} characters`)
    press(DECOMPOSE)
    expect(refused).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)
  })

  it('states how the drafting call settled, and names the rule it broke', () => {
    mount({ projection: litProjection({ draft: litDraft({ status: 'running', draft: undefined }) }) })
    expect(screen.getByText('Decomposing the topic; the builder loads the draft as soon as it lands.')).toBeTruthy()

    cleanup()
    mount({
      projection: litProjection({
        draft: litDraft({
          status: 'failed',
          draft: undefined,
          error: { code: 'RELATIONS_LENGTH_MISMATCH', message: 'relations must carry 2 operators for 3 term slots, got 0' },
        }),
      }),
    })
    expect(screen.getByText('Error code: RELATIONS_LENGTH_MISMATCH')).toBeTruthy()
    expect(screen.getByText(/relations must carry 2 operators/)).toBeTruthy()

    cleanup()
    mount({ projection: litProjection({ draft: litDraft({ status: 'running' }) }), running: false })
    expect(screen.getByText('This drafting call returned no result and its session is no longer running.')).toBeTruthy()

    cleanup()
    mount({ projection: litProjection({ draft: litDraft({ status: 'completed' }) }) })
    expect(screen.getByText('The draft is in the builder: confirm the slots and operators, then expand the topic.')).toBeTruthy()
  })
})

describe('step 2: the builder', () => {
  it('fills the slots and the operators from the settled draft', () => {
    mount({ projection: litProjection({ draft: litDraft() }) })

    expect(valueOf('Term slot 1')).toBe('乳腺癌')
    expect(valueOf('Term slot 3')).toBe('中医')
    expect(relationOf('Relation 1')).toBe('OR')
    expect(relationOf('Relation 2')).toBe('AND')
    expect(screen.queryByRole('combobox', { name: 'Relation 3' })).toBeNull()
    expect(screen.getByText('Slots 3 / 8')).toBeTruthy()
    expect(screen.getByText('No assembled expression yet: expand the topic, or write one by hand.')).toBeTruthy()
  })

  it('adds a slot joined by AND, and edits a slot and an operator', () => {
    mount({ projection: litProjection({ draft: litDraft() }) })

    press(ADD_SLOT)
    expect(screen.getByText('Slots 4 / 8')).toBeTruthy()
    expect(valueOf('Term slot 4')).toBe('')
    expect(relationOf('Relation 3')).toBe('AND')

    type('Term slot 4', '针灸')
    pick('Relation 2', 'NOT')
    expect(valueOf('Term slot 4')).toBe('针灸')
    expect(relationOf('Relation 2')).toBe('NOT')
  })

  it('removes a slot together with its adjacent operator', () => {
    mount({ projection: litProjection({ draft: litDraft() }) })

    press('Delete term slot 2')
    expect(screen.getByText('Slots 2 / 8')).toBeTruthy()
    expect(valueOf('Term slot 2')).toBe('中医')
    expect(relationOf('Relation 1')).toBe('OR')
    expect(screen.queryByRole('combobox', { name: 'Relation 2' })).toBeNull()

    press('Delete term slot 2')
    expect(screen.queryByRole('button', { name: 'Delete term slot 1' })).not.toBeNull()
    const only = screen.getByRole('button', { name: 'Delete term slot 1' }) as HTMLButtonElement
    expect(only.disabled).toBe(true)
  })

  it('refuses a slot past the protocol bound', () => {
    const terms = Array.from({ length: LIT_MAX_TERMS }, (_value, index) => `t${String(index + 1)}`)
    mount({
      projection: litProjection({
        draft: litDraft({
          input: { topic: LIT_TOPIC, terms, relations: [] },
          draft: { topic: LIT_TOPIC, terms, relations: terms.slice(0, -1).map(() => 'AND' as const) },
        }),
      }),
    })

    expect(screen.getByText(`Slots ${String(LIT_MAX_TERMS)} / ${String(LIT_MAX_TERMS)}`)).toBeTruthy()
    expect((screen.getByRole('button', { name: ADD_SLOT }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows the assembled expression and takes a hand edit as the authoritative text', () => {
    const onSubmitRequest = mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan() }) })

    expect(valueOf(QUERY_BOX)).toBe(ASSEMBLED)

    type(QUERY_BOX, 'A OR (B AND C)')
    expect(screen.getByText(/Hand-edited: the confirm step submits exactly this text/)).toBeTruthy()
    press(CONFIRM)

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeExecuteRequest({ topic: LIT_TOPIC, query: 'A OR (B AND C)' }, enSeat))
    expect(submitted).toContain('taolu_literature_execute_query')
    expect(submitted).not.toContain(ASSEMBLED)
  })

  it('restores the assembled expression when the hand edit is dropped', () => {
    mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan() }) })

    type(QUERY_BOX, 'hand written')
    press(RESET_QUERY)

    expect(valueOf(QUERY_BOX)).toBe(ASSEMBLED)
    expect(screen.queryByText(/Hand-edited/)).toBeNull()
  })

  it('states the left-associative limit and the hand-edit escape', () => {
    mount({ projection: litProjection({ draft: litDraft() }) })

    expect(screen.getByText(/assemble left-associatively/)).toBeTruthy()
    expect(screen.getByText(/write that expression directly in the Query box/)).toBeTruthy()
    expect(screen.getByText(/the panel offers no field selector/)).toBeTruthy()
  })

  it('keeps the user structure when a newer draft never arrives, and adopts one that does', () => {
    const onSubmitRequest = mount()
    // A structure the user started by hand survives with no draft to replace it.
    press(ADD_SLOT)
    type('Term slot 1', '乳腺癌')
    expect(valueOf('Term slot 1')).toBe('乳腺癌')

    cleanup()
    const adopted = mount({ projection: litProjection({ draft: litDraft() }) })
    press(ADD_SLOT)
    type('Term slot 4', '针灸')
    // The draft has not changed, so the user's own structure is the one shown.
    expect(valueOf('Term slot 4')).toBe('针灸')
    press(EXPAND)

    const submitted = adopted.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeExpandRequest({
      topic: LIT_TOPIC,
      slots: ['乳腺癌', '肝癌', '中医', '针灸'],
      relations: ['OR', 'AND', 'AND'],
      omit: [],
    }, enSeat))
    expect(onSubmitRequest).not.toHaveBeenCalled()
  })
})

describe('step 3: expanding the term slots', () => {
  it('refuses to relay an incomplete structure', () => {
    const onSubmitRequest = mount({ projection: litProjection({ draft: litDraft() }) })

    type('Term slot 2', '   ')
    press(EXPAND)

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Give every term slot a text before expanding the topic.')
  })

  it('submits with the slot texts as the topic when the drafting step was skipped', () => {
    const onSubmitRequest = mount()

    press(ADD_SLOT)
    type('Term slot 1', '乳腺癌')
    press(ADD_SLOT)
    type('Term slot 2', '中医')
    press(EXPAND)

    expect(onSubmitRequest).toHaveBeenCalledExactlyOnceWith(composeExpandRequest({
      topic: '乳腺癌、中医',
      slots: ['乳腺癌', '中医'],
      relations: ['AND'],
      omit: [],
    }, enSeat))
  })

  it('refuses to expand with neither a topic nor a filled slot', () => {
    const onSubmitRequest = mount()

    press(ADD_SLOT)
    type('Term slot 1', '   ')
    press(EXPAND)

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a research topic first, or fill the term slots in the builder (they stand in for the topic).',
    )
  })

  it('states that a single slot carries no operator at all', () => {
    const onSubmitRequest = mount({
      projection: litProjection({
        draft: litDraft({
          input: { topic: LIT_TOPIC, terms: ['乳腺癌'], relations: [] },
          draft: { topic: LIT_TOPIC, terms: ['乳腺癌'], relations: [] },
        }),
      }),
    })

    press(EXPAND)

    expect(onSubmitRequest).toHaveBeenCalledExactlyOnceWith(composeExpandRequest({
      topic: LIT_TOPIC,
      slots: ['乳腺癌'],
      relations: [],
      omit: [],
    }, enSeat))
    expect(onSubmitRequest.mock.calls[0]?.[0] as string).toContain('关系：（无）')
  })

  it('expands three hand-filled slots without submitting an execution', () => {
    const submit = mount()
    for (const [index, slot] of ['中医', '乳腺癌', '临床'].entries()) {
      press(ADD_SLOT)
      type(`Term slot ${String(index + 1)}`, slot)
    }
    press(EXPAND)

    expect(submit).toHaveBeenCalledExactlyOnceWith(composeExpandRequest({
      topic: '中医、乳腺癌、临床', slots: ['中医', '乳腺癌', '临床'], relations: ['AND', 'AND'], omit: [],
    }, enSeat))
    expect(submit.mock.calls[0]?.[0] as string).not.toContain('taolu_literature_execute_query')
  })

  it('states an interrupted expansion segment as unreported work', () => {
    mount({
      projection: litProjection({ draft: litDraft(), plan: litPlan({ status: 'running', plan: undefined }) }),
      running: false,
    })

    expect(screen.getByText('This expansion returned no result and its session is no longer running.')).toBeTruthy()
  })

  it('relays the confirmed structure and its disabled terms verbatim', () => {
    const onSubmitRequest = mount({
      projection: litProjection({ draft: litDraft(), plan: matchingPlan() }),
    })

    press('Disable TCM')
    expect(screen.getByRole('button', { name: 'Restore TCM' }).getAttribute('aria-pressed')).toBe('true')

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeExpandRequest({
      topic: LIT_TOPIC,
      slots: ['乳腺癌', '肝癌', '中医'],
      relations: ['OR', 'AND'],
      omit: ['TCM'],
    }, enSeat))
    expect(submitted).toContain('taolu_literature_expand_plan')
    expect(submitted).toContain('禁用词：TCM')
  })

  it('puts a disabled term back by relaying the remaining disabled list', () => {
    const onSubmitRequest = mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan() }) })

    press('Disable TCM')
    press('Restore TCM')

    const submitted = onSubmitRequest.mock.calls[1]?.[0] as string
    expect(submitted).toBe(composeExpandRequest({
      topic: LIT_TOPIC,
      slots: ['乳腺癌', '肝癌', '中医'],
      relations: ['OR', 'AND'],
      omit: [],
    }, enSeat))
    expect(submitted).toContain('禁用词：（无）')
    expect(screen.getByRole('button', { name: 'Disable TCM' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('presents every slot of the settled plan with its concept, proposal, and terms', () => {
    mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan() }) })

    expect(screen.getByText('Slot 1: 乳腺癌')).toBeTruthy()
    expect(screen.getByText('Slot 3: 中医')).toBeTruthy()
    expect(screen.getAllByText('Resolved')).toHaveLength(3)
    expect(screen.getByText('English concept: Breast cancer')).toBeTruthy()
    expect(screen.getByText('Proposed synonyms: breast carcinoma')).toBeTruthy()
    expect(screen.getByText('Proposed MeSH terms: Breast Neoplasms')).toBeTruthy()
    expect(screen.getAllByText('Expansion terms in the expression (each can be disabled):')).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Disable Breast cancer' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Disable TCM' })).toBeTruthy()
    // A slot that proposed no MeSH term states none rather than an empty list.
    expect(screen.getAllByText(/^Proposed MeSH terms:/)).toHaveLength(1)
    expect(screen.getByText('This expansion settled and wrote the assembled expression into the Query box.')).toBeTruthy()
  })

  it('states a segment with no plan yet, and one whose expansion is still running', () => {
    mount({ projection: litProjection({ draft: litDraft() }) })
    expect(screen.getByText('No expansion yet: confirm the slots and operators in the builder, then expand.')).toBeTruthy()

    cleanup()
    mount({ projection: litProjection({ draft: litDraft(), plan: litPlan({ status: 'running', plan: undefined }) }) })
    expect(screen.getByText('Expanding the term slots…')).toBeTruthy()
    expect(screen.getAllByText('No resolution in this segment yet')).toHaveLength(2)
  })

  it('reports the disabled terms the Host could not match', () => {
    mount({
      projection: litProjection({
        draft: litDraft(),
        plan: litPlan({ plan: litPlanValue({ unmatchedOmit: ['tcm'] }) }),
      }),
    })

    expect(screen.getByText(/These disabled terms matched no expansion term \(they are not silently ignored\): tcm/)).toBeTruthy()
  })

  it('states an EMPTY_TERM_GROUP refusal in the user\'s own words', () => {
    // The code is the Host's own refusal identity; a rename there must fail here.
    expect(TAOLU_LIT_STRUCTURE_REFUSALS.EMPTY_TERM_GROUP).toBe('EMPTY_TERM_GROUP')
    mount({
      projection: litProjection({
        draft: litDraft(),
        plan: litPlan({
          status: 'failed',
          plan: undefined,
          error: { code: 'EMPTY_TERM_GROUP', message: 'term slot 2「中医」lost every expansion term to omit' },
        }),
      }),
    })

    expect(screen.getByText('Error code: EMPTY_TERM_GROUP')).toBeTruthy()
    expect(screen.getByText(/the Host refused the expansion with EMPTY_TERM_GROUP/)).toBeTruthy()
    expect(screen.getByText(/lost every expansion term to omit/)).toBeTruthy()
    expect(screen.getByText('This expansion was refused and resolved no term slot.')).toBeTruthy()
  })

  it('keeps the disabled term togglable after a refusal replaced the plan', () => {
    // Disabling every term of a slot is what the Host refuses with
    // EMPTY_TERM_GROUP; the user must still be able to put one back, so the
    // disabled terms are drawn beside a segment that resolved nothing.
    const refusal = litPlan({
      status: 'failed',
      plan: undefined,
      error: { code: 'EMPTY_TERM_GROUP', message: 'term slot 1「乳腺癌」lost every expansion term to omit' },
    })
    const { rerender } = render(
      <LitWorkspace
        running
        projection={litProjection({ draft: litDraft(), plan: matchingPlan() })}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )

    press('Disable Breast cancer')
    press('Disable breast carcinoma')
    rerender(
      <LitWorkspace
        running
        projection={litProjection({ draft: litDraft(), plan: refusal })}
        composerFree
        onSubmitRequest={vi.fn()}
        t={enSeat}
      />,
    )

    expect(screen.getByText('Error code: EMPTY_TERM_GROUP')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Restore Breast cancer' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Restore breast carcinoma' })).toBeTruthy()
  })

  it('names the unresolved slots and states that no expression was generated', () => {
    mount({
      projection: litProjection({
        draft: litDraft(),
        plan: litPlan({
          plan: litPlanValue({
            slots: [litPlanSlot(), litPlanSlot({ term: '中医', translated: null, expansions: [], resolution: 'unresolved' })],
            query: null,
          }),
        }),
      }),
    })

    expect(valueOf(QUERY_BOX)).toBe('')
    expect(screen.queryByText(/Hand-edited/)).toBeNull()
    expect(screen.getByText(/Unresolved slots: 中医/)).toBeTruthy()
    expect(screen.getByText(/English concept: \(none resolved\)/)).toBeTruthy()
    expect(screen.getByText('This slot contributes no expansion term.')).toBeTruthy()
  })
})

describe('step 4: confirming the expression', () => {
  it('submits the assembled expression verbatim when it is untouched', () => {
    const onSubmitRequest = mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan() }) })

    press(CONFIRM)

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeExecuteRequest({ topic: LIT_TOPIC, query: ASSEMBLED }, enSeat))
    expect(submitted).toContain('taolu_literature_execute_query')
    expect(submitted).toContain(ASSEMBLED)
  })

  it('invalidates the automatic query after edits to a slot, relation, topic, or disabled terms', () => {
    const change = [
      () => type('Term slot 2', '临床'),
      () => pick('Relation 1', 'NOT'),
      () => type(TOPIC_FIELD, '中医乳腺癌临床'),
      () => press('Disable TCM'),
    ]
    for (const modify of change) {
      cleanup()
      const submit = mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan() }) })
      expect(valueOf(QUERY_BOX)).toBe(ASSEMBLED)
      modify()
      expect(valueOf(QUERY_BOX)).toBe('')
      expect(screen.getByText(/old assembled expression cannot be confirmed/)).toBeTruthy()
      press(CONFIRM)
      expect(submit.mock.calls.some(([request]) => (request as string).includes('taolu_literature_execute_query'))).toBe(false)
      expect(screen.getByRole('alert').textContent).toContain('Expand again')
    }
  })

  it('keeps a late plan response invalid until it matches the edited builder', () => {
    const submit = vi.fn<(request: string) => void>()
    const props = { running: true, composerFree: true, onSubmitRequest: submit, t: enSeat }
    const draft = litDraft()
    const { rerender } = render(<LitWorkspace {...props} projection={litProjection({ draft })} />)
    type('Term slot 2', '临床')
    press(EXPAND)
    expect(submit.mock.calls[0]?.[0]).toContain('taolu_literature_expand_plan')
    rerender(<LitWorkspace {...props} projection={litProjection({ draft, plan: matchingPlan() })} />)
    expect(valueOf(QUERY_BOX)).toBe('')
    press(CONFIRM)
    expect(submit).toHaveBeenCalledTimes(1)

    const plan = matchingPlan()
    const fresh = {
      ...plan,
      input: {
        ...plan.input,
        terms: plan.input.terms.map((term, index) => index === 1 ? { ...term, text: '临床' } : term),
      },
      plan: { ...plan.plan!, query: 'clinical[Title/Abstract]' },
    }
    rerender(<LitWorkspace {...props} projection={litProjection({ draft, plan: fresh })} />)
    expect(valueOf(QUERY_BOX)).toBe('clinical[Title/Abstract]')
    press(CONFIRM)
    expect(submit.mock.calls[1]?.[0]).toBe(composeExecuteRequest({ topic: LIT_TOPIC, query: 'clinical[Title/Abstract]' }, enSeat))
  })

  it('keeps a hand-written query after structural changes and submits only on explicit confirmation', () => {
    const submit = mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan() }) })
    type(QUERY_BOX, '  (A OR B) AND C  ')
    type('Term slot 2', '临床')
    expect(valueOf(QUERY_BOX)).toBe('  (A OR B) AND C  ')
    expect(screen.getByText(/structure changed.*hand-written query is preserved/i)).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()
    press(CONFIRM)
    expect(submit).toHaveBeenCalledExactlyOnceWith(composeExecuteRequest({ topic: LIT_TOPIC, query: '  (A OR B) AND C  ' }, enSeat))
  })

  it('refuses to confirm without a topic, and without an expression', () => {
    const onSubmitRequest = mount()

    press(CONFIRM)
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a research topic first, or fill the term slots in the builder (they stand in for the topic).',
    )

    type(TOPIC_FIELD, LIT_TOPIC)
    press(CONFIRM)
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Expand the topic first, or write the expression in the Query box.')
  })

  it('confirms a hand-written expression with no slots at all', () => {
    const onSubmitRequest = mount()

    type(TOPIC_FIELD, LIT_TOPIC)
    type(QUERY_BOX, '"breast cancer"[Title/Abstract]')
    press(CONFIRM)

    expect(onSubmitRequest).toHaveBeenCalledExactlyOnceWith(
      composeExecuteRequest({ topic: LIT_TOPIC, query: '"breast cancer"[Title/Abstract]' }, enSeat),
    )
  })
})

describe('the composer guard', () => {
  it('refuses every one of the four submits while the composer holds something', () => {
    const onSubmitRequest = mount({
      composerFree: false,
      projection: litProjection({ draft: litDraft(), plan: matchingPlan() }),
    })

    type(TOPIC_FIELD, LIT_TOPIC)
    for (const name of [DECOMPOSE, EXPAND, CONFIRM]) {
      const button = screen.getByRole('button', { name }) as HTMLButtonElement
      expect(button.disabled).toBe(true)
      fireEvent.click(button)
    }
    const toggle = screen.getByRole('button', { name: 'Disable TCM' }) as HTMLButtonElement
    expect(toggle.disabled).toBe(true)
    fireEvent.click(toggle)

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent)).toContain(BUSY)
    // The local edits still work: nothing here replaces the user's draft.
    press(ADD_SLOT)
    expect(screen.getByText('Slots 4 / 8')).toBeTruthy()
  })
})

describe('LitWorkspace reading', () => {
  it('states a call in flight, and an interrupted one as unreported work', () => {
    mount({ projection: litProjection({ run: litRun({ status: 'running' }) }) })
    expect(screen.getByText('Measuring')).toBeTruthy()
    expect(screen.getByText('This check has not returned a result yet.')).toBeTruthy()

    cleanup()
    mount({ projection: litProjection({ run: litRun({ status: 'running' }) }), running: false })
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('presents no_results as a bounded fact about the source, not as a failure', () => {
    mount({
      projection: litProjection({
        run: litRun({
          status: 'no_results',
          outcome: 'no_results',
          volume: { totalResults: 0, source: 'pubmed', retrievedAt: '2026-09-12T00:00:00.000Z' },
          duplicateCheck: undefined,
          topArticles: [],
          similarTopics: [],
        }),
      }),
    })

    expect(screen.getByText('No result for this query')).toBeTruthy()
    expect(screen.getByText(/not a claim that no related research exists/)).toBeTruthy()
    expect(screen.getByText('0 matching records')).toBeTruthy()
    expect(screen.queryByText(/Error code/)).toBeNull()
  })

  it('presents conditional with its own state and the volume that stands', () => {
    mount({
      projection: litProjection({
        run: litRun({ status: 'conditional', outcome: 'conditional', duplicateCheck: undefined }),
      }),
    })

    expect(screen.getByText('Completed with limits')).toBeTruthy()
    expect(screen.getByText(/with no coverage judgement backing it/)).toBeTruthy()
    expect(screen.getByText('1078 matching records')).toBeTruthy()
    expect(screen.queryByText('Coverage judgement: Clear bibliometric coverage')).toBeNull()
  })

  it('names the failure code the Host reported and invents none of its own', () => {
    mount({
      projection: litProjection({
        run: litRun({
          status: 'failed',
          outcome: undefined,
          volume: undefined,
          duplicateCheck: undefined,
          topArticles: undefined,
          similarTopics: undefined,
          conclusion: undefined,
          error: { name: 'TaoluLitError', code: 'PUBMED_UNAVAILABLE', message: 'the source did not answer' },
        }),
      }),
    })

    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: PUBMED_UNAVAILABLE')).toBeTruthy()
    expect(screen.getByText('the source did not answer')).toBeTruthy()
  })

  it('states a cancellation as its own state', () => {
    mount({
      projection: litProjection({
        run: litRun({ status: 'cancelled', error: { code: 'ABORTED', message: 'the caller aborted the call' } }),
      }),
    })

    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText('Error code: ABORTED')).toBeTruthy()
  })

  it('presents the volume, its source, the coverage judgement, the articles, the similar topics, the conclusion, and the limits', () => {
    mount({ projection: litProjection({ run: litRun() }) })

    // Volume, with the locator and retrieval time the record carries.
    expect(screen.getByText('Literature volume')).toBeTruthy()
    expect(screen.getByText('1078 matching records')).toBeTruthy()
    expect(screen.getByText('Source: pubmed')).toBeTruthy()
    expect(screen.getByText('Retrieved at: 2026-09-12T00:00:00.000Z')).toBeTruthy()
    expect(screen.getByText('Expression: acupuncture[Title/Abstract]')).toBeTruthy()

    // Coverage judgement: the Chinese word for the level, and the caveat.
    expect(screen.getByText('Coverage judgement')).toBeTruthy()
    expect(screen.getByText('Coverage judgement: Clear bibliometric coverage')).toBeTruthy()
    expect(screen.getByText('That judgement flags a repetition risk; it does not confirm a repetition.')).toBeTruthy()

    // Candidate articles with the fields the record carries.
    expect(screen.getByText('Candidate articles · 1')).toBeTruthy()
    expect(screen.getByText('A bibliometric study of acupuncture')).toBeTruthy()
    expect(screen.getByText('PMID 12345678')).toBeTruthy()
    expect(screen.getByText('Journal: Journal of Ethnopharmacology')).toBeTruthy()
    expect(screen.getByText('Year: 2021')).toBeTruthy()

    // Similar topics with their count and ratio.
    expect(screen.getByText('Similar topics · 1')).toBeTruthy()
    expect(screen.getByText('acupuncture therapy')).toBeTruthy()
    expect(screen.getByText('120 matches · ratio 0.75')).toBeTruthy()

    // The Host's conclusion text verbatim, then the record's limits.
    expect(screen.getByText('该主题在 PubMed 有文献量读数，且文献计量覆盖明确。')).toBeTruthy()
    expect(screen.getByText('Limits of this check')).toBeTruthy()
    expect(screen.getByText('文献量或数量接近不构成重复的充分证据。')).toBeTruthy()
  })

  it('states the source locator and descriptor version the record carries, verbatim', () => {
    // The locator is the evidence of where the reading came from. The assertion
    // reads the value out of the fixture record rather than a hardcoded string,
    // so the case fails if the panel prints anything else.
    const run = litRun({
      source: {
        id: 'pubmed',
        locator: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=acupuncture&datetype=pdat&mindate=2020&maxdate=2026',
        version: 3,
      },
    })
    const locator = run.source?.locator as string
    mount({ projection: litProjection({ run }) })

    const shown = screen.getByText(locator)
    expect(shown.textContent).toBe(locator)
    expect(shown.textContent).toContain('esearch.fcgi')
    expect(screen.getByText('Source pubmed · descriptor version 3')).toBeTruthy()
  })

  it('leaves the locator out when the record carries no source, rather than inventing one', () => {
    mount({ projection: litProjection({ run: litRun({ source: undefined }) }) })

    expect(screen.queryByText(/https?:\/\//)).toBeNull()
    expect(screen.queryByText(/descriptor version/)).toBeNull()
  })

  it('leaves an absent article field out rather than printing a placeholder', () => {
    mount({ projection: litProjection({ run: litRun({ topArticles: [litArticle({ journal: null, year: null })] }) }) })

    expect(screen.getByText('A bibliometric study of acupuncture')).toBeTruthy()
    expect(screen.queryByText(/^Journal:/)).toBeNull()
    expect(screen.queryByText(/^Year:/)).toBeNull()
  })

  it('says each absent field is absent, without inventing a reading', () => {
    mount({
      projection: litProjection({
        run: litRun({
          volume: undefined,
          duplicateCheck: undefined,
          topArticles: undefined,
          similarTopics: undefined,
          conclusion: undefined,
          limitations: undefined,
        }),
      }),
    })

    expect(screen.getByText('This run reached no volume reading.')).toBeTruthy()
    expect(screen.getByText('This run reached no coverage judgement.')).toBeTruthy()
    expect(screen.getByText('This run returned no candidate article.')).toBeTruthy()
    expect(screen.getByText('This run measured no similar topic.')).toBeTruthy()
    expect(screen.getByText('This run carries no conclusion text.')).toBeTruthy()
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()
  })

  it('states a coverage level this build has no word for by the raw value it read', () => {
    mount({
      projection: litProjection({
        run: litRun({
          duplicateCheck: {
            query: 'q',
            totalResults: 1,
            evidenceLevel: 'brand_new_level' as TaoluLitEvidenceLevel,
          },
        }),
      }),
    })

    expect(screen.getByText('Coverage judgement: brand_new_level')).toBeTruthy()
  })

  it('states each of the four coverage levels in its own words', () => {
    const cases = [
      ['no_coverage_found', 'Coverage judgement: No bibliometric coverage found'],
      ['possible_coverage', 'Coverage judgement: Possible bibliometric coverage'],
      ['clear_coverage', 'Coverage judgement: Clear bibliometric coverage'],
      ['indeterminate', 'Coverage judgement: Indeterminate'],
    ] as const

    for (const [level, expected] of cases) {
      cleanup()
      mount({
        projection: litProjection({
          run: litRun({ duplicateCheck: { query: 'q', totalResults: 1, evidenceLevel: level } }),
        }),
      })
      expect(screen.getByText(expected)).toBeTruthy()
    }
  })

  it('renders the same reading in the Chinese dictionary, over the whole flow', () => {
    mount({ projection: litProjection({ draft: litDraft(), plan: matchingPlan(), run: litRun() }), t: zhSeat })

    expect(screen.getByText('文献计量学')).toBeTruthy()
    expect(screen.getByText('① 拆解主题词')).toBeTruthy()
    expect(screen.getByText('② 检索式构建器')).toBeTruthy()
    expect(screen.getByText('③ 扩展明细')).toBeTruthy()
    expect(screen.getByText('④ 确认并检索')).toBeTruthy()
    expect(screen.getByRole('button', { name: '拆解主题词' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '扩展主题词' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '确认并检索' })).toBeTruthy()
    expect(valueOf('Query box：可手改的检索式')).toBe(ASSEMBLED)
    expect(screen.getByText('覆盖判定：文献计量覆盖明确')).toBeTruthy()
    expect(screen.getByText('该判定只是重复风险的提示，不是重复确认。')).toBeTruthy()
    expect(screen.getByText('PMID 12345678')).toBeTruthy()

    cleanup()
    mount({ t: zhSeat })
    expect(screen.getByText('尚无文献调研记录')).toBeTruthy()
    expect(screen.getByText('还没有词槽：先拆解主题词，或在下面新增一个词槽。')).toBeTruthy()
  })
})

describe('the empty run state', () => {
  it('states that no check has run yet', () => {
    mount()

    expect(screen.getByText('No literature check yet')).toBeTruthy()
    expect(screen.getByText(/The four steps start here/)).toBeTruthy()
    expect(screen.getByText('No term slot yet: decompose the topic, or add one below.')).toBeTruthy()
  })

  it('starts from nothing at all', () => {
    expect(EMPTY_BUILDER).toEqual({ callId: null, slots: [], relations: [] })
  })

  it('states the topic control, its bound, the draft hint, and the one verb', () => {
    mount()

    expect(screen.getByText('Bibliometrics')).toBeTruthy()
    expect(screen.getByText(/One literature check in four steps/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: TOPIC_FIELD })).toBeTruthy()
    expect(counter()).toBe(`0 / ${String(LIT_QUERY_LIMIT)} characters`)
    expect(screen.getByText(/kept in this panel only/)).toBeTruthy()
    expect(screen.getByRole('button', { name: DECOMPOSE }).querySelector('svg')).not.toBeNull()
  })
})

describe('LitResearchPanel', () => {
  it('reads the taoluLit projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const projection = litProjection({ draft: litDraft(), plan: matchingPlan(), run: litRun() })
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluLit' ? projection : undefined
        return selector === undefined ? value : selector(value)
      }),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as LitResearchPanelProps

    render(<LitResearchPanel {...props} />)

    expect(screen.getByText('1078 matching records')).toBeTruthy()
    type(TOPIC_FIELD, LIT_TOPIC)
    press(DECOMPOSE)
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect((setDraft.mock.calls[0]?.[0] as string)).toContain('taolu_literature_decompose_topic')

    cleanup()
    render(<LitResearchPanel {...props} />)
    press(CONFIRM)
    expect(setDraft).toHaveBeenCalledTimes(2)
    expect((setDraft.mock.calls[1]?.[0] as string)).toContain('taolu_literature_execute_query')
  })
})
