/**
 * The migrated kernel: the golden-fixture comparison against the archived
 * output (V2), the distinct failure states of the bounded reader (V1), the
 * outbound allowlist (V4), the byte and sample bounds, and the privacy
 * property that no raw characteristics value survives into a result (V5).
 */

import { describe, expect, it } from 'vitest'
import { gzipSync } from 'node:zlib'
import { assertAllowedOutboundUrl, buildMatrixListUrl, buildMatrixUrl, discoverMultiGplPlatforms, extractSampleMapping, fetchMatrixLines, userAgentFor } from '../src/matrix.ts'
import type { DiscoveryOutcome, MatrixFetchOutcome } from '../src/matrix.ts'
import { WIRE_BOUNDS } from '../src/wire.ts'
import { goldenMatrixLines, loadGolden } from './fixtures/golden.ts'
import { geoConfig, gzipResponse, stubFetch, textResponse } from './fixtures/stub.ts'

describe('golden fixture comparison (GSE31210, 246 samples)', () => {
  it('reproduces the archived grouping key, group counts, and per-sample roles exactly', () => {
    const golden = loadGolden()
    const outcome = extractSampleMapping(goldenMatrixLines(), 5000)
    if (outcome.kind !== 'mapped') throw new Error(`expected a mapped extraction, got ${outcome.kind}: ${JSON.stringify(outcome)}`)
    const mapping = outcome.mapping

    // The reverse control V1 contrasts with: the real fixture yields 246.
    expect(mapping.totalSamples).toBe(246)
    expect(mapping.totalSamples).toBe(golden.total_samples)
    expect(mapping.groupingKey).toBe(golden.grouping_key)

    // Group summaries: same labels, counts, roles — and same count-descending
    // order, which the archived `Counter.most_common()` order froze into the
    // fixture's JSON.
    expect(Object.keys(mapping.groups)).toEqual(Object.keys(golden.groups))
    for (const [name, summary] of Object.entries(golden.groups)) {
      expect(mapping.groups[name]).toEqual(summary)
    }

    // Every one of the 246 samples carries the archived label and role, plus
    // the archived title and source name.
    expect(Object.keys(mapping.samples)).toEqual(Object.keys(golden.samples))
    for (const [gsm, sample] of Object.entries(golden.samples)) {
      const record = mapping.samples[gsm]
      expect(record?.group).toBe(sample.group)
      expect(record?.role).toBe(sample.role)
      expect(record?.title).toBe(sample.title)
      expect(record?.sourceName).toBe(sample.source_name)
    }
  })

  it('carries no raw characteristics into any result field', () => {
    const golden = loadGolden()
    const outcome = extractSampleMapping(goldenMatrixLines(), 5000)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    const text = JSON.stringify(outcome)
    expect(text).not.toContain('characteristics')
    // One value only the raw characteristics carry: the archived output holds
    // it; the migrated result must not.
    expect(text).not.toContain('Never-smoker')
    expect(JSON.stringify(golden)).toContain('Never-smoker')
  })

  it('refuses a matrix reporting more samples than the configured bound', () => {
    const outcome = extractSampleMapping(goldenMatrixLines(), 100)
    expect(outcome).toEqual({
      kind: 'limitExceeded',
      detail: 'the matrix reports 246 samples, above the configured maxSamples bound of 100',
    })
  })
})

