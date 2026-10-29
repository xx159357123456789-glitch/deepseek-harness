/**
 * Pull the deployment's `DEEPSEEK_API_KEY` from the taolu gateway into the
 * local DSH credentials document (`LOCAL-SERVICE-KEY-001` D2, re-pointed by
 * the 2026-10-14 model switch).
 *
 * The gateway exposes `GET /api/model-key` under a dual-key transition
 * contract: a bare call answers the retired Zhipu key for pre-switch
 * colleague packages, so this module asks for `DEEPSEEK_API_KEY` by name and
 * stores the answered value under the key name the gateway returns. The
 * `llm-deepseek` route reads the stored value through its `apiKeyEnv`
 * credential seam, so storing `refs.DEEPSEEK_API_KEY` under `$DSH_HOME` is
 * enough — this module never injects process env.
 *
 * @module local-service-key
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import yaml from 'js-yaml'

/** Error carrying a stable machine-readable `code`; the message never contains a key value. */
export class TypedError extends Error {
  /** Stable failure code for programmatic dispatch. */
  readonly code: string

  /**
   * @param code stable failure code
   * @param message human-readable detail without credential values
   */
  constructor(code: string, message: string) {
    super(message)
    this.name = 'TypedError'
    this.code = code
  }
}

/** Header comment written into a freshly created credentials document. */
const FRESH_HEADER = [
  '# DSH local credentials document.',
  '# Contents are secrets: keep this file readable by the current user only.',
  '',
].join('\n')

/** The document layout version credentials-local requires at load time. */
const CREDENTIALS_LAYOUT_VERSION = 1

/** The credential this module pulls: the key the product's default model route resolves. */
const MODEL_KEY_NAME = 'DEEPSEEK_API_KEY'

/** The model key the gateway answered, stored under {@link ModelKey.name}. */
export interface ModelKey {
  /** The credential name the gateway vouched for; becomes the `refs` key. */
  readonly name: string
  /** The credential value. */
  readonly key: string
}

/**
 * Fetch the model key from the gateway's `GET /api/model-key` route,
 * requesting {@link MODEL_KEY_NAME} by name.
 *
 * @param gatewayUrl gateway origin, no trailing path
 * @param init optional fetch init forwarded to the request
 * @returns the answered key name and non-empty key string
 * @throws TypedError `KEY_NOT_CONFIGURED` (503), `KEY_INVALID` (empty key or a
 *   body without the answered key name — a pre-switch gateway answers
 *   `{key}` alone, and storing it under a guessed ref could misplace the
 *   credential), `KEY_BAD_RESPONSE` (bad JSON / wrong body),
 *   `KEY_FETCH_FAILED` (network), or `KEY_HTTP_<status>` for other non-200
 *   responses
 */
export async function fetchModelKey(gatewayUrl: string, init?: RequestInit): Promise<ModelKey> {
  let response: Response
  try {
    response = await fetch(`${gatewayUrl.replace(/\/+$/u, '')}/api/model-key?name=${MODEL_KEY_NAME}`, init)
  } catch (cause) {
    throw new TypedError(
      'KEY_FETCH_FAILED',
      `request to gateway /api/model-key failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    )
  }
  if (response.status === 503) {
    throw new TypedError('KEY_NOT_CONFIGURED', `gateway answered 503: ${MODEL_KEY_NAME} is not configured`)
  }
  if (response.status !== 200) {
    throw new TypedError(`KEY_HTTP_${String(response.status)}`, `gateway answered unexpected status ${String(response.status)}`)
  }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new TypedError('KEY_BAD_RESPONSE', 'gateway response is not valid JSON')
  }
  const name = (body as { name?: unknown }).name
  if (typeof name !== 'string' || name === '') {
    throw new TypedError('KEY_INVALID', 'gateway response name field is missing, not a string, or empty')
  }
  const key = (body as { key?: unknown }).key
  if (typeof key !== 'string' || key === '') {
    throw new TypedError('KEY_INVALID', 'gateway response key field is missing, not a string, or empty')
  }
  return { name, key }
}

/** Best-effort permission tightening; never fails the store on a platform limitation. */
function restrictPermissions(path: string): void {
  try {
    if (process.platform === 'win32') {
      // No chmod on Windows; icacls tightening is best-effort and silently skipped.
      return
    }
    chmodSync(path, 0o600)
  } catch {
    // Best effort only.
  }
}

/**
 * Idempotently set `refs.<name>` in `<dshHome>/.credentials.yaml`.
 *
 * Existing top-level structure and other `refs` keys are preserved via YAML
 * round-trip with stable `dump` options, so two writes of the same input
 * produce byte-identical files. A pre-switch `refs.ZHIPU_API_KEY` entry stays:
 * the rollback route still reads it.
 *
 * @param dshHome DSH home directory (created if absent)
 * @param name the credential name to store under, as answered by the gateway
 * @param key the credential value to store
 * @throws TypedError `KEY_STORE_FAILED` if the existing file cannot be parsed as YAML
 */
export async function storeKey(dshHome: string, name: string, key: string): Promise<void> {
  const file = join(dshHome, '.credentials.yaml')
  let doc: Record<string, unknown>
  let header = FRESH_HEADER
  if (existsSync(file)) {
    const raw = readFileSync(file, 'utf8')
    const parsed = yaml.load(raw) as unknown
    if (parsed === undefined || parsed === null) {
      doc = {}
    } else if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new TypedError('KEY_STORE_FAILED', '.credentials.yaml is not a mapping; refusing to overwrite')
    } else {
      doc = { ...(parsed as Record<string, unknown>) }
    }
    // credentials-local rejects a document without the layout version at load
    // (2026-09-25: flat refs-only file killed the service on colleague machines).
    if (doc['version'] === undefined) doc['version'] = CREDENTIALS_LAYOUT_VERSION
    const refBlock = (doc['refs'] as Record<string, unknown> | undefined) ?? {}
    doc['refs'] = { ...refBlock, [name]: key }
  } else {
    mkdirSync(dshHome, { recursive: true })
    doc = { version: CREDENTIALS_LAYOUT_VERSION, refs: { [name]: key } }
  }
  const body = yaml.dump(doc, { lineWidth: 120, noRefs: true, sortKeys: false })
  writeFileSync(file, header + body, 'utf8')
  restrictPermissions(file)
}
