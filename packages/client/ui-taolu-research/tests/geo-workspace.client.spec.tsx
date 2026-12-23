// @vitest-environment jsdom
/**
 * The GEO data workspace as a user sees it: the empty state, a run in flight,
 * each settled status including `unavailable`, the failure code, the full
 * reading with its group composition, the request bound, the composer guard,
 * and the dataset search's six filters, its composed request, and its result
 * card.
 *
 * Props are fed directly, so each case is one piece of real behavior. Copy is
 * asserted through the shipped dictionary, bound through the real locale runtime.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { GeoWorkspace, GeoResearchPanel, composeGeoRequest, type GeoResearchPanelProps } from '../src/client/GeoWorkspace.tsx'
import {
  GEO_DISEASE_TERM_CHARS, GEO_DISEASE_TERM_LIMIT, GEO_GSE_LIMIT, GEO_SEQ_TYPE_VALUES, GEO_SPECIES_VALUES,
  composeGeoDatasetRequest, geoDatasetRefusal, geoDatasetFiltersOf, splitDiseaseTerms,
  type GeoDatasetForm,
} from '../src/client/geo-view.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'
import {
  geoDatasetMatch, geoDatasetProjection, geoDatasetResult, geoDatasetRun, geoMappedResult, geoProjection,
  geoRun, geoUnavailableResult,
} from './geo-fixtures.client.ts'

afterEach(cleanup)

const START = 'Start the GEO check'
const GSE_FIELD = 'GSE series accession for the next GEO check'
const DATASET_START = 'Start the dataset search'
const DISEASE_FIELD = 'Disease synonyms for the next dataset search'
const REQUIREMENT_FIELD = 'The full requirement of the next dataset search'
const BOUNDARY = /come from the local index file/

/**
 * Render the workspace over one projection.
 * @param props - the workspace props to override.
 * @returns the submit spy the case may assert on.
 */
function mount(props: Partial<Parameters<typeof GeoWorkspace>[0]> = {}): Mock<(request: string) => void> {
  const onSubmitRequest = vi.fn()
  render(
    <GeoWorkspace
      running
      projection={undefined}
      datasetProjection={undefined}
      composerFree
      onSubmitRequest={onSubmitRequest}
      t={enSeat}
      {...props}
    />,
  )
  return onSubmitRequest
}

/** Type into the accession field, named by the dictionary in use. */
function typeGse(value: string, name: string = GSE_FIELD): void {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
}

/** Press the panel's one submit verb. */
function pressStart(name: string = START): void {
  fireEvent.click(screen.getByRole('button', { name }))
}

/** The accession counter, read off the first live counter the panel reports. */
function counter(): string {
  return screen.getAllByRole('status')[0]!.textContent ?? ''
}

/** Fill the dataset form's two text boxes, leaving every select unselected. */
function fillDataset(
  terms: string,
  requirement: string,
  names: { disease?: string; requirement?: string } = {},
): void {
  fireEvent.change(screen.getByRole('textbox', { name: names.disease ?? DISEASE_FIELD }), {
    target: { value: terms },
  })
  fireEvent.change(screen.getByRole('textbox', { name: names.requirement ?? REQUIREMENT_FIELD }), {
    target: { value: requirement },
  })
}

/** Press the dataset search's submit verb. */
function pressDatasetStart(name: string = DATASET_START): void {
  fireEvent.click(screen.getByRole('button', { name }))
}

/** One form value, with nothing typed. */
function form(overrides: Partial<GeoDatasetForm> = {}): GeoDatasetForm {
  return {
    diseaseTerms: '',
    tissueKeyword: '',
    species: '',
    seqType: '',
    clinical: '',
    prognosis: '',
    requirement: '',
    ...overrides,
  }
}

