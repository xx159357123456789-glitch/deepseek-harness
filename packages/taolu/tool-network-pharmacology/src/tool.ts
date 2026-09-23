/**
 * The `taolu_network_pharmacology_feasibility` tool: one bounded, in-place
 * pre-check of a herb or compound name against the configured asset
 * directory.
 *
 * The tool is the only caller of the scan. It owns the request check and the
 * error mapping: request failures and source states become the registry's
 * error identity, and only caller cancellation passes through as an abort, so
 * an error and an empty result can never share a shape.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/tool
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { GATEWAY_REQUEST_TIMEOUT_MS_DEFAULT, isGatewayMode } from './config.ts'
import { NetworkPharmacologyError, NetworkPharmacologySourceUnavailableError } from './errors.ts'
import { presentCall, renderResult, presentResult } from './presentation.ts'
import { buildNetworkPharmacologyResult, metaFromValue } from './result.ts'
import { runNetworkPharmacologyScan } from './sources.ts'
import type { NetworkPharmacologyResult, TaoluNetworkPharmacologyConfig } from './types.ts'
import { outputSchema } from './wire.ts'

/** A run that settled with a result, or with the stable failure that replaced it. */
export type NetworkPharmacologyOutcome =
  | { kind: 'settled'; result: NetworkPharmacologyResult }
  | { kind: 'failure'; code: string; source: string; message: string }

/**
 * Run one pre-check.
 *
 * Every failure this capability can produce is returned as a stable failure
 * outcome rather than thrown, except caller cancellation: an aborted call
 * must reach the tool registry as an abort so it settles with the registry's
 * own cancellation identity.
 * @param request - the request text exactly as the model supplied it.
 * @param config - the validated deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the settled record, or the stable failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function runNetworkPharmacologyFeasibility(
  request: unknown,
  config: TaoluNetworkPharmacologyConfig,
  signal: AbortSignal,
): Promise<NetworkPharmacologyOutcome> {
  if (typeof request !== 'string') {
    return { kind: 'failure', code: 'INVALID_INPUT', source: 'query', message: 'the query must be a string' }
  }
  const query = request.trim()
  if (query.length === 0) {
    return { kind: 'failure', code: 'INVALID_INPUT', source: 'query', message: 'the query must be a non-empty string' }
  }
  if (query.length > config.maxQueryChars) {
    return { kind: 'failure', code: 'INVALID_INPUT', source: 'query', message: `the query must be at most ${String(config.maxQueryChars)} characters, got ${String(query.length)}` }
  }
  if (signal.aborted) throw abortError()
  if (isGatewayMode(config)) return runViaGateway(query, config, signal)
  try {
    const evidence = runNetworkPharmacologyScan(query, config, signal)
    return { kind: 'settled', result: buildNetworkPharmacologyResult(evidence, config) }
  } catch (error: unknown) {
    if (error instanceof NetworkPharmacologySourceUnavailableError) {
      return { kind: 'failure', code: error.state, source: error.source, message: error.message }
    }
    if (error instanceof NetworkPharmacologyError) {
      return { kind: 'failure', code: error.code, source: 'query', message: error.message }
    }
    /* v8 ignore next -- the scan throws only the typed errors above and the registry's abort identity, which the rethrow below owns */
    throw error
  }
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the network pharmacology pre-check was cancelled', 'AbortError')
}

