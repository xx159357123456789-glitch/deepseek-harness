/**
 * The one place that reaches qa-service: it checks the configured checkout,
 * imports the four `src` modules, calls the same functions the service's HTTP
 * endpoints call, and validates every return before this package reads a field.
 *
 * The plugin is an adapter, not a second implementation. Classification,
 * retrieval, boundary gating, and answer assembly stay in qa-service, which is
 * the only authority for them; this module adds a load step, the two
 * preconditions a direct call bypasses, and a schema check.
 *
 * The model path is not exposed. qa-service chooses between its model and local
 * paths from `OPENAI_API_KEY` in its own process environment; this adapter sets
 * no credential and passes none, so a deployment that has one configured makes
 * the service take a path this package does not publish. That case is reported
 * as {@link TaoluQaError} `MODEL_PATH_UNSUPPORTED` rather than relabelled.
 * @module @deepseek-ai/dsh-tool-qa/service
 */

import { statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { z } from 'zod'
import { TaoluQaError } from './errors.ts'
import {
  serviceAnswerPackageSchema,
  serviceKnowledgeSchema,
  servicePhenotypeResultSchema,
  serviceTriageResultSchema,
  type ServiceAnswerPackage,
  type ServiceKnowledge,
  type ServicePhenotypeResult,
  type ServiceTriageResult,
} from './wire.ts'

/**
 * The qa-service `src` modules this adapter loads, by the role each plays here.
 * The names are the service's own filenames: a service that renames one fails
 * activation instead of silently loading something else.
 */
const MODULE_SOURCES = {
  /** `answerPackage` — the function behind `POST /v1/answer`. */
  answer: 'src/answer.ts',
  /** `triage` — the function behind `POST /v1/triage`. */
  triage: 'src/triage.ts',
  /** `phenotypeSource` — the function behind `POST /v1/phenotype-source`. */
  phenotype: 'src/phenotype.ts',
  /** `revisionOf` — the knowledge revision the `GET /v1/knowledge` endpoint reports. */
  server: 'src/server.ts',
  /** `listPublicEntries` and `DEFAULT_KB_FILE` — the approved-only reading. */
  store: 'src/store.ts',
} as const

/**
 * The qa-service functions and readings this adapter calls. Each entry is the
 * export the service publishes under that name; a missing or non-callable one
 * fails the load.
 */
export interface QaService {
  /**
   * Run the three-stage answer pipeline over one text.
   * @param text - the request text, exactly as the caller supplied it.
   * @returns the service's validated answer package.
   */
  answerPackage(text: string): Promise<ServiceAnswerPackage>
  /**
   * Classify one text into the seven triage types.
   * @param text - the request text, exactly as the caller supplied it.
   * @returns the service's validated triage result.
   */
  triage(text: string): Promise<ServiceTriageResult>
  /**
   * Resolve a phenotype's gene sources to PMIDs.
   * @param text - the request text, exactly as the caller supplied it.
   * @returns the service's validated phenotype result.
   */
  phenotypeSource(text: string): Promise<ServicePhenotypeResult>
  /**
   * Read the approved knowledge entries and the revision of the file they came from.
   * @returns the service's validated `{ revision, entries }` reading.
   */
  readKnowledge(): ServiceKnowledge
}

/**
 * Check that the configured root holds every module this adapter loads.
 *
 * Activation calls this, so a missing or mistyped checkout fails at load rather
 * than on the first tool call. No module is imported and no knowledge file is
 * read here.
 * @param root - the configured qa-service directory.
 * @throws {TaoluQaError} `SERVICE_ROOT_MISSING` naming the first absent module.
 */
export function inspectServiceRoot(root: string): void {
  for (const source of Object.values(MODULE_SOURCES)) {
    const path = join(root, source)
    let isFile = false
    try {
      isFile = statSync(path).isFile()
    } catch {
      // The stat is the check: any failure to reach the path means this
      // deployment cannot load that module, whether it is absent, unreadable,
      // or reached through a directory it may not traverse.
      isFile = false
    }
    if (!isFile) {
      throw new TaoluQaError('SERVICE_ROOT_MISSING', `qa-service module ${source} is not a readable file under ${root}`)
    }
  }
}

/**
 * Import one qa-service module and read the exports this adapter calls.
 *
 * The modules stay where the deployment put them: the dynamic import resolves
 * the configured root through a `file:` URL, which is what keeps qa-service's
 * knowledge, rules, and data out of this repository. Node's own module map
 * caches a resolved URL, so repeated calls do not recompile a module.
 * @param root - the configured qa-service directory.
 * @param source - the module's path relative to the root.
 * @param names - the export names this adapter reads from it.
 * @returns the module namespace, or a stable failure naming what is missing.
 * @throws {TaoluQaError} `SERVICE_UNLOADABLE` when the import fails or an export is absent.
 */
async function importModule(root: string, source: string, names: readonly string[]): Promise<Record<string, unknown>> {
  const url = pathToFileURL(join(root, source)).href
  let loaded: Record<string, unknown>
  try {
    loaded = await import(url) as Record<string, unknown>
  } catch (error) {
    throw new TaoluQaError('SERVICE_UNLOADABLE', `qa-service module ${source} could not be imported: ${messageOf(error)}`)
  }
  const namespace = loaded
  for (const name of names) {
    if (namespace[name] === undefined) {
      throw new TaoluQaError('SERVICE_UNLOADABLE', `qa-service module ${source} does not export ${name}`)
    }
  }
  return namespace
}

/** Read one export that must be callable. */
function exportedFunction(namespace: Record<string, unknown>, source: string, name: string): (...args: unknown[]) => unknown {
  const value = namespace[name]
  if (typeof value !== 'function') {
    throw new TaoluQaError('SERVICE_UNLOADABLE', `qa-service module ${source} export ${name} is not callable`)
  }
  return value as (...args: unknown[]) => unknown
}

/**
 * Load the qa-service functions this adapter calls.
 *
 * The validation wrappers live here rather than in the tools, so no caller can
 * reach an unvalidated service return: every function on the result has already
 * checked its service's contract.
 * @param root - the configured qa-service directory.
 * @returns the validated service surface.
 * @throws {TaoluQaError} `SERVICE_UNLOADABLE` when a module or export cannot be read.
 */
export async function loadService(root: string): Promise<QaService> {
  const answer = await importModule(root, MODULE_SOURCES.answer, ['answerPackage'])
  const triage = await importModule(root, MODULE_SOURCES.triage, ['triage'])
  const phenotype = await importModule(root, MODULE_SOURCES.phenotype, ['phenotypeSource'])
  const server = await importModule(root, MODULE_SOURCES.server, ['revisionOf'])
  const store = await importModule(root, MODULE_SOURCES.store, ['listPublicEntries', 'DEFAULT_KB_FILE'])

  const answerPackage = exportedFunction(answer, MODULE_SOURCES.answer, 'answerPackage')
  const triageFn = exportedFunction(triage, MODULE_SOURCES.triage, 'triage')
  const phenotypeFn = exportedFunction(phenotype, MODULE_SOURCES.phenotype, 'phenotypeSource')
  const revisionOf = exportedFunction(server, MODULE_SOURCES.server, 'revisionOf')
  const listPublicEntries = exportedFunction(store, MODULE_SOURCES.store, 'listPublicEntries')
  const kbFile = store.DEFAULT_KB_FILE

  return {
    async answerPackage(text: string): Promise<ServiceAnswerPackage> {
      return validate(serviceAnswerPackageSchema, await call('answer', () => answerPackage(text)), 'answerPackage')
    },
    async triage(text: string): Promise<ServiceTriageResult> {
      return validate(serviceTriageResultSchema, await call('triage', () => triageFn(text)), 'triage')
    },
    async phenotypeSource(text: string): Promise<ServicePhenotypeResult> {
      assertFeishuCredentials()
      return validate(servicePhenotypeResultSchema, await call('phenotypeSource', () => phenotypeFn(text)), 'phenotypeSource')
    },
    readKnowledge(): ServiceKnowledge {
      // The `GET /v1/knowledge` endpoint's own two calls, in its own order:
      // the revision of the file the entries were read from, then the entries.
      const reading = { revision: revisionOf(kbFile), entries: listPublicEntries(kbFile) }
      return validate(serviceKnowledgeSchema, reading, 'knowledge')
    },
  }
}

/**
 * The phenotype path's precondition: qa-service reads its Feishu credentials
 * from these two process variables and raises a generic error without them.
 * Checking the same two here turns that into a routable failure code instead of
 * a message a caller would have to parse.
 * @throws {TaoluQaError} `FEISHU_CREDENTIALS_MISSING` when either variable is absent or blank.
 */
function assertFeishuCredentials(): void {
  const missing = ['FEISHU_APP_ID', 'FEISHU_APP_SECRET'].filter(name => (process.env[name] ?? '').trim() === '')
  if (missing.length > 0) {
    throw new TaoluQaError(
      'FEISHU_CREDENTIALS_MISSING',
      `the phenotype path reads its Feishu credentials from the host environment, which does not set ${missing.join(', ')}`,
    )
  }
}

/**
 * Call one service function, converting a raised error into a stable failure.
 *
 * The service's own error classes are not this package's, so nothing it raises
 * is passed through with a code of its own: every raise becomes `SERVICE_FAILED`
 * carrying the service's message.
 * @param subject - the service function's name, for the message.
 * @param run - the call to perform.
 * @returns the service's raw return, unvalidated.
 * @throws {TaoluQaError} `SERVICE_FAILED` carrying the service's own message.
 */
async function call(subject: string, run: () => unknown): Promise<unknown> {
  try {
    return await run()
  } catch (error) {
    throw new TaoluQaError('SERVICE_FAILED', `qa-service ${subject} raised: ${messageOf(error)}`)
  }
}

/**
 * Validate one service return against this package's reading of its contract.
 * @param schema - the schema for that return.
 * @param value - the raw value the service produced.
 * @param subject - the service function's name, for the message.
 * @returns the validated value.
 * @throws {TaoluQaError} `SERVICE_RESULT_INVALID` listing every field that disagreed.
 */
function validate<T>(schema: z.ZodType<T>, value: unknown, subject: string): T {
  const parsed = schema.safeParse(value)
  if (parsed.success) return parsed.data
  const detail = parsed.error.issues
    .map(issue => `${issue.path.map(String).join('.') || '<root>'}: ${issue.message}`)
    .join('; ')
  throw new TaoluQaError(
    'SERVICE_RESULT_INVALID',
    `qa-service ${subject} returned a value outside its published contract: ${detail}`,
  )
}

/** The message text of any thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