describe('GeoWorkspace empty state', () => {
  it('keeps the dialog to forms and reserves the empty reading for the results view', () => {
    mount()

    expect(screen.queryByText('No GEO check yet')).toBeNull()
    cleanup()
    mount({ results: true })

    expect(screen.getByText('No GEO check yet')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: GSE_FIELD })).toBeNull()
    expect(screen.queryByRole('textbox', { name: DISEASE_FIELD })).toBeNull()
    expect(screen.getByText(/affects the next check only/)).toBeTruthy()
  })

  it('states the accession control, the bound, and the draft hint', () => {
    mount()

    expect(screen.getByText('GEO data check')).toBeTruthy()
    expect(screen.getByText(/Reads the sample structure of a GEO series matrix/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: GSE_FIELD })).toBeTruthy()
    expect(screen.getAllByRole('status')[0]!.textContent).toBe(`0 / ${String(GEO_GSE_LIMIT)} characters`)
    // Both panels state the draft's lifetime and own a submit glyph.
    expect(screen.getAllByText(/kept in this panel only/)).toHaveLength(2)
    for (const name of [START, DATASET_START]) {
      expect(screen.getByRole('button', { name }).querySelector('svg')).not.toBeNull()
    }
  })
})

describe('GeoWorkspace submission', () => {
  it('hands both valid forms to the composer and leaves the dialog once per submission', () => {
    const onSubmitted = vi.fn()
    const onSubmitRequest = mount({ onSubmitted })
    typeGse('GSE12345')
    pressStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitted).toHaveBeenCalledOnce()

    cleanup()
    const datasetSubmit = mount({ onSubmitted })
    fillDataset('非小细胞肺癌', '')
    pressDatasetStart()
    expect(datasetSubmit).toHaveBeenCalledOnce()
    expect(onSubmitted).toHaveBeenCalledTimes(2)
  })

  it('does not leave the dialog for refused input or a busy composer', () => {
    const onSubmitted = vi.fn()
    const onSubmitRequest = mount({ onSubmitted })
    pressStart()
    fillDataset('', '')
    pressDatasetStart()
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(onSubmitted).not.toHaveBeenCalled()

    cleanup()
    mount({ composerFree: false, onSubmitted })
    typeGse('GSE12345')
    fireEvent.keyDown(screen.getByRole('textbox', { name: GSE_FIELD }), { key: 'Enter' })
    fillDataset('非小细胞肺癌', '')
    const datasetStart = screen.getByRole('button', { name: DATASET_START }) as HTMLButtonElement
    fireEvent.click(datasetStart)
    expect(onSubmitted).not.toHaveBeenCalled()
  })

  it('counts the accession against the bound, and submits the same accession it counted', () => {
    const onSubmitRequest = mount()
    // The composed message is the one the panel hands to the composer: it names
    // the tool and carries the trimmed accession.
    expect(composeGeoRequest(' GSE12345 ', enSeat)).toContain('taolu_geo_feasibility')

    typeGse('  GSE12345  ')
    expect(counter()).toBe(`8 / ${String(GEO_GSE_LIMIT)} characters`)
    pressStart()

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeGeoRequest(' GSE12345 ', enSeat))
    expect(submitted).toContain('GSE12345')
    expect(submitted).not.toContain('  GSE12345  ')
  })

  it('submits on Enter as the field promises, and refuses a blank accession', () => {
    const onSubmitRequest = mount()

    typeGse('   ')
    fireEvent.keyDown(screen.getByRole('textbox', { name: GSE_FIELD }), { key: 'Enter' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter a GSE series accession first.')

    typeGse('GSE67890')
    // Any other key is typing, not submitting.
    fireEvent.keyDown(screen.getByRole('textbox', { name: GSE_FIELD }), { key: 'a' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('textbox', { name: GSE_FIELD }), { key: 'Enter' })
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect((onSubmitRequest.mock.calls[0]?.[0] as string)).toContain('GSE67890')
  })

  it('accepts an accession of exactly the bound and refuses one character more', () => {
    const onSubmitRequest = mount()

    typeGse('GSE1234567890123') // 16 characters, at the protocol bound.
    expect(counter()).toBe(`16 / ${String(GEO_GSE_LIMIT)} characters`)
    pressStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()

    cleanup()
    const refused = mount()
    typeGse('GSE12345678901234') // 17 characters, over it.
    expect(counter()).toBe(`17 / ${String(GEO_GSE_LIMIT)} characters`)
    pressStart()
    expect(refused).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)
  })

  it('never overwrites a draft, an attachment, or a submission in flight', () => {
    const onSubmitRequest = mount({ composerFree: false })

    typeGse('GSE12345')
    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)
    // The Enter path runs the same guard: the composer is not free, so the
    // submit verb refuses before it touches anything.
    fireEvent.keyDown(screen.getByRole('textbox', { name: GSE_FIELD }), { key: 'Enter' })

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
  })
})