describe('the grouping heuristic', () => {
  it('prefers the key whose values contain a control indicator, then the anchor cardinality', () => {
    // `cellline` has cardinality 3 but no control word; `treatment` has one
    // control value, so it wins regardless of its cardinality.
    const lines = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"\t"GSM3"',
      '!Sample_characteristics_ch1\t"cellline: A"\t"cellline: B"\t"cellline: C"',
      '!Sample_characteristics_ch1\t"treatment: drug"\t"treatment: drug"\t"treatment: control"',
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    expect(outcome.mapping.groupingKey).toBe('treatment')
    expect(outcome.mapping.samples.GSM3?.role).toBe('control')
    expect(outcome.mapping.samples.GSM1?.role).toBe('disease')
  })

  it('returns an empty grouping key when no characteristics key qualifies', () => {
    const lines = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"',
      '!Sample_characteristics_ch1\t"batch: only-one-value"\t"batch: only-one-value"',
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    expect(outcome.mapping.groupingKey).toBe('')
    expect(outcome.mapping.samples.GSM1?.group).toBe('')
    expect(outcome.mapping.samples.GSM1?.role).toBe('')
    // The unlabeled group exists and carries the empty role, not a keyword role.
    expect(outcome.mapping.groups['']).toEqual({ count: 2, role: '' })
  })

  it('parses a fullwidth colon and a keyless value as the archived kernel does', () => {
    const lines = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"',
      '!Sample_characteristics_ch1\t"分组：对照"\t"分组：处理"',
      '!Sample_characteristics_ch1\t"free-text value"\t"free-text value"',
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    // The fullwidth-colon row splits into 分组 → 对照/处理 and wins the
    // grouping; the keyless row's values stay unread labels.
    expect(outcome.mapping.groupingKey).toBe('分组')
    expect(outcome.mapping.samples.GSM1?.group).toBe('对照')
    expect(outcome.mapping.samples.GSM1?.role).toBe('control')
  })

  it('parses a matrix without any characteristics row as an unlabeled structure', () => {
    const lines = [
      '!Sample_geo_accession\t"GSM1"',
      '!Sample_title\t"one"',
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    expect(outcome.mapping.totalSamples).toBe(1)
    expect(outcome.mapping.groupingKey).toBe('')
    expect(outcome.mapping.samples.GSM1).toEqual({ group: '', role: '', title: 'one', sourceName: '' })
  })

  it('caps retained titles and source names at the wire bounds', () => {
    const longTitle = 'x'.repeat(WIRE_BOUNDS.title + 10)
    const lines = [
      '!Sample_geo_accession\t"GSM1"',
      `!Sample_title\t"${longTitle}"`,
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    expect(outcome.mapping.samples.GSM1?.title).toHaveLength(WIRE_BOUNDS.title)
  })
})

describe('the parser failure states', () => {
  it('keeps a sample unlabeled when the grouping value is blank, and trims wide rows', () => {
    const lines = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"\t"GSM3"',
      '!Sample_characteristics_ch1\t"tissue: tumor"\t"tissue: normal"\t""',
      '!Sample_characteristics_ch1\t"extra: a"\t"extra: b"',
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    expect(outcome.mapping.groupingKey).toBe('tissue')
    expect(outcome.mapping.samples.GSM1).toMatchObject({ group: 'tumor', role: 'disease' })
    expect(outcome.mapping.samples.GSM2).toMatchObject({ group: 'normal', role: 'control' })
    // The blank value keeps its sample unlabeled instead of inventing a group.
    expect(outcome.mapping.samples.GSM3).toMatchObject({ group: '', role: '' })
    expect(outcome.mapping.groups['']).toEqual({ count: 1, role: '' })
  })

  it('skips a bare tag row and fills missing titles and sources from shorter rows', () => {
    const lines = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"',
      '!Sample_title',
      '!Sample_title\t"only-one"',
      '!Sample_source_name_ch1\t"src"',
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    // The bare tag row is skipped; the shorter row's missing column reads ''.
    expect(outcome.mapping.samples.GSM1?.title).toBe('only-one')
    expect(outcome.mapping.samples.GSM2?.title).toBe('')
    expect(outcome.mapping.samples.GSM1?.sourceName).toBe('src')
    expect(outcome.mapping.samples.GSM2?.sourceName).toBe('')
  })

  it('prefers an ascii colon before a fullwidth colon and trims rows wider than the samples', () => {
    const lines = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"',
      '!Sample_characteristics_ch1\t"key: a：full"\t"key: b：full"',
      '!series_matrix_table_begin',
    ]
    const outcome = extractSampleMapping(lines, 100)
    if (outcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    expect(outcome.mapping.groupingKey).toBe('key')
    expect(outcome.mapping.samples.GSM1?.group).toBe('a：full')

    const wide = [
      '!Sample_geo_accession\t"GSM1"',
      '!Sample_characteristics_ch1\t"tissue: tumor"\t"extra: beyond"\t"extra: more"',
      '!series_matrix_table_begin',
    ]
    const wideOutcome = extractSampleMapping(wide, 100)
    if (wideOutcome.kind !== 'mapped') throw new Error('expected a mapped extraction')
    expect(wideOutcome.mapping.samples.GSM1).toMatchObject({ group: 'tumor', role: 'disease' })
  })

  it('reports a non-error stream reason on the plain pipeline as a network failure', async () => {
    const stub = stubFetch(() => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([0x61]))
        controller.error('plain listing failure')
      },
    })))
    const outcome = await discoverMultiGplPlatforms(stub.fetch, 'GSE1', geoConfig(), new AbortController().signal)
    expectKind(outcome, 'networkError')
    expect(JSON.stringify(outcome)).toContain('plain listing failure')
  })

  it('reports a matrix without a sample accession row as a parse error', () => {
    const lines = ['!Series_title\t"no accessions"', '!series_matrix_table_begin']
    expect(extractSampleMapping(lines, 100)).toEqual({
      kind: 'parseError',
      detail: 'the series matrix carries no sample accession row',
    })
  })
})

