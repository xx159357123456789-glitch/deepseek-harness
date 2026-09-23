/**
 * The remote execution mode of `taolu_tcga_availability`: one HTTP call to
 * the deployment's `taolu-gateway` host plugin, which scans the server-side
 * TCGA clinical directory and answers `/api/tcga/availability`.
 *
 * The gateway's response body (`query`, `totalMatches`, per-file
 * `fileName/sheet/rowCount/fields/modifiedAt/rowsTruncated`) is mapped into
 * this package's settled {@link TaoluTcgaResult} before it crosses the tool
 * boundary, so the model-visible schema and the projection are unchanged
 * between modes. Fields the gateway does not carry are derived exactly as the
 * local run derives them: query terms and the disease code come from the pure
 * dictionary, the worksheet label stays the hardcoded literal, and the
 * conclusion and both statements come from the shared envelope constructor.
 * Every non-200 answer and every network failure is a thrown typed
 * `GATEWAY_ERROR`, never a settled `no_match`.
 * @module @deepseek-ai/dsh-tool-tcga/gateway
 */

import {
  CLINICAL_FILE_KEY,
  CLINICAL_RECORD_ROWS_KEY,
  FILENAME_TOPIC_MATCH_LABEL,
  HARD_CODED_SHEET_NAME,
  MAX_RECORDS,
  TCGA_SOURCE_LABEL,
  TOPIC_MATCH_CODE_KEY,
  WORKSHEET_KEY,
} from './constants.ts'
import { diseaseCodeFor, uniqueTerms } from './dictionary.ts'
import { TaoluTcgaError } from './errors.ts'
import { buildTaoluTcgaResult, tcgaStatusFromMatchCount, type TaoluTcgaDeclarations } from './result.ts'
import type { TaoluTcgaConfig, TaoluTcgaRecord, TaoluTcgaResult, TaoluTcgaSource } from './types.ts'

/** The gateway route this mode calls, appended to `gatewayUrl`. */
export const TCGA_AVAILABILITY_PATH = '/api/tcga/availability'

/** One matched file as the gateway's 200 body lists it. */
interface GatewayFile {
  fileName: string
  sheet: string
  rowCount: number
  fields: string[]
  modifiedAt: string
  rowsTruncated: boolean
}

/** The gateway's 200 body; `matchesTruncated`/`note` appear only over its read limit. */
interface GatewayBody {
  query: string
  totalMatches: number
  files: GatewayFile[]
  matchesTruncated?: boolean
  note?: string
  privacyStatus: string
  limitations: string[]
}

/**
 * Run one TCGA clinical file-level availability check through the gateway.
 *
 * The topic is normalized locally first — an empty topic throws
 * `INVALID_INPUT` before any request, exactly as the local run does. The
 * request is bounded by `gatewayRequestTimeoutMs` and honors the caller's
 * cancellation signal. A `200` body is mapped into the settled result; any
 * other answer, a network failure, or a timeout throws `GATEWAY_ERROR`.
 * @param request - the request exactly as the model supplied it.
 * @param config - the validated deployment configuration with a non-empty `gatewayUrl`.
 * @param declarations - the two statements every result must carry.
 * @param signal - the caller's cancellation signal.
 * @returns the settled result.
 * @throws {DOMException} `AbortError` when the caller aborted.
 * @throws {TaoluTcgaError} `INVALID_INPUT` for an empty topic, `GATEWAY_ERROR`
 * for any non-200 answer or network failure.
 */
export async function runTaoluTcgaAvailabilityViaGateway(
  request: { topic: string },
  config: TaoluTcgaConfig,
  declarations: TaoluTcgaDeclarations,
  signal: AbortSignal,
): Promise<TaoluTcgaResult> {
  if (signal.aborted) throw new DOMException('the TCGA availability call was cancelled', 'AbortError')
  const queryTerms = uniqueTerms(request.topic)
  const topic = request.topic.trim()
  const code = diseaseCodeFor(topic)
  const url = `${config.gatewayUrl ?? ''}${TCGA_AVAILABILITY_PATH}?q=${encodeURIComponent(request.topic)}`
  const timeout = AbortSignal.timeout(config.gatewayRequestTimeoutMs ?? 60000)
  let response: Response
  try {
    response = await fetch(url, { signal: AbortSignal.any([signal, timeout]) })
  } catch (error) {
    throw new TaoluTcgaError(
      'GATEWAY_ERROR',
      `the TCGA availability gateway request failed for ${JSON.stringify(url)}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (!response.ok) {
    let detail = ''
    try {
      const body = await response.text()
      detail = body.slice(0, 512)
    } catch {
      // The connection is broken; only the status line names the failure.
    }
    throw new TaoluTcgaError(
      'GATEWAY_ERROR',
      `the TCGA availability gateway answered HTTP ${String(response.status)} for ${JSON.stringify(url)}${detail === '' ? '' : `: ${detail}`}`,
    )
  }
  let body: GatewayBody
  try {
    body = await response.json() as GatewayBody
  } catch (error) {
    throw new TaoluTcgaError(
      'GATEWAY_ERROR',
      `the TCGA availability gateway answered a non-JSON body for ${JSON.stringify(url)}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  const matchCount = body.totalMatches
  const records: TaoluTcgaRecord[] = body.files.slice(0, MAX_RECORDS).map(file => ({
    id: `tcga-${file.fileName}`,
    title: file.fileName,
    data: {
      [CLINICAL_FILE_KEY]: file.fileName,
      [WORKSHEET_KEY]: HARD_CODED_SHEET_NAME,
      [CLINICAL_RECORD_ROWS_KEY]: String(file.rowCount),
      [TOPIC_MATCH_CODE_KEY]: code ?? FILENAME_TOPIC_MATCH_LABEL,
    },
  }))
  // The gateway reports only the file name; the local locator's subdirectory
  // segment is a local-filesystem fact the remote answer cannot carry.
  const sources: TaoluTcgaSource[] = body.files.map(file => ({
    source: TCGA_SOURCE_LABEL,
    locator: file.fileName,
    versionAt: file.modifiedAt,
    observedMatchCount: file.rowCount,
  }))
  return buildTaoluTcgaResult({
    topic,
    queryTerms,
    status: tcgaStatusFromMatchCount(matchCount),
    matchCount,
    records,
    sources,
  }, declarations)
}