describe('GeoWorkspace run states', () => {
  it('states a call in flight, and an interrupted one as unreported work', () => {
    mount({ results: true, projection: geoProjection(geoRun({ status: 'running', outcome: undefined, result: undefined })) })
    expect(screen.getByText('Running')).toBeTruthy()
    expect(screen.getByText('This run has not returned a result yet.')).toBeTruthy()

    cleanup()
    mount({
      results: true,
      projection: geoProjection(geoRun({ status: 'running', outcome: undefined, result: undefined })),
      running: false,
    })
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('presents unavailable as its own settlement with the record conclusion verbatim', () => {
    mount({
      results: true,
      projection: geoProjection(geoRun({
        status: 'unavailable',
        outcome: 'notFound',
        result: geoUnavailableResult(),
      })),
    })

    expect(screen.getByText('Source unavailable')).toBeTruthy()
    expect(screen.getByText('GEO answered HTTP 404 for the queried matrix address.')).toBeTruthy()
    expect(screen.getByText('所查询地址没有可读的 matrix 文件，本次未取得样本结构。')).toBeTruthy()
    expect(screen.getByText('This run reached no sample structure.')).toBeTruthy()
    expect(screen.getByText('Read from: https://ftp.ncbi.nlm.nih.gov/geo/series/GSE12nn/GSE12345/matrix/GSE12345_series_matrix.txt.gz')).toBeTruthy()
    expect(screen.queryByText(/Error code/)).toBeNull()
  })

  it('names the failure code the Host reported and invents none of its own', () => {
    mount({
      results: true,
      projection: geoProjection(geoRun({
        status: 'failed',
        outcome: undefined,
        result: undefined,
        error: { name: 'TaoluGeoError', code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable GEO projection metadata' },
      })),
    })

    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: RESULT_UNREADABLE')).toBeTruthy()
    expect(screen.getByText('the tool result carries no readable GEO projection metadata')).toBeTruthy()
  })

  it('states a cancellation as its own state', () => {
    mount({
      results: true,
      projection: geoProjection(geoRun({
        status: 'cancelled',
        outcome: undefined,
        result: undefined,
        error: { code: 'ABORTED', message: '' },
      })),
    })

    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText('Error code: ABORTED')).toBeTruthy()
    expect(screen.getByText('The caller aborted this run. A retry is a new call and does not rewrite this record.')).toBeTruthy()
  })
})

describe('GeoWorkspace reading', () => {
  it('presents the sample structure, the source evidence, the conclusion, and the limits', () => {
    mount({ results: true, projection: geoProjection(geoRun({ input: { gseId: 'GSE12345', gplId: 'GPL24676' } })) })

    expect(screen.getByText('Sample structure')).toBeTruthy()
    expect(screen.getByText('8 samples')).toBeTruthy()
    expect(screen.getByText('Grouping field: characteristics_ch1.4_tissue')).toBeTruthy()
    expect(screen.getByText('Normal · 4 samples · control')).toBeTruthy()
    expect(screen.getByText('Tumor · 4 samples · disease')).toBeTruthy()

    expect(screen.getByText('Evidence')).toBeTruthy()
    expect(screen.getByText('Read from: https://ftp.ncbi.nlm.nih.gov/geo/series/GSE12nn/GSE12345/matrix/GSE12345_series_matrix.txt.gz')).toBeTruthy()
    expect(screen.getByText('Read at: 2026-09-16T00:00:00.000Z')).toBeTruthy()

    expect(screen.getByText('该矩阵的样本分为对照与肿瘤两组，各 4 个样本。')).toBeTruthy()
    expect(screen.getByText('Limits of this check')).toBeTruthy()
    expect(screen.getByText('样本结构只说明该 GSE 在所查询的 series matrix 元数据中的分组构成。')).toBeTruthy()
    expect(screen.getByText('GSE series accession: GSE12345')).toBeTruthy()
    // The call named a platform, so the request states it.
    expect(screen.getByText('Requested platform: GPL24676')).toBeTruthy()
  })

  it('names the unlabeled group and the one that found no grouping at all', () => {
    mount({
      results: true,
      projection: geoProjection(geoRun({
        result: geoMappedResult({
          groupingKey: '',
          groups: { '': { count: 8, role: '' } },
          samples: {},
        }),
      })),
    })

    expect(screen.getByText('No grouping field was determined; the samples state no group composition.')).toBeTruthy()
    expect(screen.getByText('· 8 samples · unlabeled')).toBeTruthy()
  })

  it('leaves the requested platform out when the call named none, rather than inventing one', () => {
    mount({ results: true, projection: geoProjection(geoRun({ input: { gseId: 'GSE12345', gplId: '' } })) })

    expect(screen.getByText('GSE series accession: GSE12345')).toBeTruthy()
    expect(screen.queryByText(/Requested platform/)).toBeNull()
  })

  it('says each absent field is absent, without inventing a reading', () => {
    mount({
      results: true,
      projection: geoProjection(geoRun({
        input: { gseId: '' },
        status: 'failed',
        outcome: undefined,
        result: undefined,
        error: { code: 'TOOL_FAILED', message: 'the call failed' },
      })),
    })

    expect(screen.getByText('The arguments of this call are no longer readable.')).toBeTruthy()
    expect(screen.getByText('This run reached no sample structure.')).toBeTruthy()
    expect(screen.getByText('This run carries no source address.')).toBeTruthy()
    expect(screen.getByText('This run carries no conclusion text.')).toBeTruthy()
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()
  })

  it('renders the same reading in the Chinese dictionary', () => {
    mount({ results: true, projection: geoProjection(geoRun()), t: zhSeat })

    expect(screen.queryByRole('textbox', { name: '本次核验的 GSE 系列编号' })).toBeNull()
    expect(screen.queryByText('尚无 GEO 核验记录')).toBeNull()
    expect(screen.getByText('样本 8 个')).toBeTruthy()
    expect(screen.getByText('Normal · 4 个样本 · 对照')).toBeTruthy()
    expect(screen.getByText('Tumor · 4 个样本 · 疾病')).toBeTruthy()

    cleanup()
    mount({ results: true, t: zhSeat })
    expect(screen.getByText('尚无 GEO 核验记录')).toBeTruthy()
  })
})

describe('the dataset form', () => {
  it('splits the disease field on lines, commas, and semicolons, and drops repeats', () => {
    expect(splitDiseaseTerms('非小细胞肺癌\n肺腺癌, 肺癌，腺癌；非小细胞肺癌'))
      .toEqual(['非小细胞肺癌', '肺腺癌', '肺癌', '腺癌'])
    expect(splitDiseaseTerms(' , \n ')).toEqual([])
  })

  it('refuses an incomplete form and every bound the tool declares', () => {
    expect(geoDatasetRefusal(form())).toBe('needDisease')
    expect(geoDatasetRefusal(form())).toBe('needDisease')
    expect(geoDatasetRefusal(form({ diseaseTerms: '肺癌' }))).toBeUndefined()
    expect(geoDatasetRefusal(form({ requirement: '乳腺癌免疫治疗耐药，人类样本，单细胞或空转' }))).toBeUndefined()
    expect(geoDatasetRefusal(form({
      diseaseTerms: Array.from({ length: GEO_DISEASE_TERM_LIMIT + 1 }, (_unused, index) => `肺癌${String(index)}`).join('\n'),
      requirement: '需求',
    }))).toBe('tooManyTerms')
    expect(geoDatasetRefusal(form({
      diseaseTerms: 'x'.repeat(GEO_DISEASE_TERM_CHARS + 1),
      requirement: '需求',
    }))).toBe('termTooLong')
    expect(geoDatasetRefusal(form({ diseaseTerms: '肺癌', requirement: '需求', tissueKeyword: 'x'.repeat(129) })))
      .toBe('tissueTooLong')
    expect(geoDatasetRefusal(form({ diseaseTerms: '肺癌', requirement: 'x'.repeat(2001) })))
      .toBe('requirementTooLong')
    // Exactly at both bounds is a request the tool accepts.
    expect(geoDatasetRefusal(form({
      diseaseTerms: 'x'.repeat(GEO_DISEASE_TERM_CHARS),
      requirement: '需求',
    }))).toBeUndefined()
  })

  it('sends only the filters the form selected, as the wire literals the tool declares', () => {
    expect(geoDatasetFiltersOf(form())).toEqual({})
    expect(geoDatasetFiltersOf(form({
      diseaseTerms: '肺癌',
      tissueKeyword: '  肺  ',
      species: '人',
      seqType: '单细胞转录组',
      clinical: '是',
      prognosis: '否',
    }))).toEqual({
      tissueKeyword: '肺',
      species: '人',
      seqType: '单细胞转录组',
      hasClinical: true,
      hasPrognosis: false,
    })
  })

  it('composes one message naming the tool and carrying every chosen condition', () => {
    const message = composeGeoDatasetRequest(form({
      diseaseTerms: '非小细胞肺癌\n肺腺癌',
      tissueKeyword: '肺',
      species: '人',
      seqType: '转录组',
      clinical: '是',
      prognosis: '否',
      requirement: '需要带预后信息的数据集',
    }), enSeat)

    expect(message).toContain('taolu_geo_dataset_search')
    expect(message).toContain('非小细胞肺癌、肺腺癌')
    expect(message).toContain('人')
    expect(message).toContain('转录组')
    expect(message).toContain('需要带预后信息的数据集')
    // An incomplete form composes nothing at all.
    expect(composeGeoDatasetRequest(form(), enSeat)).toBe('')
  })

  it('offers every option as a wire literal, and only the labels from the dictionary', () => {
    mount()
    const species = screen.getByRole('combobox', { name: 'Species' })
    const seqType = screen.getByRole('combobox', { name: 'Sequencing type' })
    expect(within(species).getAllByRole('option').map(option => (option as HTMLOptionElement).value))
      .toEqual(['', ...GEO_SPECIES_VALUES])
    expect(within(seqType).getAllByRole('option').map(option => (option as HTMLOptionElement).value))
      .toEqual(['', ...GEO_SEQ_TYPE_VALUES])

    cleanup()
    // The same literals under the other language: only the words beside them move.
    mount({ t: zhSeat })
    const zhSpecies = screen.getByRole('combobox', { name: '物种' })
    expect(within(zhSpecies).getAllByRole('option').map(option => (option as HTMLOptionElement).value))
      .toEqual(['', ...GEO_SPECIES_VALUES])
    expect(within(zhSpecies).getAllByRole('option').map(option => option.textContent))
      .toEqual(['不限', '人', '小鼠', '大鼠'])
  })

  it('submits the composed message it counted, and refuses an incomplete form', () => {
    const onSubmitRequest = mount()

    pressDatasetStart()
    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent)
      .toBe('Enter at least one disease term, or describe the full requirement for the model to decompose.')

    // Disease terms alone are a complete request: the requirement is optional.
    fillDataset('非小细胞肺癌', '')
    pressDatasetStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toContain('taolu_geo_dataset_search')
    expect(submitted).toContain('疾病：非小细胞肺癌')
    expect(submitted).not.toContain('需求：')

    // The requirement rides along when the reader also wrote one.
    fillDataset('非小细胞肺癌', '需要带预后信息的数据集')
    fireEvent.change(screen.getByRole('combobox', { name: 'Species' }), { target: { value: '人' } })
    pressDatasetStart()

    expect(onSubmitRequest).toHaveBeenCalledTimes(2)
    const withRequirement = onSubmitRequest.mock.calls[1]?.[0] as string
    expect(withRequirement).toContain('人')
    expect(withRequirement).toContain('需要带预后信息的数据集')
  })

  it('never overwrites a draft, an attachment, or a submission in flight', () => {
    const onSubmitRequest = mount({ composerFree: false })

    fillDataset('非小细胞肺癌', '需要带预后信息的数据集')
    const start = screen.getByRole('button', { name: DATASET_START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)

    expect(onSubmitRequest).not.toHaveBeenCalled()
  })
})

describe('the dataset result table', () => {
  it('presents the factual totals, the term report, every dataset in one table, and the provenance', () => {
    mount({
      results: true,
      datasetProjection: geoDatasetProjection(geoDatasetRun({
        result: geoDatasetResult({
          totalMatched: 2,
          datasets: [
            geoDatasetMatch(),
            geoDatasetMatch({
              gse: 'GSE67890',
              disease: '肺腺癌',
              species: ['小鼠'],
              tissue: '肺组织',
              seqTech: 'Illumina NovaSeq 6000',
              seqType: ['单细胞转录组'],
              hasClinical: false,
              hasPrognosis: true,
              groups: '对照组：2例；肺腺癌组：3例',
              geoLink: 'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE67890',
            }),
          ],
        }),
      })),
    })

    expect(screen.getByText('Matched')).toBeTruthy()
    expect(screen.getByText('在索引中命中 1 个数据集。')).toBeTruthy()
    const stats = [
      ['Terms with hits', '1'],
      ['Index matches', '2'],
      ['Returned', '2'],
      ['Index records read', '146258'],
    ] as const
    for (const [label, value] of stats) {
      expect(screen.getByText(label).parentElement?.textContent).toBe(label + value)
    }
    expect(screen.getByText('非小细胞肺癌: 1 datasets')).toBeTruthy()

    const table = screen.getByRole('table', { name: 'GEO dataset search results, 2 rows' })
    expect(screen.getAllByRole('table')).toHaveLength(1)
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(Array.from(table.querySelectorAll('th')).map(cell => cell.textContent)).toEqual([
      'Dataset', 'Disease', 'Species', 'Tissue', 'Sequencing technology',
      'Sequencing type', 'Clinical', 'Prognosis', 'Group text (index source)', 'Links',
    ])
    expect(screen.getByText('GSE12345')).toBeTruthy()
    expect(screen.getByText('GSE67890')).toBeTruthy()
    expect(screen.getByText('肺腺癌')).toBeTruthy()
    expect(screen.getByText('Illumina HiSeq 2500')).toBeTruthy()
    expect(screen.getByText('Illumina NovaSeq 6000')).toBeTruthy()
    expect(screen.getByText('肺组织')).toBeTruthy()
    expect(screen.getByText('单细胞转录组')).toBeTruthy()
    expect(screen.getByText('对照组：2例；肺腺癌组：3例')).toBeTruthy()
    expect(screen.getByText('对照组：4例；肺癌组：6例')).toBeTruthy()
    expect(screen.getByText('非小细胞肺癌')).toBeTruthy()
    expect(screen.getByTitle('Illumina NovaSeq 6000')).toBeTruthy()
    expect(screen.getByTitle('对照组：2例；肺腺癌组：3例')).toBeTruthy()

    const links = screen.getAllByRole('link', { name: 'GEO record' })
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE12345',
      'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE67890',
    ])

    expect(screen.getByText('Index provenance')).toBeTruthy()
    expect(screen.getByText('Index file: /srv/taolu/geo-library.jsonl')).toBeTruthy()
    expect(screen.getByText('File size: 132590397 bytes')).toBeTruthy()
  })

  it('states every truncation it was told about, and never a sample count', () => {
    mount({
      results: true,
      datasetProjection: geoDatasetProjection(geoDatasetRun({
        result: geoDatasetResult({
          datasets: [geoDatasetMatch({ gse: 'GSE1', groupsTruncated: true })],
          totalMatched: 40,
          matchTruncated: true,
          sourceTruncated: true,
          recordsTruncated: 1,
        }),
      })),
    })

    expect(screen.getByText('Index matches').parentElement?.textContent).toBe('Index matches40')
    expect(screen.getByText('Returned').parentElement?.textContent).toBe('Returned1')
    expect(screen.getByText(/hit count exceeded the configured bound/)).toBeTruthy()
    expect(screen.getByText(/index held more records than the configured bound/)).toBeTruthy()
    expect(screen.getByText(/group text of 1 returned datasets was cut/)).toBeTruthy()
    // The index carries no sample count, so the page claims none.
    expect(screen.queryByText(/samples/)).toBeNull()
  })

  it('presents no_match as its own settlement and states the index boundary', () => {
    mount({
      results: true,
      datasetProjection: geoDatasetProjection(geoDatasetRun({
        status: 'no_match',
        result: geoDatasetResult({
          status: 'no_match',
          conclusion: '索引中没有命中任何数据集。',
          datasets: [],
          totalMatched: 0,
          terms: [{ term: '非小细胞肺癌', matched: 0 }],
        }),
      })),
    })

    expect(screen.getByText('No match')).toBeTruthy()
    expect(screen.getByText('索引中没有命中任何数据集。')).toBeTruthy()
    expect(screen.getByText('Index matches').parentElement?.textContent).toBe('Index matches0')
    expect(screen.getByText('Returned').parentElement?.textContent).toBe('Returned0')
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('非小细胞肺癌: 0 datasets')).toBeTruthy()
    expect(screen.getByText(BOUNDARY)).toBeTruthy()
  })

  it('presents a search in flight, an interrupted one, and a failure code', () => {
    mount({
      results: true,
      datasetProjection: geoDatasetProjection(geoDatasetRun({
        status: 'running', result: undefined, completedAt: undefined,
      })),
    })
    expect(screen.getByText('Running')).toBeTruthy()
    expect(screen.getByText('This search has not returned a result yet.')).toBeTruthy()

    cleanup()
    mount({
      results: true,
      datasetProjection: geoDatasetProjection(geoDatasetRun({
        status: 'running', result: undefined, completedAt: undefined,
      })),
      running: false,
    })
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/this search wrote no result into the record/)).toBeTruthy()

    cleanup()
    mount({
      results: true,
      datasetProjection: geoDatasetProjection(geoDatasetRun({
        status: 'failed',
        result: undefined,
        error: { code: 'SOURCE_MISSING', message: 'the configured index file does not exist' },
      })),
    })
    expect(screen.getByText('Error code: SOURCE_MISSING')).toBeTruthy()
    expect(screen.getByText('the configured index file does not exist')).toBeTruthy()
  })

  it('renders the same table in the Chinese dictionary', () => {
    mount({ results: true, datasetProjection: geoDatasetProjection(geoDatasetRun()), t: zhSeat })

    expect(screen.getByText('已命中')).toBeTruthy()
    expect(screen.getByText('索引命中').parentElement?.textContent).toBe('索引命中1')
    expect(screen.getByText('本次返回').parentElement?.textContent).toBe('本次返回1')
    expect(screen.getByRole('table', { name: 'GEO 数据集检索结果，共 1 行' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: '测序技术' })).toBeTruthy()
    expect(screen.getByText('GSE12345')).toBeTruthy()
    expect(screen.getByText('对照组：4例；肺癌组：6例')).toBeTruthy()
    expect(screen.getByText(/未经 NCBI 逐条核验/)).toBeTruthy()
  })
})

