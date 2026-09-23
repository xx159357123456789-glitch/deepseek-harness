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

import { readFileSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { z } from 'zod'
import { TaoluQaError } from './errors.ts'
import { QA_ANSWER_FILE_EXTENSIONS } from './constants.ts'
import type { TaoluQaConfig } from './types.ts'
import {
  serviceAnswerPackageSchema,
  serviceDocxSchema,
  serviceKnowledgeSchema,
  servicePhenotypeResultSchema,
  serviceTriageResultSchema,
  type ServiceAnswerPackage,
  type ServiceDocxDoc,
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
  /** `readDocx` — the zero-dependency docx reader the service's own intake calls. */
  docx: 'src/docx.ts',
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
   * Read one docx file the way the service's own intake does: body paragraphs,
   * comments with their authors and annotated paragraphs, and the extra blocks.
   * @param path - the docx file's path on the Host.
   * @returns the service's validated docx reading.
   */
  readDocx(path: string): Promise<ServiceDocxDoc>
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
  const docx = await importModule(root, MODULE_SOURCES.docx, ['readDocx'])
  const triage = await importModule(root, MODULE_SOURCES.triage, ['triage'])
  const phenotype = await importModule(root, MODULE_SOURCES.phenotype, ['phenotypeSource'])
  const server = await importModule(root, MODULE_SOURCES.server, ['revisionOf'])
  const store = await importModule(root, MODULE_SOURCES.store, ['listPublicEntries', 'DEFAULT_KB_FILE'])

  const answerPackage = exportedFunction(answer, MODULE_SOURCES.answer, 'answerPackage')
  const readDocx = exportedFunction(docx, MODULE_SOURCES.docx, 'readDocx')
  const triageFn = exportedFunction(triage, MODULE_SOURCES.triage, 'triage')
  const phenotypeFn = exportedFunction(phenotype, MODULE_SOURCES.phenotype, 'phenotypeSource')
  const revisionOf = exportedFunction(server, MODULE_SOURCES.server, 'revisionOf')
  const listPublicEntries = exportedFunction(store, MODULE_SOURCES.store, 'listPublicEntries')
  const kbFile = store.DEFAULT_KB_FILE

  return {
    async answerPackage(text: string): Promise<ServiceAnswerPackage> {
      return validate(serviceAnswerPackageSchema, await call('answer', () => answerPackage(text)), 'answerPackage')
    },
    async readDocx(path: string): Promise<ServiceDocxDoc> {
      return validate(serviceDocxSchema, await call('readDocx', () => readDocx(path)), 'readDocx')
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
 * One saved scheme file's contribution to a merged request: its file name and
 * the text assembled from its contents.
 */
interface AnswerFileSection {
  /** The file's base name, as the merged request's header names it. */
  name: string
  /** The section text assembled from the file's contents, without the header. */
  text: string
}

/**
 * The text one docx reading contributes: the body paragraphs, then one
 * background line and one verbatim line per comment, then the extra blocks.
 *
 * The comment lines keep the shape qa-service's own intake produces — the
 * annotated paragraph ahead of the comment text — and carry no annotation
 * marker on the background line, so the extraction reading the merged request
 * sees the comment as a question and the background only as context.
 * @param doc - the service's validated docx reading.
 * @returns the section text, empty when the document carries nothing.
 */
function docxSection(doc: ServiceDocxDoc): string {
  const parts: string[] = []
  if (doc.paragraphs.length > 0) parts.push(doc.paragraphs.join('\n'))
  for (const comment of doc.comments) {
    const context = comment.context.trim() === '' ? '（无锚定段落）' : comment.context
    parts.push(`docx 批注（作者 ${comment.author}），所评论的正文段落为「${context}」，批注原文如下：`)
    parts.push(comment.text)
  }
  for (const extra of doc.extras) {
    if (extra.paragraphs.length === 0) continue
    parts.push(`文档附加文本（${extra.label}）：`)
    parts.push(extra.paragraphs.join('\n'))
  }
  return parts.join('\n')
}

/**
 * Read one saved scheme file into its merged-request section.
 *
 * The extension is checked before anything is opened and the byte size before
 * anything is read, so an unsupported or oversized file never enters a request
 * text. Every file failure is a stable request-file code rather than a service
 * failure: the model handed over the path, so a bad file is a bad request. A
 * docx whose service return breaks the published contract keeps its own code,
 * because that is a deployment fault, not a file fault.
 * @param service - the docx reader; the loaded service locally, a refusal stub in remote mode.
 * @param path - the saved file path the model supplied.
 * @param config - the deployment configuration supplying the byte bound.
 * @returns the file's name and section text.
 * @throws {TaoluQaError} `FILE_TYPE_UNSUPPORTED` outside the accepted extensions.
 * @throws {TaoluQaError} `FILE_TOO_LARGE` above the configured byte bound.
 * @throws {TaoluQaError} `FILE_UNREADABLE` when the file cannot be reached, read, or parsed.
 */
async function readAnswerFile(service: Pick<QaService, 'readDocx'>, path: string, config: TaoluQaConfig): Promise<AnswerFileSection> {
  const extension = extname(path).toLowerCase()
  if (!(QA_ANSWER_FILE_EXTENSIONS as readonly string[]).includes(extension)) {
    throw new TaoluQaError(
      'FILE_TYPE_UNSUPPORTED',
      `qa_answer reads ${QA_ANSWER_FILE_EXTENSIONS.join(', ')} scheme files only; convert the file to a supported type`
        + ` (got ${extension === '' ? 'no extension' : extension}): ${path}`,
    )
  }
  let size: number
  try {
    size = statSync(path).size
  } catch (error) {
    throw new TaoluQaError('FILE_UNREADABLE', `the scheme file could not be reached: ${path}: ${messageOf(error)}`)
  }
  if (size > config.maxAnswerFileBytes) {
    throw new TaoluQaError(
      'FILE_TOO_LARGE',
      `the scheme file is ${String(size)} bytes, above the ${String(config.maxAnswerFileBytes)}-byte bound: ${path}`,
    )
  }
  let text: string
  if (extension === '.docx') {
    try {
      text = docxSection(await service.readDocx(path))
    } catch (error) {
      if (error instanceof TaoluQaError && error.code === 'SERVICE_RESULT_INVALID') throw error
      throw new TaoluQaError('FILE_UNREADABLE', `the scheme file could not be read as docx: ${path}: ${messageOf(error)}`)
    }
  } else {
    try {
      text = readFileSync(path, 'utf8')
    } catch (error) {
      throw new TaoluQaError('FILE_UNREADABLE', `the scheme file could not be read: ${path}: ${messageOf(error)}`)
    }
  }
  return { name: basename(path), text }
}

/**
 * Assemble one `qa_answer` request text: every saved scheme file in order under
 * its own numbered header, then the pasted text when the model supplied one —
 * one merged request the service's extraction reads whole.
 * @param request - the pasted text and the saved file paths.
 * @param service - the docx reader; the loaded service locally, a refusal stub in remote mode.
 * @param config - the deployment configuration supplying the byte bound.
 * @returns the merged request text; the pasted text alone when no files are given.
 * @throws {TaoluQaError} the first file refusal, with its stable code.
 */
export async function assembleAnswerRequest(
  request: { text?: string; files?: readonly string[] },
  service: Pick<QaService, 'readDocx'>,
  config: TaoluQaConfig,
): Promise<string> {
  const parts: string[] = []
  let index = 0
  for (const path of request.files ?? []) {
    index += 1
    const section = await readAnswerFile(service, path, config)
    parts.push(`方案材料 ${String(index)}，文件 ${section.name}：`, section.text)
  }
  const text = request.text
  if (typeof text === 'string' && text.trim() !== '') parts.push(text)
  return parts.join('\n\n')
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