describe('URL construction and the outbound allowlist', () => {
  it('builds the archived address scheme for both file forms', () => {
    expect(buildMatrixUrl('GSE31210', '')).toBe('https://ftp.ncbi.nlm.nih.gov/geo/series/GSE31nnn/GSE31210/matrix/GSE31210_series_matrix.txt.gz')
    expect(buildMatrixUrl('GSE31210', 'GPL570')).toBe('https://ftp.ncbi.nlm.nih.gov/geo/series/GSE31nnn/GSE31210/matrix/GSE31210-GPL570_series_matrix.txt.gz')
    expect(buildMatrixListUrl('GSE31210')).toBe('https://ftp.ncbi.nlm.nih.gov/geo/series/GSE31nnn/GSE31210/matrix/')
  })

  it('rejects any URL that is not on the allowlist before a request is built', () => {
    expect(() => assertAllowedOutboundUrl('http://ftp.ncbi.nlm.nih.gov/geo/series/')).toThrow(/not on the allowlist/)
    expect(() => assertAllowedOutboundUrl('https://evil.example/geo/series/GSE31nnn/GSE31210/matrix/')).toThrow(/not on the allowlist/)
    expect(() => assertAllowedOutboundUrl('https://ftp.ncbi.nlm.nih.gov.evil.example/matrix/')).toThrow(/not on the allowlist/)
    expect(() => assertAllowedOutboundUrl('https://www.ncbi.nlm.nih.gov/geo/')).not.toThrow()
  })

  it('sends the configured identity header with every request', async () => {
    const stub = stubFetch(() => gzipResponse('!series_matrix_table_begin\n'))
    await fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE31210', ''), geoConfig(), new AbortController().signal)
    expect(stub.requests[0]?.headers['user-agent']).toBe('DSH-Tool-Geo-Test (dsh-geo@example.org)')
    expect(userAgentFor(geoConfig())).toBe('DSH-Tool-Geo-Test (dsh-geo@example.org)')
  })
})

/** Require a fetch or discovery outcome to be one failure kind; every failure carries a detail. */
function expectKind(outcome: MatrixFetchOutcome | DiscoveryOutcome, kind: 'notFound' | 'networkError' | 'parseError' | 'limitExceeded'): void {
  if (outcome.kind === 'lines') throw new Error(`expected a ${kind} outcome, got metadata lines`)
  if (outcome.kind === 'platforms') throw new Error(`expected a ${kind} outcome, got a platform listing`)
  expect(outcome.kind).toBe(kind)
  expect(outcome.detail).not.toBe('')
}