describe('GeoResearchPanel', () => {
  it('reads the taoluGeo projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const projection = geoProjection(geoRun())
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluGeo' ? projection : undefined
        return selector === undefined ? value : selector(value)
      }),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as GeoResearchPanelProps

    render(<GeoResearchPanel {...props} />)

    expect(screen.getByRole('region', { name: 'GEO data check' })).toBeTruthy()
    typeGse('GSE12345')
    pressStart()
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect((setDraft.mock.calls[0]?.[0] as string)).toContain('taolu_geo_feasibility')
  })

  it('reads the taoluGeoDatasets projection and submits a dataset search through the composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const datasetProjection = geoDatasetProjection(geoDatasetRun())
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluGeoDatasets' ? datasetProjection : undefined
        return selector === undefined ? value : selector(value)
      }),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as GeoResearchPanelProps

    render(<GeoResearchPanel {...props} results />)

    expect(screen.getByText('GSE12345')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: DISEASE_FIELD })).toBeNull()
    expect(screen.queryByRole('button', { name: DATASET_START })).toBeNull()
    cleanup()
    render(<GeoResearchPanel {...props} />)
    fillDataset('非小细胞肺癌', '需要带预后信息的数据集')
    pressDatasetStart()
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect((setDraft.mock.calls[0]?.[0] as string)).toContain('taolu_geo_dataset_search')
  })
})
