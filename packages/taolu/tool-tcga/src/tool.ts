/**
 * The `taolu_tcga_availability` tool: one bounded run that answers a single
 * question about one disease topic — which TCGA clinical workbooks the
 * declared directory holds for it, how many clinical rows each matched file
 * carries, and by which disease code or topic term each file name matched.
 *
 * The tool owns the run's failure vocabulary: `SOURCE_MISSING`,
 * `SOURCE_INVALID`, and `INVALID_INPUT` are thrown typed errors the registry
 * normalizes, never settled results, so no failure can wear a
 * `no_match` shape. Only a readable directory whose file names simply do not
 * match settles as `no_match`.
 * @module @deepseek-ai/dsh-tool-tcga/tool
 */

import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView, ToolResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  AUTHORIZATION_STATEMENT,
  CLINICAL_FILE_KEY,
  CLINICAL_RECORD_ROWS_KEY,
  FILENAME_TOPIC_MATCH_LABEL,
  HARD_CODED_SHEET_NAME,
  MAX_RECORDS,
  PRIVACY_CLASSIFICATION_STATEMENT,
  TAOLU_TCGA_META_VERSION,
  TAOLU_TCGA_TOOL_NAME,
  TCGA_SOURCE_LABEL,
  TOPIC_MATCH_CODE_KEY,
  WORKSHEET_KEY,
} from './constants.ts'
import { diseaseCodeFor, textMatchesTerms, uniqueTerms } from './dictionary.ts'
import { runTaoluTcgaAvailabilityViaGateway } from './gateway.ts'
import { clinicalRowCount, fileStamp, readClinicalDirectory } from './reader.ts'
import { buildTaoluTcgaResult, renderTaoluTcgaResult, tcgaMetaFromResult, tcgaStatusFromMatchCount, type TaoluTcgaDeclarations } from './result.ts'
import type { TaoluTcgaConfig, TaoluTcgaRecord, TaoluTcgaResult, TaoluTcgaSource } from './types.ts'

/** The abort identity a cancelled run carries, matching the registry's own abort value. */
function abortError(): DOMException {
  return new DOMException('the TCGA availability call was cancelled', 'AbortError')
}

/**
 * Run one TCGA clinical file-level availability check.
 *
 * The sequence is the source's (:435-436, :283-318): the abort signal is
 * checked before anything else, the topic normalizes into query terms before
 * any filesystem access, then the declared root's first clinical
 * subdirectory is listed and its `.xlsx` file names are matched by disease
 * code or query term. Every matched file is checked against the signal
 * before it is read (:298), read in place for its clinical row count
 * (:299-301), and recorded with its four fixed data values (:305-314). The
 * records array truncates at {@link MAX_RECORDS}; `matchCount` and
 * `sources` never truncate (:71, :302-303).
 * @param request - the request exactly as the model supplied it.
 * @param config - the validated deployment configuration.
 * @param declarations - the two statements every result must carry.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result.
 * @throws {DOMException} `AbortError` when the caller aborted.
 * @throws {TaoluTcgaError} `INVALID_INPUT` for an empty topic, `SOURCE_MISSING`
 * for an unreadable root or subdirectory, and `SOURCE_INVALID` for a
 * directory without a usable workbook or a matched file that cannot be read.
 */
export async function runTaoluTcgaAvailability(
  request: { topic: string },
  config: TaoluTcgaConfig,
  declarations: TaoluTcgaDeclarations,
  signal: AbortSignal,
): Promise<TaoluTcgaResult> {
  if (signal.aborted) throw abortError()
  const queryTerms = uniqueTerms(request.topic)
  const topic = request.topic.trim()
  const code = diseaseCodeFor(topic)
  const { name, files } = readClinicalDirectory(config.dataDir)
  const matchedFiles = files.filter(fileName => (
    code !== undefined && fileName.toLocaleUpperCase('en-US').includes(code)
  ) || textMatchesTerms(fileName, queryTerms))
  const records: TaoluTcgaRecord[] = []
  const sources: TaoluTcgaSource[] = []
  let matchCount = 0
  for (const fileName of matchedFiles) {
    if (signal.aborted) throw abortError()
    const filePath = join(config.dataDir, name, fileName)
    const clinicalRecordCount = await clinicalRowCount(filePath)
    matchCount += 1
    const stamp = fileStamp(config.dataDir, filePath)
    sources.push({ source: TCGA_SOURCE_LABEL, ...stamp, observedMatchCount: clinicalRecordCount })
    if (records.length < MAX_RECORDS) {
      records.push({
        id: `tcga-${fileName}`,
        title: fileName,
        data: {
          [CLINICAL_FILE_KEY]: fileName,
          [WORKSHEET_KEY]: HARD_CODED_SHEET_NAME,
          [CLINICAL_RECORD_ROWS_KEY]: String(clinicalRecordCount),
          [TOPIC_MATCH_CODE_KEY]: code ?? FILENAME_TOPIC_MATCH_LABEL,
        },
      })
    }
  }
  return buildTaoluTcgaResult({
    topic,
    queryTerms,
    status: tcgaStatusFromMatchCount(matchCount),
    matchCount,
    records,
    sources,
  }, declarations)
}