/**
 * Run one pre-check through the remote gateway's `/api/netpharm/search`.
 *
 * The gateway returns this package's own result JSON unchanged on 200; every
 * other settlement — a non-200 status, a network failure, or the request
 * timeout — becomes one stable `GATEWAY_ERROR` failure. Only caller
 * cancellation passes through as an abort.
 * @param query - the trimmed query text.
 * @param config - the deployment configuration; `gatewayUrl` is non-empty here.
 * @param signal - the caller's cancellation signal.
 * @returns the gateway's result as a settled outcome, or the `GATEWAY_ERROR` failure.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function runViaGateway(
  query: string,
  config: TaoluNetworkPharmacologyConfig,
  signal: AbortSignal,
): Promise<NetworkPharmacologyOutcome> {
  const controller = new AbortController()
  const timeoutMs = config.gatewayRequestTimeoutMs ?? GATEWAY_REQUEST_TIMEOUT_MS_DEFAULT
  const timer = setTimeout(() => { controller.abort() }, timeoutMs)
  const abortWithCaller = (): void => { controller.abort() }
  signal.addEventListener('abort', abortWithCaller, { once: true })
  try {
    const response = await fetch(`${config.gatewayUrl}/api/netpharm/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
    if (!response.ok) {
      return { kind: 'failure', code: 'GATEWAY_ERROR', source: 'gateway', message: `the gateway answered HTTP ${String(response.status)} for the netpharm search` }
    }
    return { kind: 'settled', result: await response.json() as NetworkPharmacologyResult }
  } catch (error: unknown) {
    if (signal.aborted) throw abortError()
    const reason = error instanceof DOMException && error.name === 'AbortError'
      ? `the gateway request did not complete within ${String(timeoutMs)}ms`
      : error instanceof Error ? error.message : String(error)
    return { kind: 'failure', code: 'GATEWAY_ERROR', source: 'gateway', message: reason }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abortWithCaller)
  }
}

/**
 * Replace a failure outcome with the thrown error the registry normalizes.
 *
 * The tool body returns failures as values so a caller can correlate them;
 * only the boundary turns them into the registry's error identity.
 * @param outcome - a settled or failed run.
 * @returns the canonical value on success.
 * @throws {Error} for a failure outcome, carrying its stable code.
 */
function valueOrThrow(outcome: NetworkPharmacologyOutcome): NetworkPharmacologyResult {
  if (outcome.kind === 'settled') return outcome.result
  if (outcome.code === 'INVALID_INPUT' || outcome.code === 'GATEWAY_ERROR') {
    throw new NetworkPharmacologyError(outcome.code, outcome.message)
  }
  throw new NetworkPharmacologySourceUnavailableError(outcome.code as 'SOURCE_MISSING' | 'READ_ERROR' | 'PARSE_ERROR', outcome.source, outcome.message)
}

/**
 * Register the `taolu_network_pharmacology_feasibility` tool.
 *
 * The body scans the configured directory on every call, so activation does
 * not block on file content and a source replaced afterwards is read through
 * its new version.
 * @param ctx - context whose `tools` registry receives the registration.
 * @param config - validated deployment configuration.
 * @returns the disposer that unregisters the tool.
 */
export function applyNetworkPharmacologyTool(ctx: Context, config: TaoluNetworkPharmacologyConfig): () => void {
  return ctx.tools.register(defineTool({
    name: 'taolu_network_pharmacology_feasibility',
    description: 'Pre-check one herb or compound name against a deployment-configured, read-only network-pharmacology asset directory read in place. Returns the name-level hits per herb source with the ingredient/target column facts measured from each file, target evidence only from sources that measurably carry a target column plus the CTD compound-target cache hit, the consulted files with SHA-256 fingerprints, and the limits of the reading; it never returns a feasibility verdict or invented targets.',
    parameters: {
      query: {
        type: 'string',
        required: true,
        description: `Herb or compound name to pre-check, 1 to ${String(config.maxQueryChars)} characters.`,
      },
    },
    output: {
      schema: outputSchema,
      render: (_args, value) => [{ type: 'text', text: renderResult(value as NetworkPharmacologyResult) }],
      presentationMeta: (_args, value) => metaFromValue(value as NetworkPharmacologyResult) as unknown as JsonValue,
    },
    timeoutMs: config.requestTimeoutMs,
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const outcome = await runNetworkPharmacologyFeasibility((args as { query: unknown }).query, config, exec.signal)
      // The declared schema fixes every field the envelope carries, and the
      // tool spec drives each failure state through the registry, so a drift
      // between the two fails a test rather than a call.
      return valueOrThrow(outcome)
    },
    presentCall,
    presentResult,
  }))
}