describe('the bounded reader', () => {
  it('cuts the transfer at the table marker and never reads the expression table', async () => {
    // The filler behind the marker is far larger than the byte bound: only
    // the early cut lets this fetch succeed.
    const filler = 'ID_REF\tGSM1\tGSM2\n'.repeat(400 * 1024)
    const text = ['!Sample_geo_accession\t"GSM1"', '!series_matrix_table_begin', filler].join('\n')
    const stub = stubFetch(() => gzipResponse(text))
    const outcome = await fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE31210', ''), geoConfig({ maxMatrixBytes: 1 << 16 }), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'lines', lines: ['!Sample_geo_accession\t"GSM1"'] })
  })

  it('answers HTTP 404 with notFound and any other non-2xx with networkError', async () => {
    const missing = stubFetch(() => textResponse('no file', 404))
    const outcome404 = await fetchMatrixLines(missing.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), new AbortController().signal)
    expectKind(outcome404, 'notFound')

    const down = stubFetch(() => textResponse('down', 503))
    const outcome503 = await fetchMatrixLines(down.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), new AbortController().signal)
    expectKind(outcome503, 'networkError')
    expect(outcome504Detail(outcome503)).toContain('HTTP 503')
  })

  it('answers a body that is not gzip with parseError', async () => {
    const stub = stubFetch(() => textResponse('<html>not a matrix</html>'))
    const outcome = await fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), new AbortController().signal)
    expectKind(outcome, 'parseError')
  })

  it('answers a gzip body whose transfer breaks mid-read as a network failure', async () => {
    const bytes = gzipSync(Buffer.from('!Sample_geo_accession\t"GSM1"\n!series_matrix_table_begin\n', 'utf8'))
    const stub = stubFetch(() => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, 8))
        controller.error(new Error('connection reset'))
      },
    })))
    const outcome = await fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), new AbortController().signal)
    expectKind(outcome, 'networkError')
    expect(JSON.stringify(outcome)).toContain('connection reset')
  })

  it('reports a non-error rejection reason from the transport and the stream alike', async () => {
    const transport = stubFetch(() => Promise.reject('plain string'))
    const transportOutcome = await fetchMatrixLines(transport.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), new AbortController().signal)
    expectKind(transportOutcome, 'networkError')
    expect(JSON.stringify(transportOutcome)).toContain('plain string')

    const stream = stubFetch(() => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([0x61]))
        controller.error('plain reason')
      },
    })))
    const streamOutcome = await fetchMatrixLines(stream.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), new AbortController().signal)
    expectKind(streamOutcome, 'networkError')
    expect(JSON.stringify(streamOutcome)).toContain('plain reason')
  })

  it('cuts a response that carries no body as an unavailable source', async () => {
    const stub = stubFetch(() => new Response(null, { status: 200 }))
    const outcome = await fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), new AbortController().signal)
    expectKind(outcome, 'networkError')
    expect(JSON.stringify(outcome)).toContain('no body')
  })

  it('rethrows caller cancellation that lands during the request', async () => {
    const controller = new AbortController()
    const stub = stubFetch(request => new Promise<Response>((_resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(new Error('the operation was aborted')))
    }))
    const pending = fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE1', ''), geoConfig({ requestTimeoutMs: 60_000 }), controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow(/cancelled/)
  })

  it('rethrows caller cancellation that lands between the answer and the read', async () => {
    const controller = new AbortController()
    const stub = stubFetch(() => {
      const response = textResponse('answer')
      controller.abort()
      return response
    })
    await expect(fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), controller.signal))
      .rejects.toThrow(/cancelled/)
    expect(stub.requests).toHaveLength(1)
  })

  it('reads the plain directory listing without inflating it', async () => {
    const listing = 'GSE1-GPL570_series_matrix.txt.gz\n'
    const stub = stubFetch(() => textResponse(listing))
    const outcome = await discoverMultiGplPlatforms(stub.fetch, 'GSE1', geoConfig(), new AbortController().signal)
    expect(outcome).toEqual({ kind: 'platforms', platforms: ['GPL570'], url: buildMatrixListUrl('GSE1') })
  })

  it('cuts a plain listing at the marker, over its bound, and on a mid-read failure', async () => {
    const marker = stubFetch(() => textResponse('GSE1-GPL570_series_matrix.txt.gz\n!series_matrix_table_begin\nGSE1-GPL96_series_matrix.txt.gz\n'))
    const markerOutcome = await discoverMultiGplPlatforms(marker.fetch, 'GSE1', geoConfig(), new AbortController().signal)
    expect(markerOutcome).toEqual({ kind: 'platforms', platforms: ['GPL570'], url: buildMatrixListUrl('GSE1') })

    const oversized = stubFetch(() => textResponse('y'.repeat(4096)))
    const oversizedOutcome = await discoverMultiGplPlatforms(oversized.fetch, 'GSE1', geoConfig({ maxMatrixBytes: 1024 }), new AbortController().signal)
    expectKind(oversizedOutcome, 'limitExceeded')
    expect(JSON.stringify(oversizedOutcome)).toContain('exceeded the configured 1024-byte bound')

    const broken = stubFetch(() => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([0x61]))
        controller.error(new Error('socket reset'))
      },
    })))
    const brokenOutcome = await discoverMultiGplPlatforms(broken.fetch, 'GSE1', geoConfig(), new AbortController().signal)
    expectKind(brokenOutcome, 'networkError')
    expect(JSON.stringify(brokenOutcome)).toContain('socket reset')
  })

  it('enforces the compressed and the inflated byte bounds as distinct refusals', async () => {
    const text = '!Sample_geo_accession\t"GSM1"\n!series_matrix_table_begin\n'
    const compressed = stubFetch(() => gzipResponse(text))
    const compressedOutcome = await fetchMatrixLines(compressed.fetch, buildMatrixUrl('GSE1', ''), geoConfig({ maxMatrixBytes: 4 }), new AbortController().signal)
    expectKind(compressedOutcome, 'limitExceeded')
    expect(JSON.stringify(compressedOutcome)).toContain('compressed response')

    // The filler inflates far past the bound while staying under it compressed.
    const inflated = stubFetch(() => gzipResponse(`!Sample_geo_accession\t"GSM1"\n${'x'.repeat(64 * 1024)}`))
    const inflatedOutcome = await fetchMatrixLines(inflated.fetch, buildMatrixUrl('GSE1', ''), geoConfig({ maxMatrixBytes: 4096 }), new AbortController().signal)
    expectKind(inflatedOutcome, 'limitExceeded')
    expect(JSON.stringify(inflatedOutcome)).toContain('inflated response')
  })

  it('refuses a request to a non-allowlisted URL without contacting anything', async () => {
    const stub = stubFetch(() => textResponse('x'))
    await expect(fetchMatrixLines(stub.fetch, 'https://evil.example/matrix.gz', geoConfig(), new AbortController().signal))
      .rejects.toThrow(/not on the allowlist/)
    expect(stub.requests).toHaveLength(0)
  })

  it('rethrows caller cancellation instead of reporting an unavailable source', async () => {
    const controller = new AbortController()
    controller.abort()
    const stub = stubFetch(() => textResponse('x'))
    await expect(fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE1', ''), geoConfig(), controller.signal))
      .rejects.toThrow(/cancelled/)
    expect(stub.requests).toHaveLength(0)
  })

  it('reports a request that never answers within its timeout as a retryable network failure', async () => {
    // A transport that only ever observes the abort, as a real fetch does.
    const stub = stubFetch(request => new Promise<Response>((_resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(new Error('the operation was aborted')))
    }))
    const outcome = await fetchMatrixLines(stub.fetch, buildMatrixUrl('GSE1', ''), geoConfig({ requestTimeoutMs: 20 }), new AbortController().signal)
    expectKind(outcome, 'networkError')
    expect(JSON.stringify(outcome)).toContain('did not answer within 20ms')
  })
})

/** The detail text of one failure outcome. */
function outcome504Detail(outcome: MatrixFetchOutcome): string {
  if (outcome.kind === 'lines') throw new Error('expected a failure outcome')
  return outcome.detail
}