/**
 * Pending-call presentation: a card titled by the queried topic.
 * @param args - the model arguments for the pending call.
 * @returns the generic call card the transcript renders while the call runs.
 */
export function presentTaoluTcgaCall(args: { topic: string }): GenericCallView {
  return { card: 'generic', title: args.topic, kind: 'search', rawInput: args.topic }
}

/**
 * Completed-call presentation: a card carrying the conclusion this run
 * reached, or `undefined` when the result is unreadable.
 * @param _args - the model arguments; unused, the record carries its own input.
 * @param result - the settled tool result.
 * @returns the card view, or `undefined` for a failed or unreadable result.
 */
export function presentTaoluTcgaResult(_args: { topic: string }, result: ToolResult): GenericCallView | undefined {
  const meta = tcgaMetaFromResult(result)
  if (meta === undefined) return undefined
  return { card: 'generic', title: meta.conclusion, kind: 'search' }
}

/**
 * The output schema of one settled run: closed, with every field pinned
 * `required` — including the record's `data` object and its four keys, so the
 * registry itself rejects a result value that drops a record key, and no
 * patient-level field can ever cross this face.
 */
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    metaVersion: { type: 'integer', required: true, const: TAOLU_TCGA_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_TCGA_TOOL_NAME },
    topic: { type: 'string', required: true },
    queryTerms: { type: 'array', required: true, items: { type: 'string' } },
    status: { type: 'string', required: true, enum: ['matched', 'no_match'] },
    matchCount: { type: 'integer', required: true },
    records: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          title: { type: 'string', required: true },
          data: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              [CLINICAL_FILE_KEY]: { type: 'string', required: true },
              [WORKSHEET_KEY]: { type: 'string', required: true, const: HARD_CODED_SHEET_NAME },
              [CLINICAL_RECORD_ROWS_KEY]: { type: 'string', required: true },
              [TOPIC_MATCH_CODE_KEY]: { type: 'string', required: true },
            },
          },
        },
      },
    },
    sources: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string', required: true },
          locator: { type: 'string', required: true },
          versionAt: { type: 'string', required: true },
          observedMatchCount: { type: 'integer', required: true },
        },
      },
    },
    conclusion: { type: 'string', required: true },
    authorization: { type: 'string', required: true },
    privacyClassification: { type: 'string', required: true },
  },
} as const

/**
 * Register the `taolu_tcga_availability` tool.
 *
 * The body reads the declared directory on every call, so activation performs
 * no filesystem access and a directory that appears, disappears, or changes
 * after activation is answered from its current state.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @returns the disposer that unregisters the tool.
 */
export function applyTaoluTcgaTool(ctx: Context, config: TaoluTcgaConfig): () => void {
  const declarations: TaoluTcgaDeclarations = {
    authorization: AUTHORIZATION_STATEMENT,
    privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT,
  }
  return ctx.tools.register(defineTool({
    name: TAOLU_TCGA_TOOL_NAME,
    description: 'Assess TCGA clinical-data availability for one disease topic against the deployment-declared clinical directory: which clinical workbook file names match the topic (by TCGA disease code or topic term), how many clinical record rows each matched file carries, and which code matched. The result reports file-level metadata only and never any patient-level row. It settles as matched or no_match; a declared directory that cannot be read throws SOURCE_MISSING, a directory without usable workbooks or an unreadable matched file throws SOURCE_INVALID, and an empty topic throws INVALID_INPUT. When a gateway URL is configured, the scan runs on the deployment gateway and any non-200 or network failure throws GATEWAY_ERROR. A matched-file count is never a feasible sample size.',
    parameters: {
      topic: {
        type: 'string',
        required: true,
        description: 'Disease topic, such as 乳腺癌 or breast cancer; resolved through the disease alias table into file-name query terms.',
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderTaoluTcgaResult(value as TaoluTcgaResult) }],
      presentationMeta: (_args, value) => value as unknown as JsonValue,
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const request = args as { topic: string }
      // The declared schema fixes every field a settled result carries, and the
      // specs drive each status and each thrown code through the registry, so
      // a drift between the two fails a test rather than a call. Remote mode
      // routes through the gateway and returns the same settled envelope.
      return (config.gatewayUrl ?? '').trim() !== ''
        ? runTaoluTcgaAvailabilityViaGateway(request, config, declarations, exec.signal)
        : runTaoluTcgaAvailability(request, config, declarations, exec.signal)
    },
    presentCall: presentTaoluTcgaCall,
    presentResult: (args, result) => presentTaoluTcgaResult(args as { topic: string }, result),
  }))
}
